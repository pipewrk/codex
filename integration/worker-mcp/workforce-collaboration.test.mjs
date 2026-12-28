import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {createMemberSessionRunner} from './member-session-runner.mjs';
import {createMemberActivity} from './member-activity.mjs';
import {createNativeWorker} from './native-worker.mjs';
import {createFederatedProjects} from './federated-projects.mjs';
import {createDirectMemberWork,createMemberReceiptStore} from './member-work.mjs';
import {createCollaborationHandler,collaborationTransport} from './workforce-collaboration-ipc.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';

const issuer='fixture',sponsor={issuer,subject:'sponsor'},recipient={issuer,subject:'recipient'},other={issuer,subject:'other'},runner={...recipient,runner:true};
const policy={issuer,members:[sponsor,recipient,other].map(c=>({username:c.subject,subject:c.subject}))};
async function fixture(t,{shared=true,manual=false,runnerStarted=false,longRepository=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'workforce-collaboration-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const dbPath=join(dir,'requests.sqlite');
 let at=100000,active=true,lost=false,readFailure=false,account='own-account',steers=0,starts=0,observations=0,wrongSnapshot=false;
 const threadId=randomUUID(),turnId=randomUUID(),nextTurnId=randomUUID();let latest=turnId,turnStarts=0;const roots=[longRepository?join(dir,'accessible-'+ 'a'.repeat(70),'repository-'+ 'b'.repeat(70)):'/fixture/project'],nativeProject='recipient-project';
 if(longRepository)await mkdir(join(roots[0],'.git'),{recursive:true});
 const projectRef=longRepository?'repo:'+roots[0]:nativeProject;
 const federation=longRepository?createFederatedProjects({readPolicy:async()=>({roots}),ownRepositories:dir,listChildren:async()=>[]}):undefined;
 let projectCreated=!longRepository;
 const history=[
   {id:'agent-1',type:'agentMessage',text:'Implementing a verified change'},
   {id:'private-user',type:'userMessage',content:[{type:'text',text:'PRIVATE PROMPT'}]},
   {id:'private-reasoning',type:'reasoning',content:['PRIVATE REASONING']},
   {id:'command-1',type:'commandExecution',command:'PRIVATE COMMAND',aggregatedOutput:'PRIVATE OUTPUT',cwd:'/private/path',status:'completed',exitCode:0},
   {id:'file-1',type:'fileChange',status:'completed',changes:[{path:'/fixture/project/fix.mjs',kind:{type:'update'},diff:'PRIVATE DIFF'}]}
 ];
 const rpc=async(method,p)=>{
  switch(method){
   case 'account/read':return {account:{type:'chatgpt'},userId:'recipient-user'};
   case 'account/rateLimits/read':return {accountId:account,ordinaryUsageAllowed:true,rateLimits:{spendControlReached:false}};
   case 'project/list':return {data:projectCreated?[{id:nativeProject,roots:roots.map(path=>({path}))}]:[],nextCursor:null};
   case 'project/create':assert.deepEqual(p.roots,roots.map(path=>({path})));assert.equal(p.metadata['estate.repository'],projectRef);projectCreated=true;return {project:{id:nativeProject,roots:p.roots}};
   case 'project/read':return {project:{id:nativeProject,roots:roots.map(path=>({path}))}};
   case 'thread/start':starts++;return {thread:{id:threadId,projectId:nativeProject},cwd:roots[0],runtimeWorkspaceRoots:roots,modelProvider:'openai',activePermissionProfile:{id:p.permissions},approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,sandbox:p.permissions===':workspace'?{type:'workspaceWrite',networkAccess:false,writableRoots:roots}:{type:'dangerFullAccess'}};
   case 'thread/resume':return {thread:{id:threadId,projectId:nativeProject},cwd:roots[0],runtimeWorkspaceRoots:roots,modelProvider:'openai',activePermissionProfile:{id:p.permissions},approvalPolicy:p.approvalPolicy,approvalsReviewer:p.approvalsReviewer,sandbox:{type:'workspaceWrite',networkAccess:false,writableRoots:roots}};
   case 'turn/start':turnStarts++;latest=turnStarts===1?turnId:nextTurnId;active=true;return {turn:{id:latest}};
   case 'thread/read':return {thread:{id:threadId,projectId:nativeProject,status:active?{type:'active',activeFlags:[]}:{type:'notLoaded'}}};
   case 'thread/turns/list':if(p.itemsView==='full')observations++;return {data:[{id:latest,status:active?'inProgress':'completed',items:history},...(latest!==turnId?[{id:turnId,status:'completed',items:history}]:[])]};
   case 'thread/items/list':if(readFailure)throw Error('history unavailable');return {data:history.map(item=>({turnId:wrongSnapshot?randomUUID():p.turnId,item})),nextCursor:null};
   case 'turn/steer':steers++;assert.equal(p.threadId,threadId);assert.equal(p.expectedTurnId,turnId);if(lost)throw Error('lost response');history.unshift({id:'agent-steered-'+steers,type:'agentMessage',text:'Coordinator context received'});return {turnId};
   default:throw Error(method);
  }
 };
 const native=createMemberSessionRunner({issuer,subject:recipient.subject,memberName:'recipient',directory:dir,isCurrent:()=>true,workerFactory:opts=>createNativeWorker({...opts,withRpc:fn=>fn(rpc),resolveRoots:async()=>roots,federation}),activityFactory:opts=>createMemberActivity({...opts,withRpc:fn=>fn(rpc)})});
 let w=createWorkforceRequests({databasePath:dbPath,policy,isCurrent:()=>true,now:()=>at});
 t.after(()=>{w.close();native.close()});
 const store=createMemberReceiptStore(dir);
 const own=createDirectMemberWork({issuer,subject:recipient.subject,memberName:'recipient',store,isCurrent:()=>true,worker:createNativeWorker({withRpc:fn=>fn(rpc),resolveRoots:async()=>roots,federation})});
 const socketPath=join(dir,'collaboration.sock');
 let transport;
 if(manual){
  const handler=createCollaborationHandler({issuer,subject:recipient.subject,memberName:'recipient',store,isCurrent:()=>true,authenticate:async token=>[sponsor,recipient,other].find(c=>c.subject===token),activityFactory:opts=>createMemberActivity({...opts,withRpc:fn=>fn(rpc)}),workerFactory:opts=>createNativeWorker({...opts,withRpc:fn=>fn(rpc),resolveRoots:async()=>roots,federation})});
  const server=createServer(async(req,res)=>{if(!await handler(req,res)){res.writeHead(404);res.end();}});
  server.listen(socketPath);await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  transport=(actor,envelope)=>collaborationTransport({socketPath,token:actor.subject})(envelope);
 }
 const call=(actor,name,args={})=>w.callTool(actor,{name,arguments:args},actor.runner?native:manual?{
  ...(actor===recipient?own:{}),collaborate:(_subject,envelope)=>transport(actor,envelope)
 }:null);
 const sessionId=randomUUID(),requestId=randomUUID();
 const offer={requestId:sessionId,recipient:'recipient',projectRef,brief:'Deliver project outcome',executionMode:'implement',shareWorkerActivity:shared};
 assert.equal((await call(sponsor,'workforce_request',offer)).structuredContent.status,'pending');
 assert.equal((await call(recipient,'workforce_accept',{requestId:sessionId,decision:'accept'})).structuredContent.status,'accepted');
 if(!manual||runnerStarted){
  const challenge=w.createRunnerChallenge(recipient,sessionId).structuredContent.challenge;
  assert.equal((await call(runner,'workforce_runner_activate',{sessionId,challenge})).structuredContent.activated,true);
 }
 await call(sponsor,'workforce_session_job',{sessionId,requestId,brief:'Implement and verify'});
 const tick=()=>call(runner,'workforce_runner_tick',{sessionId});
 const dispatched=await (manual&&!runnerStarted?call(recipient,'workforce_execute',{requestId}):tick());
 assert.equal(dispatched.structuredContent.status,'accepted',JSON.stringify(dispatched));
 const activity=(actor=sponsor)=>call(actor,'workforce_activity',{requestId});
 const queue=(args={},actor=sponsor)=>call(actor,'workforce_steer',{requestId,expectedTurnId:turnId,messageId:randomUUID(),message:'Please finish the verification.',...args});
 return {offer,sessionId,requestId,threadId,turnId,call,activity,queue,tick,native,transport,
  advance:ms=>{at+=ms},restart:()=>{w.close();w=createWorkforceRequests({databasePath:dbPath,policy,isCurrent:()=>true,now:()=>at})},
  setLost:v=>lost=v,setActive:v=>active=v,setReadFailure:v=>readFailure=v,setAccount:v=>account=v,setWrongSnapshot:v=>wrongSnapshot=v,
  starts:()=>starts,turnStarts:()=>turnStarts,nextTurnId,steers:()=>steers,observations:()=>observations};
}

test('accepted recipient collaboration shares only bound visible work; sponsor steer survives restart without replay',async t=>{
 const f=await fixture(t);
 const opened=(await f.call(recipient,'workforce_session_read',{sessionId:f.sessionId})).structuredContent;
 assert.equal(opened.shareWorkerActivity,true);assert.match(opened.brief,/Worker collaboration:/);
 assert.equal((await f.call(sponsor,'workforce_request',{...f.offer,shareWorkerActivity:false})).isError,true);
 assert.equal((await f.activity(other)).isError,true);
 assert.equal((await f.activity()).structuredContent.activity,null);
 assert.equal((await f.tick()).structuredContent.status,'activity_observed');
 const a=(await f.activity()).structuredContent;
 assert.equal(a.activity.executor.member,'recipient');assert.equal(a.activity.threadId,f.threadId);assert.equal(a.activity.turnId,f.turnId);
 assert.deepEqual(a.activity.items.map(i=>i.type),['agentMessage','commandExecution','fileChange']);
 assert.ok(!JSON.stringify(a).includes('PRIVATE'));
 assert.equal(a.activity.items[1].exitCode,0);
 assert.equal((await f.queue({},other)).isError,true);
 assert.equal((await f.queue({},recipient)).isError,true);
 assert.equal((await f.queue({expectedTurnId:randomUUID()})).structuredContent.status,'turn_not_active');
 const messageId=randomUUID(),args={messageId,message:'Use the coordinator evidence'};
 assert.equal((await f.queue(args)).structuredContent.status,'queued');assert.equal(f.steers(),0);
 assert.equal((await f.queue(args)).structuredContent.reused,true);
 assert.equal((await f.queue({...args,message:'changed'})).structuredContent.status,'message_conflict');
 f.restart();
 assert.equal((await f.tick()).structuredContent.status,'intervention_accepted');assert.equal(f.steers(),1);
 assert.equal((await f.queue(args)).structuredContent.status,'accepted');
 f.advance(10001);
 assert.equal((await f.tick()).structuredContent.status,'activity_observed');
 assert.ok((await f.activity()).structuredContent.activity.items.some(i=>i.text==='Coordinator context received'));
 assert.equal((await f.tick()).structuredContent.status,'running');assert.equal(f.observations(),1);
 f.setLost(true);const lostId=randomUUID();
 assert.equal((await f.queue({messageId:lostId})).structuredContent.status,'queued');
 assert.equal((await f.tick()).structuredContent.status,'intervention_unconfirmed');assert.equal(f.steers(),2);
 f.restart();
 assert.equal((await f.queue({messageId:lostId})).structuredContent.status,'unconfirmed');
 await f.tick();assert.equal(f.steers(),2);assert.equal(f.starts(),1);
 f.setActive(false);f.advance(10001);await f.tick();await f.tick();
 assert.equal((await f.call(sponsor,'workforce_read',{requestId:f.requestId})).structuredContent.status,'completed');
 assert.equal((await f.queue()).isError,true);
});
test('no sharing without original decision; relay failures do not starve normal native observation',async t=>{
 const absent=await fixture(t,{shared:false});
 assert.equal((await absent.activity()).isError,true);assert.equal((await absent.queue()).isError,true);
 assert.equal((await absent.tick()).structuredContent.status,'running');
 const f=await fixture(t);
 f.setReadFailure(true);assert.equal((await f.tick()).structuredContent.status,'running');assert.equal(f.observations(),1);
 assert.equal((await f.tick()).structuredContent.status,'running');assert.equal(f.observations(),2);
 f.setReadFailure(false);f.advance(10001);f.setWrongSnapshot(true);
 assert.equal((await f.tick()).structuredContent.status,'running');
 assert.equal((await f.activity()).structuredContent.activity,null);
 f.setWrongSnapshot(false);f.advance(10001);assert.equal((await f.tick()).structuredContent.status,'activity_observed');
 const queued=await f.queue();assert.equal(queued.structuredContent.status,'queued');
 await f.call(recipient,'workforce_session_revoke',{sessionId:f.sessionId});
 assert.equal((await f.tick()).structuredContent.status,'closed');
 assert.equal((await f.activity()).isError,true);assert.equal((await f.queue()).isError,true);assert.equal(f.steers(),0);
});
test('sponsor activity reconciles an exact native terminal turn when accepted ledger lacks turnStatus',async t=>{
 const f=await fixture(t,{manual:true});
 const before=(await f.activity()).structuredContent.executionReceipt;
 assert.equal(before.status,'accepted');assert.equal(before.turnStatus,undefined);
 f.setActive(false);f.advance(10001);
 const observed=(await f.activity()).structuredContent;
 assert.equal(observed.executionReceipt.threadId,f.threadId);
 assert.equal(observed.executionReceipt.turnId,f.turnId);
 assert.equal(observed.executionReceipt.turnStatus,'completed');
 assert.equal(observed.executionReceipt.readback,'native_history_verified');
 assert.equal(f.starts(),1,'reconciliation must not create another native thread');
});
test('recipient native broker refuses unpinned, wrong-session and changed-owner activity or intervention',async t=>{
 const f=await fixture(t);
 const native=(name,args,c=runner)=>f.native.callTool(c,{name,arguments:args});
 assert.equal((await native('member_runner_activity',{sessionId:f.sessionId,requestId:f.requestId},sponsor)).isError,true);
 assert.equal((await native('member_runner_activity',{sessionId:randomUUID(),requestId:f.requestId})).isError,true);
 const another=randomUUID();
 assert.equal((await native('member_runner_pin',{sessionId:another,projectId:f.offer.projectRef})).structuredContent.pinned,true);
 assert.equal((await native('member_runner_activity',{sessionId:another,requestId:f.requestId})).isError,true);
 assert.equal((await native('member_runner_steer',{sessionId:another,requestId:f.requestId,expectedTurnId:f.turnId,messageId:randomUUID(),message:'wrong session'})).isError,true);
 assert.equal((await native('member_runner_activity',{sessionId:f.sessionId,requestId:f.requestId,includeCommandOutput:true})).isError,true);
 f.setAccount('other-account');
 assert.equal((await native('member_runner_activity',{sessionId:f.sessionId,requestId:f.requestId})).isError,true);
 assert.equal((await native('member_runner_steer',{sessionId:f.sessionId,requestId:f.requestId,expectedTurnId:f.turnId,messageId:randomUUID(),message:'wrong owner'})).isError,true);
 assert.equal(f.steers(),0);
});

test('manual accepted jobs support direct sponsor collaboration without a runner grant',async t=>{
 const f=await fixture(t,{manual:true});
 const initial=(await f.activity()).structuredContent;
 assert.equal(initial.runnerEnabled,false);
 assert.equal(initial.activity.threadId,f.threadId);assert.equal(initial.activity.turnId,f.turnId);
 assert.deepEqual(initial.activity.items.map(i=>i.type),['agentMessage','commandExecution','fileChange']);
 assert.ok(!JSON.stringify(initial).includes('PRIVATE'));
 assert.equal((await f.activity(other)).isError,true);
 assert.equal((await f.queue({expectedTurnId:randomUUID()},recipient)).isError,true);
 const messageId=randomUUID(),message='Complete the existing work';
 const sent=(await f.queue({messageId,message})).structuredContent;
 assert.equal(sent.status,'accepted');assert.equal(f.steers(),1);assert.equal(f.starts(),1);
 assert.equal((await f.queue({messageId,message})).structuredContent.reused,true);assert.equal(f.steers(),1);
 assert.equal((await f.queue({messageId,message:'different'})).structuredContent.status,'message_conflict');
 const authority={sessionId:f.sessionId,requestId:f.requestId,sender:sponsor.subject,recipient:recipient.subject,projectRef:f.offer.projectRef,threadId:f.threadId,turnId:f.turnId,accountRef:initial.executionReceipt.executor.accountRef};
 await assert.rejects(f.transport(other,{authority,operation:'activity',arguments:{requestId:f.requestId}}));
 const bad=await f.transport(sponsor,{authority:{...authority,threadId:randomUUID()},operation:'activity',arguments:{requestId:f.requestId}});
 assert.equal(bad.isError,true);
 f.setAccount('different');f.advance(11000);
 const denied=await f.transport(sponsor,{authority,operation:'activity',arguments:{requestId:f.requestId}});
 assert.equal(denied.isError,true);
 f.setAccount('own-account');
 assert.equal((await f.call(sponsor,'workforce_session_revoke',{sessionId:f.sessionId})).structuredContent.status,'cancelled');
 assert.equal((await f.activity()).isError,true);assert.equal((await f.queue()).isError,true);
});

test('sponsor continues a stopped authorised manual job on its original thread without recipient reporting or runner grant',async t=>{
 const f=await fixture(t,{manual:true});
 f.setActive(false);
 const childId=randomUUID(),job={sessionId:f.sessionId,requestId:childId,brief:'Continue and verify the original assignment',continueFrom:f.requestId};
 const recorded=(await f.call(sponsor,'workforce_session_job',job)).structuredContent;
 assert.equal(recorded.status,'accepted');
 assert.equal((await f.call(sponsor,'workforce_read',{requestId:f.requestId})).structuredContent.executionReceipt.turnStatus,'completed');
 const started=await f.call(sponsor,'workforce_execute',{requestId:childId});
 assert.equal(started.structuredContent.status,'accepted',JSON.stringify(started));
 assert.equal(started.structuredContent.threadId,f.threadId);
 assert.equal(started.structuredContent.turnId,f.nextTurnId);
 assert.equal(f.starts(),1);
 assert.equal(f.turnStarts(),2);
 assert.equal((await f.call(sponsor,'workforce_execute',{requestId:childId})).structuredContent.turnId,f.nextTurnId);
 assert.equal(f.turnStarts(),2);
 const another=randomUUID();
 await f.call(sponsor,'workforce_session_job',{sessionId:f.sessionId,requestId:another,brief:'Unrelated fresh job'});
 assert.equal((await f.call(sponsor,'workforce_execute',{requestId:another})).isError,true);
 assert.equal((await f.call(other,'workforce_execution',{requestId:childId})).isError,true);
 await f.call(recipient,'workforce_session_revoke',{sessionId:f.sessionId});
 assert.equal((await f.call(sponsor,'workforce_execution',{requestId:childId})).isError,true);
});

test('either participant resumes the same stopped manual worker without a separate report or duplicate turn',async t=>{
 for(const actor of [recipient,sponsor])for(const runnerStarted of [false,true]){
  const f=await fixture(t,{manual:true,runnerStarted});f.setActive(false);
  const resumed=await f.call(actor,'workforce_resume',{requestId:f.requestId});
  assert.equal(resumed.structuredContent.status,'accepted',JSON.stringify(resumed));
  assert.equal(resumed.structuredContent.threadId,f.threadId);assert.equal(resumed.structuredContent.turnId,f.nextTurnId);
  const replay=await f.call(actor,'workforce_resume',{requestId:f.requestId});
  assert.equal(replay.structuredContent.turnId,f.nextTurnId);assert.equal(f.starts(),1);assert.equal(f.turnStarts(),2);
  assert.equal((await f.call(other,'workforce_resume',{requestId:f.requestId})).isError,true);
 }
});

test('recipient steers their own shared active assignment using the same native broker',async t=>{
 const f=await fixture(t,{manual:true,runnerStarted:true});
 const sent=await f.queue({},recipient);assert.equal(sent.structuredContent.status,'accepted',JSON.stringify(sent));
 assert.equal(f.steers(),1);assert.equal(f.starts(),1);
});

test('long repository reference retains native owner and thread through manual and runner dispatch, collaboration and continuation',async t=>{
 for(const runnerStarted of [false,true]){
  const f=await fixture(t,{manual:true,runnerStarted,longRepository:true});
  assert.ok(f.offer.projectRef.startsWith('repo:/'));
  assert.ok(f.offer.projectRef.length>128&&f.offer.projectRef.length<4096);
  const activity=await f.activity();
  assert.equal(activity.isError,false,JSON.stringify(activity));
  assert.equal(activity.structuredContent.executionReceipt.projectId,f.offer.projectRef);
  assert.ok(activity.structuredContent.activity,JSON.stringify(activity.structuredContent));
  assert.equal(activity.structuredContent.executionReceipt.nativeProjectId,'recipient-project');
  assert.equal(f.starts(),1);
  assert.equal((await f.activity(other)).isError,true);
  f.setActive(false);
  const childId=randomUUID();
  assert.equal((await f.call(sponsor,'workforce_session_job',{sessionId:f.sessionId,requestId:childId,
   brief:'Continue the long repository assignment',continueFrom:f.requestId})).structuredContent.status,'accepted');
  const continued=await f.call(sponsor,'workforce_execute',{requestId:childId});
  assert.equal(continued.structuredContent.status,'accepted',JSON.stringify(continued));
  assert.equal(continued.structuredContent.projectId,f.offer.projectRef);
  assert.equal(continued.structuredContent.threadId,f.threadId);
  assert.equal(continued.structuredContent.turnId,f.nextTurnId);
  assert.equal(f.turnStarts(),2);
  assert.equal((await f.call(sponsor,'workforce_execute',{requestId:childId})).structuredContent.turnId,f.nextTurnId);
  assert.equal(f.turnStarts(),2);
  assert.equal((await f.call(other,'workforce_execution',{requestId:childId})).isError,true);
  await f.call(recipient,'workforce_session_revoke',{sessionId:f.sessionId});
  assert.equal((await f.call(sponsor,'workforce_execution',{requestId:childId})).isError,true);
 }
});
