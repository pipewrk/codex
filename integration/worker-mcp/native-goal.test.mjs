import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createNativeWorker} from './native-worker.mjs';
import {assignmentGoalObjective,goalDigest} from './native-goal.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const threadId='00000000-0000-4000-8000-000000000101';
const turnId='00000000-0000-4000-8000-000000000102';
const requestId='00000000-0000-4000-8000-000000000103';
const root='/fixture/project';
const project={id:'fixture-project',roots:[{path:root}]};
const ownerFingerprint=hash(JSON.stringify(['fixture-user','fixture-account']));
const projectFingerprint=hash(JSON.stringify({projectId:project.id,roots:[root]}));

function fixture({goalStatus='paused',goalUpdatedAt=23,usage=[true,true],trace={turnIds:[turnId],conflict:false,completion:null},threadStatus='idle',owner=ownerFingerprint}={}){
 const objective=assignmentGoalObjective(requestId,'Finish the full Goal outcome.');
 const binding={objectiveDigest:goalDigest(objective),createdAt:17};
 let goal={threadId,objective,status:goalStatus,createdAt:17,updatedAt:goalUpdatedAt,tokensUsed:60,tokenBudget:null};
 let usageIndex=0;
 const calls=[];
 const userId=owner===ownerFingerprint?'fixture-user':owner;
 const rpc=async(method,params={})=>{
  calls.push({method,params});
  switch(method){
   case 'account/read':return {account:{type:'chatgpt'},userId};
   case 'account/rateLimits/read':{
    const allowed=usage[Math.min(usageIndex++,usage.length-1)];
    return {accountId:'fixture-account',ordinaryUsageAllowed:allowed,rateLimits:{spendControlReached:false}};
   }
   case 'project/read':return {project};
   case 'thread/read':return {thread:{id:threadId,projectId:project.id,status:{type:threadStatus},path:'/fixture/session-'+threadId+'.jsonl'}};
   case 'thread/goal/get':return {goal};
   case 'thread/turns/list':return {data:[{id:turnId,status:'completed',startedAt:20,completedAt:25,items:[{type:'userMessage',clientId:requestId}]}]};
   case 'thread/resume':return {thread:{id:threadId,projectId:project.id},activePermissionProfile:{id:':danger-full-access'}};
   case 'thread/goal/set':goal={...goal,status:params.status};return {goal};
   default:throw Error('unexpected native mutation '+method);
  }
 };
 const worker=createNativeWorker({
  expectedOwner:ownerFingerprint,
  nativePermissionProfile:':danger-full-access',
  withRpc:fn=>fn(rpc),
  resolveRoots:async()=>[root],
  readGoalTrace:async()=>trace
 });
 const receipt={requestId,projectId:project.id,threadId,turnId,nativeGoal:true,nativePermissionProfile:':danger-full-access',
  workerEvidence:{ownerFingerprint,projectFingerprint,nativeProjectId:project.id},goalBinding:binding};
 return {worker,receipt,calls,ownerFingerprint};
}

test('paused, blocked and usage-limited Goals resume the same pinned thread without a new turn',async()=>{
 for(const status of ['paused','blocked','usageLimited']){
  const f=fixture({goalStatus:status});
  const result=await f.worker.resumeGoal({receipt:f.receipt,checkAuthority:async()=>{}});
  assert.deepEqual(result,{status:'accepted',goalStatus:'active'});
  assert.equal(f.calls.filter(c=>c.method==='thread/resume').length,1);
  assert.equal(f.calls.find(c=>c.method==='thread/resume').params.threadId,threadId);
  assert.equal(f.calls.filter(c=>c.method==='thread/goal/set').length,1);
  assert.equal(f.calls.filter(c=>c.method==='turn/start'||c.method==='thread/start').length,0);
 }
});

test('blocked native usage retains the Goal without resume or mutation',async()=>{
 const f=fixture({usage:[false]});
 const result=await f.worker.resumeGoal({receipt:f.receipt,checkAuthority:async()=>{}});
 assert.deepEqual(result,{status:'blocked',reason:'ordinary_blocked'});
 assert.equal(f.calls.filter(c=>c.method==='thread/read'||c.method==='thread/resume'||c.method==='thread/goal/set').length,0);
});

test('usage withdrawal after thread reattachment does not reactivate the Goal',async()=>{
 const f=fixture({usage:[true,false]});
 const result=await f.worker.resumeGoal({receipt:f.receipt,checkAuthority:async()=>{}});
 assert.deepEqual(result,{status:'blocked',reason:'ordinary_blocked'});
 assert.equal(f.calls.filter(c=>c.method==='thread/resume').length,1);
 assert.equal(f.calls.filter(c=>c.method==='thread/goal/set').length,0);
 assert.equal(f.calls.filter(c=>c.method==='turn/start'||c.method==='thread/start').length,0);
});

test('owner mismatch prevents Goal inspection and resumption',async()=>{
 const f=fixture({owner:'different-native-owner'});
 const result=await f.worker.resumeGoal({receipt:f.receipt,checkAuthority:async()=>{}});
 assert.deepEqual(result,{status:'account_mismatch'});
 assert.equal(f.calls.filter(c=>c.method==='thread/read'||c.method==='thread/resume'||c.method==='thread/goal/set').length,0);
});

test('conflicting Goal lineage refuses resume before native mutation',async()=>{
 const f=fixture({trace:{turnIds:[turnId],conflict:true,completion:null}});
 const result=await f.worker.resumeGoal({receipt:f.receipt,checkAuthority:async()=>{}});
 assert.deepEqual(result,{status:'reconciliation_required'});
 assert.equal(f.calls.filter(c=>c.method==='thread/resume'||c.method==='thread/goal/set').length,0);
});

test('already active or complete Goal is read idempotently and never resubmitted',async()=>{
 for(const status of ['active','complete']){
  const f=fixture({goalStatus:status});
  const result=await f.worker.resumeGoal({receipt:f.receipt,checkAuthority:async()=>{}});
  assert.deepEqual(result,{status:'accepted',goalStatus:status});
  assert.equal(f.calls.filter(c=>c.method==='thread/resume'||c.method==='thread/goal/set'||c.method==='turn/start'||c.method==='thread/start').length,0);
 }
});

test('a matching native Goal update within the terminal attributed turn verifies wrapped completion',async()=>{
 const f=fixture({goalStatus:'complete'});
 const result=await f.worker.result({receipt:f.receipt,checkAuthority:async()=>{}});
 assert.equal(result.assignmentStatus,'complete');
 assert.equal(result.completionTurnId,turnId);
 assert.equal(result.turnStatus,'completed');
 assert.ok(!f.calls.some(c=>['turn/start','thread/start','thread/resume','thread/goal/set'].includes(c.method)));
});

test('active, blocked, unrelated or out-of-window Goals cannot prove a completed assignment',async()=>{
 for(const [opts,expected] of [
  [{goalStatus:'active'},'running'],
  [{goalStatus:'blocked'},'blocked'],
  [{goalStatus:'complete',goalUpdatedAt:26},'reconciliation_required'],
  [{goalStatus:'complete',trace:{turnIds:[turnId],conflict:true,completion:null}},'reconciliation_required'],
  [{goalStatus:'complete',trace:null},'reconciliation_required'],
 ]){
  const f=fixture(opts);
  const result=await f.worker.result({receipt:f.receipt,checkAuthority:async()=>{}});
  assert.equal(result.assignmentStatus,expected);
  assert.equal(result.completionTurnId,undefined);
 }
});
