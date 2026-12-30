import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {createMemberActivity} from './member-activity.mjs';
import {workerContext} from './worker-context.mjs';
import {goalDigest} from './native-goal.mjs';
const caller={issuer:'issuer',subject:'member'};
const threadId=randomUUID(),turnId=randomUUID(),requestId=randomUUID(),otherTurn=randomUUID();
const defaultThread=threadId;
function fixture({threadId:destination,inject}={}){
 const threadId=destination??defaultThread;
 let current=true,active=true,approval=false,account='owner',threadAccount='owner',uncertain=false,latest=turnId,goal=null,trace=null;
 const calls=[];
 const fp=createHash('sha256').update(JSON.stringify(['user','owner'])).digest('hex');
 const receipt={issuer:caller.issuer,subject:caller.subject,threadId,turnId,projectId:'p',workerEvidence:{ownerFingerprint:fp,nativeProjectId:'p'}};
 const rpc=async(method,p)=>{
  calls.push({method,p});
  inject?.(method,p);
  switch(method){
   case 'account/read':return {account:{type:'chatgpt'},userId:'user'};
   case 'account/rateLimits/read':return {accountId:p.threadId?threadAccount:account};
   case 'thread/read':return {thread:{id:threadId,projectId:'p',path:'/fixture/rollout.jsonl',status:active?{type:'active',activeFlags:approval?['waitingOnApproval']:[]}:{type:'notLoaded'}}};
   case 'thread/turns/list':return {data:[{id:latest,status:active?'inProgress':'completed'}]};
   case 'thread/goal/get':return {goal};
   case 'thread/items/list':return {data:[
    {turnId:p.turnId,item:{id:'1',type:'agentMessage',text:'Implementing the fix'}},
    {turnId:p.turnId,item:{id:'2',type:'commandExecution',command:'npm test',cwd:'/work',status:'completed',exitCode:0,aggregatedOutput:'test output'}},
    {turnId:p.turnId,item:{id:'3',type:'reasoning',content:['not public']}},
    {turnId:p.turnId,item:{id:'4',type:'fileChange',status:'completed',changes:[{path:'/work/a.mjs',kind:{type:'update'},diff:'private diff'}]}}
   ],nextCursor:'opaque-next'};
   case 'turn/steer':if(uncertain)throw Error('lost response');return {turnId:p.expectedTurnId};
   default:throw Error(method);
  }
 };
 const tools=createMemberActivity({...caller,memberName:'member',store:{read:async id=>id===requestId?receipt:null},isCurrent:()=>current,withRpc:fn=>fn(rpc),readGoalTrace:async()=>trace,resolveProject:async(_r,id)=>({project:{id}})});
 const call=(name,args,c=caller)=>tools.callTool(c,{name,arguments:args});
 return {tools,call,calls,receipt,setGoal:v=>goal=v,setTrace:v=>trace=v,setActive:v=>active=v,setApproval:v=>approval=v,setAccount:v=>account=v,setThreadAccount:v=>threadAccount=v,setCurrent:v=>current=v,setLatest:v=>latest=v,setUncertain:v=>uncertain=v};
}
test('owner-scoped native transcript includes visible work and paginates, never private reasoning',async()=>{
 const f=fixture();
 const r=(await f.call('member_activity',{requestId})).structuredContent;
 assert.equal(r.turnId,turnId);assert.equal(r.latestTurnStatus,'inProgress');assert.equal(r.items.length,3);assert.equal(r.nextCursor,'opaque-next');
 assert.equal(r.items[1].output,undefined);assert.match(r.snapshot,/^[a-f0-9]{64}$/);assert.equal((await f.call('member_activity',{requestId,knownSnapshot:r.snapshot,waitMs:0})).structuredContent.changed,false);assert.ok(!JSON.stringify(r).includes('not public'));assert.ok(!JSON.stringify(r).includes('private diff'));
 const page=(await f.call('member_activity',{requestId,cursor:r.nextCursor,includeCommandOutput:true})).structuredContent;
 assert.equal(page.items[1].output,'test output');assert.equal(f.calls.filter(x=>x.method==='thread/items/list').at(-1).p.cursor,'opaque-next');
 assert.equal((await f.call('member_activity',{requestId,turnId:otherTurn})).isError,true);
 f.setActive(false);assert.equal((await f.call('member_activity',{requestId})).isError,false);
 assert.equal((await f.call('member_activity',{projectId:'p',threadId})).isError,true);
});
test('direct active native worker read and exact-turn steer; no new turn or approval handling',async()=>{
 const f=fixture();const r=(await f.call('member_activity',{projectId:'p',threadId})).structuredContent;
 assert.equal(r.executor.member,'member');assert.equal(r.latestTurnId,turnId);
 const args={projectId:'p',threadId,expectedTurnId:turnId,message:'Proceed with the fix',messageId:randomUUID()};
 const s=(await f.call('member_steer',args)).structuredContent;
 assert.equal(s.accepted,true);assert.equal(s.turnId,turnId);assert.equal(s.messageId,args.messageId);
 assert.equal(f.calls.filter(x=>x.method==='turn/steer').length,1);
 assert.equal(f.calls.find(x=>x.method==='turn/steer').p.clientUserMessageId,args.messageId);
 f.setApproval(true);assert.equal((await f.call('member_steer',args)).structuredContent.status,'turn_not_steerable');
 f.setApproval(false);f.setLatest(otherTurn);assert.equal((await f.call('member_steer',args)).isError,true);
 f.setLatest(turnId);f.setUncertain(true);assert.equal((await f.call('member_steer',args)).structuredContent.status,'steer_unconfirmed');
 assert.equal(f.calls.filter(x=>x.method==='turn/steer').length,2);
 assert.ok(!f.calls.some(x=>['thread/start','turn/start','thread/resume'].includes(x.method)));
});
test('different subject, runner token, wrong project or native account cannot access or steer',async()=>{
 const f=fixture();assert.equal((await f.call('member_activity',{requestId},{...caller,subject:'other'})).isError,true);
 assert.equal((await f.call('member_activity',{requestId},{...caller,runner:true})).isError,true);
 assert.equal(f.calls.length,0);
 assert.equal((await f.call('member_activity',{projectId:'other',threadId})).isError,true);
 f.setThreadAccount('other');assert.equal((await f.call('member_activity',{requestId})).isError,true);
 f.setThreadAccount('owner');f.setAccount('other');assert.equal((await f.call('member_activity',{requestId})).isError,true);
 f.setAccount('owner');f.setCurrent(false);assert.equal((await f.tools.listTools(caller)).tools.length,0);
});
test('harness defaults describe actual host, workspace and instruction sources without changing mode',async()=>{
 const opts={identity:()=>({host:'atlas',user:'member',platform:'linux'}),context:async()=>({contextOutcome:'resolved',instructions:[{path:'/work/AGENTS.md'}]}),exists:async()=>true,tools:async()=>[{name:'node',path:'/usr/bin/node'},{name:'flock',path:'/usr/bin/flock'}]};
 const brief='Fix the defect',taskgraph={taskId:'p/t',taskRevision:'a',repositoryRevision:'b'};
 const p=await workerContext({mode:'implement',roots:['/work'],taskgraph,brief},opts);
 assert.match(p,/"host":"atlas","user":"member"/);assert.match(p,/sandbox_permissions: require_escalated/);assert.match(p,/Own the complete assigned outcome/);assert.match(p,/do not end the turn at an intermediate milestone/);assert.match(p,/\/work\/AGENTS.md/);assert.match(p,/worker-skill\/SKILL.md/);assert.ok(p.endsWith(brief));assert.match(p,/node, flock/);assert.ok(!p.includes("/usr/bin/node"));assert.match(p,/broker visibility is not a guarantee/);assert.match(p,/genuine problem from a runner\/environment failure/);assert.match(p,/Continue independent deliverable work/);
 const review=await workerContext({mode:'review',roots:['/work'],brief},opts);
 assert.match(review,/Honour explicit review-only or other actual constraints in the brief; remediate findings/);assert.match(review,/complete assigned outcome/);assert.ok(!review.includes('worker-skill/SKILL.md'));
});

