import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm,mkdir,writeFile,readFile,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {createMemberSessionRunner} from './member-session-runner.mjs';
import {createNativeWorker} from './native-worker.mjs';
import {inspectTaskGraph,taskGraphEvidence} from './taskgraph-binding.mjs';
import {createSessionTick} from './session-runner-tick.mjs';
const issuer='fixture',a={issuer,subject:'a'},b={issuer,subject:'b'},runner={...b,runner:true},c={issuer,subject:'c'};
const policy={issuer,members:[a,b,c].map(v=>({username:v.subject,subject:v.subject}))};
const binding={projectId:'fixture',taskId:'fixture/task',taskRevision:'a'.repeat(64),repositoryRevision:'b'.repeat(40)};
const nativeLibrary='/opt/taskgraph/current/dist/src/empirical-work/public.js';
const installed=await access(nativeLibrary).then(()=>true,()=>false);
test('completed native Goal evidence binds optional TaskGraph run to its correlated completion turn',async()=>{
 const completionTurnId=randomUUID();let emitted=[];
 const receipt={taskgraph:binding,taskgraphVerifiedAt:100,threadId:randomUUID(),turnId:randomUUID(),firstTurnObservedAt:110,nativeGoal:true,assignmentStatus:'complete',completionTurnId};
 const result=await taskGraphEvidence(binding,receipt,'goal-request',{sourceId:'fixture',load:async()=>({createWorkLedger:async r=>r,appendWorkEvents:async(_l,e)=>(emitted=e,{events:e}),createTaskGraphRunReference:async(_l,v)=>v})});
 assert.equal(result.status,'bound');assert.equal(result.runReference.runId,receipt.threadId+'/'+completionTurnId);
 assert.equal(result.runReference.attempt.completionTurnId,completionTurnId);
 assert.equal(emitted.find(e=>e.kind==='run.bound').data.runId,result.runReference.runId);
});
test('session jobs preserve task revision, block duplicate live attempts, use recipient broker and export actual receipt binding',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'tg-wire-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let graphState='taskgraph_blocked',checks=0,starts=0,turns=0,driftOnStart=false;
 const threadId=randomUUID(),turnId=randomUUID(),roots=['/fixture/project'];
 const rpc=async(method,p)=>{
  switch(method){
   case 'account/read':return {account:{type:'chatgpt'},userId:'fixture-recipient'};
   case 'account/rateLimits/read':return {accountId:'fixture-own-account',ordinaryUsageAllowed:true,rateLimits:{spendControlReached:false}};
   case 'project/read':return {project:{id:'native-project',roots:roots.map(path=>({path}))}};
   case 'thread/start':starts++;if(driftOnStart)graphState='taskgraph_revision_changed';return {thread:{id:threadId,projectId:'native-project'},cwd:roots[0],runtimeWorkspaceRoots:roots,modelProvider:'openai',activePermissionProfile:{id:p.permissions},approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,sandbox:p.permissions===':workspace'?{type:'workspaceWrite',networkAccess:false,writableRoots:roots}:{type:'dangerFullAccess'}};
   case 'turn/start':turns++;assert.match(p.input[0].text,/TaskGraph task: fixture\/task at "plan\/task.md"/);return {turn:{id:turnId}};
   case 'thread/read':return {thread:{id:threadId,projectId:'native-project',status:{type:'notLoaded'}}};
   case 'thread/turns/list':return {data:[{id:turnId,status:'completed',items:[{type:'agentMessage',text:'Verified result'}]}]};
   default:throw Error(method);
  }
 };
 const native=createMemberSessionRunner({issuer,subject:b.subject,directory:dir,isCurrent:()=>true,workerFactory:opts=>createNativeWorker({...opts,withRpc:fn=>fn(rpc),resolveRoots:async()=>roots,readTaskGraph:async(root,ref,onVerified)=>{onVerified?.("plan/task.md");checks++;assert.equal(root,roots[0]);assert.deepEqual(ref,binding);return graphState}})});
 const w=createWorkforceRequests({databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true});
 const call=(actor,name,args={})=>w.callTool(actor,{name,arguments:args},actor.runner?native:null);
 try{
  const sessionId=randomUUID(),requestId=randomUUID();
  await call(a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef:'native-project',brief:'Review the authorised project independently'});
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  const challenge=w.createRunnerChallenge(b,sessionId).structuredContent.challenge;
  assert.equal((await call(runner,'workforce_runner_activate',{sessionId,challenge})).structuredContent.activated,true);
  const job={requestId,sessionId,brief:'Review the native task',taskgraph:binding};
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.status,'accepted');
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.status,'accepted');
  assert.equal((await call(a,'workforce_session_job',{...job,taskgraph:{...binding,taskRevision:'c'.repeat(64)}})).isError,true);
  assert.equal((await call(a,'workforce_session_job',{...job,requestId:randomUUID()})).structuredContent.status,'taskgraph_attempt_active');
  assert.equal((await call(c,'workforce_task_evidence',{requestId})).isError,true);
  assert.equal((await call(a,'workforce_task_evidence',{requestId})).structuredContent.status,'unverified');
  assert.equal((await call(runner,'workforce_runner_tick',{sessionId})).structuredContent.status,'taskgraph_blocked');
  assert.equal(starts,0);assert.equal(turns,0);
  assert.equal((await call(a,'workforce_read',{requestId})).structuredContent.executionReceipt.reason,'taskgraph_blocked');
  assert.equal((await call(a,'workforce_session_read',{sessionId})).structuredContent.admission.status,'available');
  graphState='ready';
  await call(runner,'workforce_runner_tick',{sessionId});
  assert.equal(starts,1);assert.equal(turns,1);assert.equal(checks,3);
  await call(runner,'workforce_runner_tick',{sessionId});
  const completed=(await call(a,'workforce_read',{requestId})).structuredContent;
  assert.equal(completed.status,'completed');assert.deepEqual(completed.taskgraph,binding);
  assert.equal(completed.executionReceipt.turnId,turnId);
  if(installed){
   const e=(await call(a,'workforce_task_evidence',{requestId})).structuredContent;
   assert.equal(e.status,'bound');assert.equal(e.runReference.attempt.attemptId,requestId);
   assert.equal(e.runReference.runId,threadId+'/'+turnId);
   assert.deepEqual(e,(await call(b,'workforce_task_evidence',{requestId})).structuredContent);
   assert.equal(e.ledger.events.some(x=>x.kind==='acceptance.recorded'),false);
  }
  const drift={...job,requestId:randomUUID()};await call(a,'workforce_session_job',drift);
  graphState='taskgraph_revision_changed';
  assert.equal((await call(runner,'workforce_runner_tick',{sessionId})).structuredContent.status,'taskgraph_revision_changed');
  assert.equal((await call(a,'workforce_read',{requestId:drift.requestId})).structuredContent.status,'failed');
  assert.equal(turns,1);
  const uncertain={...job,requestId:randomUUID()};await call(a,'workforce_session_job',uncertain);
  graphState='ready';driftOnStart=true;
  await call(runner,'workforce_runner_tick',{sessionId});
  const u=(await call(a,'workforce_read',{requestId:uncertain.requestId})).structuredContent;
  assert.equal(u.executionReceipt.status,'reconciliation_required');assert.equal(u.executionReceipt.turnId,null);
  assert.equal(turns,1);await call(runner,'workforce_runner_tick',{sessionId});assert.equal(turns,1);
 }finally{w.close();native.close()}
});
test('graph-blocked job does not prevent an independent job',async()=>{
 const jobs=[{requestId:'blocked',executionReceipt:{status:'pending',reason:'taskgraph_blocked'}},{requestId:'independent'}];
 let executed;
 const tick=createSessionTick({now:()=>1000});
 const out=await tick({session:{status:'accepted',admission:{status:'available',observedAt:new Date(1000).toISOString()}},readJobs:()=>jobs,execute:async j=>{executed=j.requestId;return {structuredContent:{status:'accepted'}}}});
 assert.equal(executed,'independent');assert.equal(out.status,'accepted');
});
test('installed native TaskGraph CLI enforces actual repository, task revision and dependencies',{skip:!installed},async t=>{
 const root=await mkdtemp(join(tmpdir(),'tg-native-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const tg=(...args)=>execFileSync('/usr/local/bin/tg',args,{cwd:root,encoding:'utf8'});
 const git=(...args)=>execFileSync('/usr/bin/git',args,{cwd:root,encoding:'utf8'});
 git('init','-q');git('config','user.name','Fixture');git('config','user.email','fixture@example.invalid');
 tg('init','--tracking','tracked','--apply');
 const config=JSON.parse(await readFile(join(root,'.taskgraph/project.json'),'utf8'));
 const graph=config.graphs[0];
 const folder=join(root,'.taskgraph',graph.tasksRoot);
 await mkdir(folder,{recursive:true});
 const task=(id,depends)=>'---\nid: '+id+'\ntitle: Fixture '+id+'\nstage: operations\nstatus: proposed\npriority: normal\ndepends_on: '+(depends?'\n  - '+depends:'[]')+'\ndecision_dependencies: []\nconflicts_with: []\nreview_owner: human\nupdated_at: 2026-12-19\nrequired_reading: []\n---\n\n# Fixture\n\n## Objective\n\nRead-only check.\n\n## Acceptance\n\nEvidence.\n';
 const base=task('base'),child=task('child','base');
 await writeFile(join(folder,'base.md'),base);await writeFile(join(folder,'child.md'),child);
 git('add','.');git('commit','-qm','fixture');
 const ref=(id,body)=>({projectId:config.project.id,taskId:graph.id+'/'+id,taskRevision:createHash('sha256').update(body).digest('hex'),repositoryRevision:git('rev-parse','HEAD').trim()});
 const b=ref('base',base),c=ref('child',child);
 const verified=[];
 assert.equal(await inspectTaskGraph(root,b,p=>verified.push(p)),'ready');
 assert.deepEqual(verified,[join('.taskgraph',graph.tasksRoot,'base.md')]);
 assert.equal(await inspectTaskGraph(root,c,p=>verified.push(p)),'taskgraph_blocked');
 assert.equal(await inspectTaskGraph(root,{...b,projectId:'wrong'}),'taskgraph_unavailable');
 await writeFile(join(folder,'base.md'),base+'\nChanged.\n');
 assert.equal(await inspectTaskGraph(root,b,p=>verified.push(p)),'taskgraph_revision_changed');
 assert.equal(verified.length,1);
});

test('cross-session claims survive restart, withdrawn undispatched work releases, uncertain dispatch stays held',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'tg-claim-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const databasePath=join(dir,'requests.sqlite');
 let w=createWorkforceRequests({databasePath,policy,isCurrent:()=>true});
 const own={callTool:async(_c,p)=>p.name==='member_runner_pin'?{structuredContent:{pinned:true,status:'ordinary_allowed'}}:Promise.reject(Error('lost native reply'))};
 const call=(actor,name,args={})=>w.callTool(actor,{name,arguments:args},actor.runner?own:null);
 const session=async sender=>{
  const sessionId=randomUUID();
  const offer=await call(sender,'workforce_request',{requestId:sessionId,recipient:'b',projectRef:'native-project',brief:'Review task independently'});
  assert.equal(offer.structuredContent.status,'pending');
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  const challenge=w.createRunnerChallenge(b,sessionId).structuredContent.challenge;
  assert.equal((await call(runner,'workforce_runner_activate',{sessionId,challenge})).structuredContent.activated,true);
  return sessionId;
 };
 try{
  const s1=await session(a),s2=await session(c);
  const one={requestId:randomUUID(),sessionId:s1,brief:'Review',taskgraph:binding};
  const two={...one,requestId:randomUUID(),sessionId:s2};
  assert.equal((await call(a,'workforce_session_job',one)).structuredContent.taskgraphClaim,'queued');
  assert.equal((await call(c,'workforce_session_job',two)).structuredContent.status,'taskgraph_attempt_active');
  assert.equal((await call(c,'workforce_task_withdraw',{requestId:one.requestId})).isError,true);
  assert.equal((await call(a,'workforce_task_withdraw',{requestId:one.requestId})).structuredContent.status,'cancelled');
  assert.equal((await call(c,'workforce_session_job',two)).structuredContent.status,'accepted');
  await call(runner,'workforce_runner_tick',{sessionId:s2});
  assert.equal((await call(c,'workforce_read',{requestId:two.requestId})).structuredContent.taskgraphClaim,'held_after_dispatch');
  assert.equal((await call(c,'workforce_task_withdraw',{requestId:two.requestId})).structuredContent.status,'taskgraph_native_reconciliation_required');
  assert.equal((await call(b,'workforce_report',{requestId:two.requestId,outcome:'failed',report:'Manual failure'})).structuredContent.status,'taskgraph_native_reconciliation_required');
  await call(c,'workforce_session_revoke',{sessionId:s2});
  w.close();w=createWorkforceRequests({databasePath,policy,isCurrent:()=>true});
  assert.equal((await call(c,'workforce_read',{requestId:two.requestId})).structuredContent.taskgraphClaim,'held_after_dispatch');
  assert.equal((await call(a,'workforce_session_job',{...one,requestId:randomUUID()})).structuredContent.status,'taskgraph_attempt_active');
 }finally{w.close()}
});

test('accepted recipient session delivers and continues original thread without new consent',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'tg-continuation-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const threadId=randomUUID(),roots=['/fixture/project'],turns=[];
 let starts=0,resumes=0;
 const rpc=async(method,p)=>{
  switch(method){
   case 'account/read':return {account:{type:'chatgpt'},userId:'recipient-b'};
   case 'account/rateLimits/read':return {accountId:'recipient-b-account',ordinaryUsageAllowed:true,rateLimits:{spendControlReached:false}};
   case 'project/read':return {project:{id:'native-project',roots:roots.map(path=>({path}))}};
   case 'thread/start':starts++;return {thread:{id:threadId,projectId:'native-project'},cwd:roots[0],runtimeWorkspaceRoots:roots,modelProvider:'openai',activePermissionProfile:{id:p.permissions},approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,sandbox:p.permissions===':workspace'?{type:'workspaceWrite',networkAccess:false,writableRoots:roots}:{type:'dangerFullAccess'}};
   case 'thread/resume':resumes++;assert.equal(p.threadId,threadId);return {thread:{id:threadId,projectId:'native-project'},cwd:roots[0],runtimeWorkspaceRoots:roots,modelProvider:'openai',activePermissionProfile:{id:p.permissions},approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,sandbox:p.permissions===':workspace'?{type:'workspaceWrite',networkAccess:false,writableRoots:roots}:{type:'dangerFullAccess'}};
   case 'thread/read':return {thread:{id:threadId,projectId:'native-project',status:{type:'notLoaded'}}};
   case 'thread/turns/list':return {data:turns.slice(0,p.limit),nextCursor:null};
   case 'turn/start':{const turn={id:randomUUID(),clientTurnId:p.clientUserMessageId,status:'completed',items:[{type:'commandExecution',exitCode:0},{type:'agentMessage',text:'Verified fixture delivery'}]};turns.unshift(turn);return {turn};}
   default:throw Error(method);
  }
 };
 const native=createMemberSessionRunner({issuer,subject:b.subject,memberName:'b',directory:dir,isCurrent:()=>true,workerFactory:opts=>createNativeWorker({...opts,withRpc:fn=>fn(rpc),resolveRoots:async()=>roots,readTaskGraph:async()=> 'ready'})});
 const w=createWorkforceRequests({databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true});
 const call=(actor,name,args={})=>w.callTool(actor,{name,arguments:args},actor.runner?native:null);
 try{
  const sessionId=randomUUID(),first=randomUUID(),next=randomUUID();
  await call(a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef:'native-project',brief:'Deliver and verify',executionMode:'implement'});
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  const challenge=w.createRunnerChallenge(b,sessionId).structuredContent.challenge;
  assert.equal((await call(runner,'workforce_runner_activate',{sessionId,challenge})).structuredContent.activated,true);
  await call(a,'workforce_session_job',{requestId:first,sessionId,brief:'Implement',taskgraph:binding});
  await call(runner,'workforce_runner_tick',{sessionId});await call(runner,'workforce_runner_tick',{sessionId});
  const prior=(await call(a,'workforce_read',{requestId:first})).structuredContent;
  assert.equal(prior.executionReceipt.deliveryStatus,'needs_review');assert.equal(prior.executionReceipt.executor.member,'b');
  const follow={requestId:next,sessionId,brief:'Continue and verify',continueFrom:first,taskgraph:binding};
  assert.equal((await call(a,'workforce_session_job',follow)).structuredContent.status,'accepted');
  assert.equal((await call(a,'workforce_session_job',{...follow,requestId:randomUUID()})).structuredContent.status,'continuation_exists');
  assert.equal((await call(a,'workforce_session_job',follow)).structuredContent.status,'accepted');
  await call(runner,'workforce_runner_tick',{sessionId});await call(runner,'workforce_runner_tick',{sessionId});
  const done=(await call(a,'workforce_read',{requestId:next})).structuredContent;
  assert.equal(done.executionReceipt.threadId,prior.executionReceipt.threadId);assert.notEqual(done.executionReceipt.turnId,prior.executionReceipt.turnId);
  assert.deepEqual(done.executionReceipt.executor,prior.executionReceipt.executor);assert.equal(done.executionReceipt.continueFrom,first);
  assert.equal(done.executionReceipt.executionEvidence.successfulCommands,1);assert.equal(done.executionReceipt.deliveryStatus,'needs_review');
  assert.equal((await call(a,'workforce_read',{requestId:first})).structuredContent.nextRequestId,next);
  assert.equal(starts,1);assert.equal(resumes,1);assert.equal(turns.length,2);
  assert.equal((await call(c,'workforce_read',{requestId:next})).isError,true);
 }finally{w.close();native.close()}
});

test('active and unobservable jobs cannot monopolise independent dispatch',async()=>{
 const active={requestId:'active',executionReceipt:{status:'accepted',threadId:'t',turnId:'u'}};
 const uncertain={requestId:'uncertain',executionReceipt:{status:'reconciliation_required'}};
 const next={requestId:'independent'};
 const jobs=[active,uncertain,next],observed=[],dispatched=[];
 const tick=createSessionTick({now:()=>1000});
 const options={session:{requestId:'s',status:'accepted',admission:{status:'available',observedAt:new Date(1000).toISOString()}},readJobs:()=>jobs,
   observe:async j=>{observed.push(j.requestId);return {isError:true}},execute:async j=>{dispatched.push(j.requestId);return {structuredContent:{status:'accepted'}}}};
 await tick(options);assert.deepEqual(dispatched,['independent']);assert.deepEqual(observed,['active']);
 jobs.pop();
 await tick(options);assert.deepEqual(observed,['active','uncertain']);assert.equal(dispatched.length,1);
});
