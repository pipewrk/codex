import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {createNativeWorker} from './native-worker.mjs';
import {createWorkforceBindingResolver} from './workforce-binding.mjs';
import {createMemberWork,createDirectMemberWork,createMemberReceiptStore} from './member-work.mjs';
const caller={issuer:'issuer',subject:'subject'};
async function fixture(t,{allowed=true,change=false,scopeMismatch=false,placement=false,lostReply=false,historyMode='match'}={}){
 const dir=await mkdtemp(join(tmpdir(),'member-work-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=createMemberReceiptStore(dir),threadId=randomUUID(),turnId=randomUUID(),calls=[];
 let identity='account-a',userId='user-a',entitled=allowed,submitted=null,profile=null,prompt=null,resumed=false;
 const history=[];
 const roots=['/fixture/project'];
 const rpc=async(method,params)=>{
  calls.push(method);
  switch(method){
   case 'account/read':return {account:{type:'chatgpt'},userId};
   case 'account/rateLimits/read':if(params.threadId&&submitted&&!resumed)throw Error('thread not found: cold thread');return {accountId:identity,ordinaryUsageAllowed:entitled,rateLimits:{spendControlReached:false}};
   case 'project/list':return {data:[{id:'p',name:'Project',roots:[{path:roots[0]}]}]};
   case 'project/read':return {project:{id:'p',roots:[{path:roots[0]}]}};
   case 'thread/resume':resumed=true;assert.equal(params.threadId,threadId);
   case 'thread/start':profile=params.permissions;if(change)identity='account-b';return {thread:{id:threadId,projectId:'p'},cwd:roots[0],modelProvider:'openai',activePermissionProfile:{id:scopeMismatch?':workspace':profile},approvalPolicy:'never',sandbox:profile===':workspace'?{type:'workspaceWrite',networkAccess:false,writableRoots:roots}:{type:'readOnly',networkAccess:false},runtimeWorkspaceRoots:roots};
   case 'turn/start':{submitted=params.clientUserMessageId;prompt=params.input[0].text;const id=history.length?randomUUID():turnId;history.unshift({id,clientTurnId:submitted,status:'completed',items:[{type:'agentMessage',text:'audit result'},{type:'commandExecution',exitCode:0}]});if(lostReply)throw Error('lost submission response');return {turn:{id}};}
   case 'thread/read':return {thread:{id:threadId,projectId:'p',status:{type:'notLoaded'}}};
   case 'thread/turns/list':{
    const turn=history[0];
    if(params.limit===1)return {data:history.slice(0,1),nextCursor:null};
    if(historyMode==='none')return {data:[],nextCursor:null};
    if(historyMode==='duplicate')return {data:[turn,{...turn,id:randomUUID()}],nextCursor:null};
    if(historyMode==='unavailable')throw Error('native history unavailable');
    return params.cursor?{data:history,nextCursor:null}:{data:[{id:randomUUID(),clientTurnId:'unrelated'}],nextCursor:'next'};
   }
   default:throw Error('unexpected RPC '+method);
  }
 };
 let selected='worker-b',revoked=false,placements=0;
 const bound=new Map(),routes=[];
 const fingerprint=createHash('sha256').update(JSON.stringify(['user-a','account-a'])).digest('hex');
 const resolver=createWorkforceBindingResolver({now:()=>1000,claimAssignment:async(c,r)=>{
   placements++;const g={...c,projectId:r.projectId,requestId:r.requestId,briefDigest:r.briefDigest,workerId:selected,revision:'grant-1',ownerRef:'fixture-worker-owner',expiresAt:2000};bound.set(r.requestId,g);return g;
 },readAssignment:async(c,r)=>revoked?null:bound.get(r.requestId),resolveWorker:async(g)=>({workerId:g.workerId,ownerRef:g.ownerRef,assignmentScoped:true,worker:createNativeWorker({expectedOwner:fingerprint,resolveRoots:async()=>roots,withRpc:fn=>{routes.push(g.workerId);return fn(rpc)}})})});
 const work=placement?createMemberWork({...caller,store,isCurrent:()=>true,resolveBinding:resolver}):createDirectMemberWork({...caller,memberName:'fixture-member',store,withRpc:fn=>fn(rpc),isCurrent:()=>true,resolveRoots:async()=>roots});
 const args={projectId:'p',brief:'Audit the project',requestId:randomUUID()};
 const commission=()=>work.callTool(caller,{name:'member_commission',arguments:args});
 const result=()=>work.callTool(caller,{name:'member_result',arguments:{requestId:args.requestId}});
 return {work,store,calls,args,commission,result,profile:()=>profile,prompt:()=>prompt,changeIdentity:()=>{userId='user-b'},expireAllowance:()=>{entitled=false},restoreAllowance:()=>{entitled=true},changeRoots:()=>{roots[0]='/fixture/replacement'},resume:()=>work.callTool(caller,{name:'member_resume',arguments:{requestId:args.requestId}}),routes,placementCount:()=>placements,changeSelection:()=>{selected='worker-c'},revoke:()=>{revoked=true}};
}
test('direct commission retains native result; duplicate request does not resubmit',async t=>{
 const f=await fixture(t); const r=await f.commission();assert.equal(r.structuredContent.status,'accepted');
 assert.equal((await f.commission()).structuredContent.status,'accepted');assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
 f.expireAllowance();assert.equal((await f.result()).structuredContent.output,'audit result');
 f.changeIdentity();const denied=await f.result();assert.equal(denied.structuredContent.turnStatus,'account_mismatch');assert.equal(denied.structuredContent.output,'');
});
test('blocked worker retains pending assignment without creating a native thread',async t=>{const f=await fixture(t,{allowed:false});const p=await f.commission();assert.equal(p.structuredContent.status,'pending');assert.equal(p.structuredContent.reason,'ordinary_blocked');assert.equal(p.isError,false);assert.deepEqual(f.calls,['account/read','account/rateLimits/read','project/read']);assert.equal((await f.result()).structuredContent.status,'pending');assert.equal((await f.commission()).structuredContent.status,'pending');});
test('changed account and effective scope mismatch stop before turn',async t=>{for(const opts of [{change:true},{scopeMismatch:true}]){const f=await fixture(t,opts);assert.equal((await f.commission()).isError,true);assert.ok(!f.calls.includes('turn/start'));}});
test('foreign caller and conflicting id cannot commission',async t=>{const f=await fixture(t);assert.equal((await f.work.callTool({...caller,subject:'foreign'},{name:'member_commission',arguments:f.args})).isError,true);assert.equal(f.calls.length,0);await f.commission();assert.equal((await f.work.callTool(caller,{name:'member_commission',arguments:{...f.args,brief:'different'}})).structuredContent.status,'request_conflict');});

test('host placement is retained before effects; result never selects a new worker',async t=>{
 const f=await fixture(t,{placement:true});
 const r=await f.commission();assert.equal(r.structuredContent.status,'accepted');
 const stored=await f.store.read(f.args.requestId);assert.equal(stored.binding.id,'worker-b');
 f.changeSelection();assert.equal((await f.commission()).structuredContent.turnId,r.structuredContent.turnId);
 assert.equal((await f.result()).structuredContent.output,'audit result');
 assert.equal(f.placementCount(),1);assert.deepEqual(f.routes,['worker-b','worker-b']);
 f.revoke();assert.equal((await f.result()).isError,true);assert.equal(f.routes.length,2);
});
test('denied bound admission is not placed again even if the candidate changes',async t=>{
 const f=await fixture(t,{placement:true,allowed:false});
 assert.equal((await f.commission()).structuredContent.status,'pending');
 assert.equal((await f.store.read(f.args.requestId)).binding.id,'worker-b');
 f.changeSelection();assert.equal((await f.commission()).structuredContent.status,'pending');
 assert.equal(f.placementCount(),1);assert.ok(!f.calls.includes('thread/start'));
});
test('workforce commissioner requires explicit worker authority',()=>{
 assert.throws(()=>createMemberWork({...caller,store:{},isCurrent:()=>true}),/explicit worker authority/);
});

test('workforce coordinator accepts an explicitly assigned provider-neutral worker without inference metadata',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-binding-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=createMemberReceiptStore(dir),requestId=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
 let grant={...caller,projectId:'p',requestId,briefDigest:createHash('sha256').update('Audit').digest('hex'),workerId:'independent-worker',revision:'assignment-v1',ownerRef:'opaque-owner',expiresAt:2000};
 let claims=0,executions=0,results=0;
 const assigned={async execute({receipt,brief,persist,checkAuthority}){executions++;assert.equal(receipt.projectId,'p');assert.equal(brief,'Audit');await checkAuthority();await persist('creating');await persist('thread_created',{threadId});await checkAuthority();await persist('submitting');await persist('accepted',{turnId,workerEvidence:{executionId:'opaque-execution'}})},async result({receipt,checkAuthority}){results++;await checkAuthority();assert.equal(receipt.workerEvidence.executionId,'opaque-execution');return {turnStatus:'completed',output:'done'}}};
 const resolveBinding=createWorkforceBindingResolver({now:()=>1000,claimAssignment:async()=>{claims++;return grant},readAssignment:async()=>grant,resolveWorker:async()=>({workerId:'independent-worker',ownerRef:'opaque-owner',assignmentScoped:true,worker:assigned})});
 const work=createMemberWork({...caller,store,isCurrent:()=>true,resolveBinding,worker:{execute(){throw Error('default execution must not run')},result(){throw Error('default result must not run')}}});
 const args={requestId,projectId:'p',brief:'Audit'};
 const submit=()=>work.callTool(caller,{name:'member_commission',arguments:args});
 assert.equal((await submit()).structuredContent.status,'accepted');
 assert.equal((await submit()).structuredContent.turnId,turnId);
 assert.equal(claims,1);assert.equal(executions,1);
 const read=()=>work.callTool(caller,{name:'member_result',arguments:{requestId}});
 assert.equal((await read()).structuredContent.output,'done');assert.equal(results,1);
 const receipt=await store.read(requestId);assert.deepEqual(receipt.binding,{id:'independent-worker',revision:'assignment-v1',ownerRef:'opaque-owner'});assert.ok(!Object.hasOwn(receipt,'accountFingerprint'));
 grant={...grant,workerId:'replacement-worker'};assert.equal((await read()).isError,true);assert.equal(results,1);
});


test('pre-refactor native receipt remains readable with the original owner',async t=>{
 const f=await fixture(t);assert.equal((await f.commission()).structuredContent.status,'accepted');
 const r=await f.store.read(f.args.requestId);const {workerEvidence,...legacy}=r;
 await f.store.save({...legacy,binding:{id:'member-own',revision:'1',accountFingerprint:null},accountFingerprint:workerEvidence.ownerFingerprint});
 assert.equal((await f.result()).structuredContent.output,'audit result');
 f.changeIdentity();assert.equal((await f.result()).structuredContent.turnStatus,'account_mismatch');
});


test('pending assignment resumes on original owner with retained brief exactly once',async t=>{
 const f=await fixture(t,{allowed:false});assert.equal((await f.commission()).structuredContent.status,'pending');
 const pending=await f.store.read(f.args.requestId);assert.equal(pending.pendingBrief,f.args.brief);assert.ok(pending.workerEvidence.ownerFingerprint);
 assert.equal((await f.resume()).structuredContent.status,'pending');
 f.restoreAllowance();const attempts=await Promise.all([f.resume(),f.resume()]);
 assert.ok(attempts.some(x=>x.structuredContent.status==='accepted'));
 assert.equal((await f.resume()).structuredContent.status,'accepted');assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
 assert.equal((await f.result()).structuredContent.output,'audit result');assert.equal(Object.hasOwn(await f.store.read(f.args.requestId),'pendingBrief'),false);
});
test('pending resume checks original native owner and project',async t=>{
 for(const [change,status] of [['changeIdentity','account_mismatch'],['changeRoots','effective_scope_mismatch']]){
  const f=await fixture(t,{allowed:false});assert.equal((await f.commission()).structuredContent.status,'pending');f.restoreAllowance();f[change]();
  assert.equal((await f.resume()).structuredContent.status,status);assert.ok(!f.calls.includes('thread/start'));
 }
});
test('pending delegated assignment does not re-place on recovery or revocation',async t=>{
 const f=await fixture(t,{placement:true,allowed:false});assert.equal((await f.commission()).structuredContent.status,'pending');f.changeSelection();f.restoreAllowance();f.revoke();
 assert.equal((await f.resume()).isError,true);assert.equal(f.placementCount(),1);assert.ok(!f.calls.includes('thread/start'));
 assert.equal((await f.store.read(f.args.requestId)).binding.id,'worker-b');
});


test('workforce authority binds the exact accepted brief and rechecks the grant after resolving the worker',async()=>{
 const request={operation:'place',projectId:'p',requestId:randomUUID(),briefDigest:createHash('sha256').update('Approved brief').digest('hex'),binding:null};
 const grant={...caller,projectId:request.projectId,requestId:request.requestId,briefDigest:request.briefDigest,workerId:'independent-worker',ownerRef:'worker-owner',revision:'r1',expiresAt:2000};
 const worker={execute(){throw Error('not invoked by resolver')},result(){throw Error('not invoked by resolver')}};
 let claimed=grant,current=grant,resolutions=0;
 const resolver=createWorkforceBindingResolver({now:()=>1000,claimAssignment:async()=>claimed,readAssignment:async()=>current,
   resolveWorker:async g=>{resolutions++;return {workerId:g.workerId,ownerRef:g.ownerRef,assignmentScoped:true,worker}}});
 assert.equal((await resolver(caller,request)).id,grant.workerId);
 assert.equal(await resolver(caller,{...request,briefDigest:createHash('sha256').update('Different brief').digest('hex')}),null);
 assert.equal(resolutions,1);
 assert.equal(await resolver(caller,{...request,briefDigest:undefined}),null);
 current={...grant,revision:'r2'};
 assert.equal(await resolver(caller,request),null);
 current=null;
 assert.equal(await resolver(caller,request),null);
 current=grant;
 claimed={...grant,briefDigest:undefined};
 assert.equal(await resolver(caller,request),null);
 const accepted={...request,operation:'commission',binding:{id:grant.workerId,revision:grant.revision,ownerRef:grant.ownerRef}};
 assert.equal((await resolver(caller,accepted)).id,grant.workerId);
 current={...grant,briefDigest:createHash('sha256').update('Modified brief').digest('hex')};
 assert.equal(await resolver(caller,accepted),null);
});

test('implementation mode is explicit, native workspace scoped, attributable and never inferred from a completed turn',async t=>{
 const f=await fixture(t);f.args.executionMode='implement';
 const accepted=(await f.commission()).structuredContent;
 assert.equal(accepted.status,'accepted');assert.equal(accepted.executionMode,'implement');assert.equal(accepted.executor.member,'fixture-member');
 assert.match(accepted.executor.accountRef,/^codex-[0-9a-f]{12}$/);assert.equal(accepted.executor.accountEvidence,'retained_native_dispatch');
 assert.equal(f.profile(),':workspace');assert.match(f.prompt(),/implement, test, repair/);
 const observed=(await f.result()).structuredContent;
 assert.equal(observed.turnStatus,'completed');assert.equal(observed.deliveryStatus,'needs_review');assert.equal(observed.output,'audit result');
 assert.deepEqual(observed.executor,accepted.executor);
 assert.equal((await f.work.callTool(caller,{name:'member_commission',arguments:{...f.args,executionMode:'review'}})).structuredContent.status,'request_conflict');
});
test('lost turn/start response recovers exact client turn from paginated cold history, without replay',async t=>{
 const f=await fixture(t,{lostReply:true});assert.equal((await f.commission()).structuredContent.status,'reconciliation_required');
 const observed=(await f.result()).structuredContent;assert.equal(observed.status,'accepted');assert.equal(observed.readback,'native_history_verified');assert.equal(observed.turnStatus,'completed');
 assert.equal((await f.store.read(f.args.requestId)).turnId,observed.turnId);
 assert.equal((await f.commission()).structuredContent.turnId,observed.turnId);
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});
test('missing, duplicate or unavailable history is unresolved and never triggers another native start',async t=>{
 for(const historyMode of ['none','duplicate','unavailable']){
  const f=await fixture(t,{lostReply:true,historyMode});assert.equal((await f.commission()).structuredContent.status,'reconciliation_required');
  const observed=(await f.result()).structuredContent;
  assert.equal(observed.status,'reconciliation_required');assert.equal(observed.turnId,null);
  assert.equal((await f.store.read(f.args.requestId)).turnId,null);
  await f.commission();assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
 }
});


test('continue same native thread with inherited account and mode, pending capacity and immutable predecessor',async t=>{
 const f=await fixture(t);f.args.executionMode='implement';
 const original=(await f.commission()).structuredContent;
 const args={projectId:f.args.projectId,requestId:randomUUID(),continueFrom:f.args.requestId,brief:'Finish the actual implementation'};
 const invoke=(a)=>f.work.callTool(caller,{name:'member_commission',arguments:a});
 assert.equal((await invoke({...args,executionMode:'review'})).structuredContent.status,'continuation_binding_mismatch');
 f.expireAllowance();
 const pending=(await invoke(args)).structuredContent;assert.equal(pending.status,'pending');assert.equal(pending.reason,'ordinary_blocked');assert.equal(pending.continueFrom,f.args.requestId);
 assert.equal((await invoke({...args,requestId:randomUUID()})).structuredContent.status,'continuation_exists');
 f.restoreAllowance();
 const accepted=(await f.work.callTool(caller,{name:'member_resume',arguments:{requestId:args.requestId}})).structuredContent;
 assert.equal(accepted.status,'accepted');assert.equal(accepted.threadId,original.threadId);assert.notEqual(accepted.turnId,original.turnId);assert.equal(accepted.executionMode,'implement');assert.deepEqual(accepted.executor,original.executor);
 assert.equal((await invoke(args)).structuredContent.turnId,accepted.turnId);
 assert.equal(f.calls.filter(c=>c==='thread/start').length,1);assert.equal(f.calls.filter(c=>c==='thread/resume').length,1);assert.equal(f.calls.filter(c=>c==='turn/start').length,2);
 assert.match(f.prompt(),/Continue the same assignment/);
 const observed=(await f.work.callTool(caller,{name:'member_result',arguments:{requestId:args.requestId}})).structuredContent;
 assert.equal(observed.deliveryStatus,'needs_review');assert.equal(observed.executionEvidence.successfulCommands,1);
 const prior=(await f.result()).structuredContent;assert.equal(prior.turnId,original.turnId);assert.equal(prior.nextRequestId,args.requestId);
});
test('continuation does not use a changed owner',async t=>{
 const f=await fixture(t);const prior=(await f.commission()).structuredContent;
 f.changeIdentity();const next=await f.work.callTool(caller,{name:'member_commission',arguments:{projectId:f.args.projectId,requestId:randomUUID(),brief:'Continue',continueFrom:prior.requestId}});
 assert.equal(next.structuredContent.status,'pending');assert.equal(next.structuredContent.reason,'account_mismatch');assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});