test('activity accepts matching receipt selectors and follow without a supplied snapshot',async()=>{
 const f=fixture();
 const first=(await f.call('member_activity',{requestId,projectId:'p',threadId,limit:1})).structuredContent;
 assert.equal(first.turnId,turnId);
 const follow=(await f.call('member_activity',{requestId,waitMs:0})).structuredContent;
 assert.equal(follow.changed,false);
 const old=(await f.call('member_activity',{requestId,waitMs:0,knownSnapshot:'0'.repeat(64)})).structuredContent;
 assert.equal(old.changed,true);
 const bad=(await f.call('member_activity',{requestId,threadId:randomUUID()})).structuredContent;
 assert.equal(bad.status,'invalid_request');assert.match(bad.reason,/threadId/);
 const wrong=(await f.call('member_activity',{requestId,projectId:'other'})).structuredContent;
 assert.equal(wrong.status,'invalid_request');assert.match(wrong.reason,/projectId/);
 assert.equal((await f.call('member_activity',{requestId,waitMs:1,cursor:'old'})).structuredContent.status,'invalid_request');
 assert.match((await f.call('member_activity',{requestId,limit:31})).structuredContent.reason,/limit/);
 assert.ok(!f.calls.some(x=>['thread/start','turn/start','turn/steer'].includes(x.method)));
});

test('native Goal activity is lineage-bound and steering stops when the Goal is not active',async()=>{
 const f=fixture(),objective='private native objective';
 f.receipt.nativeGoal=true;f.receipt.goalBinding={objectiveDigest:goalDigest(objective),createdAt:1};
 const goal={threadId,objective,status:'active',createdAt:1,updatedAt:2,tokensUsed:17,timeUsedSeconds:4};f.setGoal(goal);
 const activity=(await f.call('member_activity',{requestId})).structuredContent;
 assert.deepEqual(activity.nativeGoal,{status:'active',tokensUsed:17,timeUsedSeconds:4,tokenBudget:null,createdAt:1,updatedAt:2});
 assert.ok(!JSON.stringify(activity).includes(objective));
 const steer={requestId,expectedTurnId:turnId,message:'Please verify the integration result',messageId:randomUUID()};
 assert.equal((await f.call('member_steer',steer)).structuredContent.accepted,true);
 f.setGoal({...goal,status:'complete'});
 assert.equal((await f.call('member_steer',steer)).structuredContent.status,'goal_not_active');
 assert.equal(f.calls.filter(c=>c.method==='turn/steer').length,1);
});

test('native Goal successors are visible and steerable only with verified assignment lineage',async()=>{
 const f=fixture(),objective='existing assignment';
 f.receipt.nativeGoal=true;f.receipt.goalBinding={objectiveDigest:goalDigest(objective),createdAt:1};
 f.setGoal({threadId,objective,status:'active',createdAt:1,updatedAt:2});
 f.setLatest(otherTurn);
 const steer={requestId,expectedTurnId:otherTurn,message:'Verify the existing outcome',messageId:randomUUID()};
 assert.equal((await f.call('member_steer',steer)).isError,true);
 f.setTrace({turnIds:[turnId,otherTurn],conflict:false});
 const a=(await f.call('member_activity',{requestId})).structuredContent;
 assert.equal(a.anchorTurnId,turnId);assert.equal(a.turnId,otherTurn);assert.equal(a.latestTurnId,otherTurn);
 assert.equal((await f.call('member_steer',steer)).structuredContent.accepted,true);
 f.setTrace({turnIds:[turnId,otherTurn],conflict:true});
 assert.equal((await f.call('member_steer',{...steer,messageId:randomUUID()})).isError,true);
});

test('read-only launch batches local reads without assuming tool availability or widening authority',async()=>{
 const opts={context:async()=>{throw Error('unavailable')},exists:async()=>false,tools:async()=>[]};
 const prompt=await workerContext({roots:['/work'],mode:'review',nativePermissionProfile:':read-only',brief:'Check the change'},opts);
 assert.match(prompt,/one bounded exec_command per scope/);
 assert.match(prompt,/Stay within the native read-only profile/);
 assert.match(prompt,/context_unavailable/);
 assert.doesNotMatch(prompt,/Broker PATH|require_escalated|TaskGraph task|tg context/);
});

test('independent observations isolate failures, redact diagnostics and allow a fresh read',async t=>{
 const logs=[];
 t.mock.method(console,'warn',line=>logs.push(JSON.parse(line)));
 let fault;
 const first=fixture({inject:method=>{if(method==='thread/items/list'&&fault)throw fault}});
 const other=randomUUID(),second=fixture({threadId:other});
 const read=f=>f.call('member_activity',{requestId}).then(r=>r.structuredContent);
 assert.equal((await read(first)).threadId,threadId);
 assert.equal((await read(second)).threadId,other);
 for(const [error,errorClass,retryable] of [
  [Object.assign(Error('private '+requestId),{code:'ECONNRESET'}),'transport',true],
  [Error('native deadline exceeded'),'deadline',true],
  [Error('native payload limit'),'payload_limit',false],
  [Error('native request rejected'),'rpc_rejected',false],
  [Error('native transcript scope mismatch'),'scope',false]
 ]){
  fault=error;
  const [failed,ok]=await Promise.all([read(first),read(second)]);
  assert.equal(ok.threadId,other);
  const event=logs.at(-1);
  assert.equal(event.stage,'thread/items/list');
  assert.equal(event.errorClass,errorClass);
  assert.ok(Number.isFinite(Date.parse(event.at)));
  assert.deepEqual(failed,{status:'native_observation_unavailable',correlationId:event.correlationId,retryable});
 }
 assert.equal(new Set(logs.map(e=>e.correlationId)).size,5);
 for(const value of [requestId,threadId,other,'private','Implementing'])assert.ok(!JSON.stringify(logs).includes(value));
 fault=null;
 assert.equal((await read(first)).observation,'native_page');
});
