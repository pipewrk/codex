import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {createNativeWorker,matchesCommission} from './native-worker.mjs';
import {createWorkforceBindingResolver} from './workforce-binding.mjs';
import {createMemberWork,createDirectMemberWork,createMemberReceiptStore} from './member-work.mjs';
const caller={issuer:'issuer',subject:'subject'};
async function startLockHolder(directory,requestId){
 const moduleUrl=new URL('./member-work.mjs',import.meta.url).href;
 const readyPath=join(directory,requestId+'.holder-ready');
 const source=`import {writeFile} from 'node:fs/promises';import {createMemberReceiptStore} from ${JSON.stringify(moduleUrl)};const release=await createMemberReceiptStore(${JSON.stringify(directory)}).acquireResume(${JSON.stringify(requestId)});if(!release)process.exit(75);await writeFile(${JSON.stringify(readyPath)},'held');setInterval(()=>{},1000);`;
 const child=spawn(process.execPath,['--input-type=module','-e',source],{stdio:'ignore'});
 for(let attempt=0;attempt<100;attempt++){
  try{if(await readFile(readyPath,'utf8')==='held')return child}catch(e){if(e.code!=='ENOENT')throw e}
  if(child.exitCode!==null||child.signalCode!==null)throw Error(`lock holder exited ${child.exitCode??child.signalCode}`);
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 child.kill('SIGKILL');throw Error('lock holder did not acquire the kernel lock');
}
async function fixture(t,{existingName,denyName=false,modelMismatch=false,allowed=true,change=false,scopeMismatch=false,placement=false,lostReply=false,historyMode='match',nativePermissionProfile=':workspace',staleResumeProfile=false,denySettings=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'member-work-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=createMemberReceiptStore(dir),threadId=randomUUID(),turnId=randomUUID(),calls=[];
 let identity='account-a',userId='user-a',entitled=allowed,submitted=null,profile=null,prompt=null,resumed=false,writerBusy=false;
 const history=[],names=[];
 const roots=['/fixture/project'];
 const rpc=async(method,params)=>{
  calls.push(method);
  switch(method){
   case 'model/list':return params.cursor?{data:[{model:'gpt-6-luna',displayName:'Luna',supportedReasoningEfforts:[{reasoningEffort:'high'}]}]}:{nextCursor:'page2',data:[{hidden:true,model:'private'}]};
   case 'account/read':return {account:{type:'chatgpt'},userId};
   case 'account/rateLimits/read':if(params.threadId&&submitted&&!resumed)throw Error('thread not found: cold thread');return {accountId:identity,ordinaryUsageAllowed:entitled,rateLimits:{spendControlReached:false}};
   case 'project/list':return {data:[{id:'p',name:'Project',roots:[{path:roots[0]}]}]};
   case 'project/read':return {project:{id:'p',name:'Project',roots:[{path:roots[0]}]}};
   case 'thread/goal/get':return {goal:null};
   case 'thread/settings/update':if(denySettings)throw Error('managed policy denied');profile=params.permissions;staleResumeProfile=false;return {};
   case 'thread/resume':
    assert.equal(params.threadId,threadId);
    if(writerBusy)throw Object.assign(Error('native request rejected'),{code:'native_thread_writer_busy'});
    resumed=true;
   case 'thread/start':assert.equal(params.approvalsReviewer,'auto_review');assert.equal(params.approvalPolicy,params.permissions===':workspace'?'on-request':'never');profile=resumed&&staleResumeProfile?':workspace':params.permissions;if(change)identity='account-b';return {model:modelMismatch?'different':params.model,reasoningEffort:params.config?.model_reasoning_effort,thread:{id:threadId,projectId:'p'},cwd:roots[0],modelProvider:'openai',activePermissionProfile:{id:scopeMismatch?':read-only':profile},approvalPolicy:params.approvalPolicy,approvalsReviewer:params.approvalsReviewer,sandbox:profile===':danger-full-access'?{type:'dangerFullAccess'}:profile===':workspace'?{type:'workspaceWrite',networkAccess:false,writableRoots:roots}:{type:'readOnly',networkAccess:false},runtimeWorkspaceRoots:roots};
   case 'turn/start':{if(params.model){assert.equal(params.model,'gpt-6-luna');assert.equal(params.effort,'high')}submitted=params.clientUserMessageId;prompt=params.input[0].text;const id=history.length?randomUUID():turnId;history.unshift({id,clientTurnId:null,status:'completed',items:[{type:'userMessage',clientId:submitted},{type:'agentMessage',text:'audit result'},{type:'commandExecution',exitCode:0}]});if(lostReply)throw Error('lost submission response');return {turn:{id}};}
   case 'thread/name/set':names.push(params);if(denyName)throw Error('unsupported');return {};
   case 'thread/read':return {thread:{id:threadId,projectId:'p',name:existingName,status:{type:'notLoaded'}}};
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
 const createWork=store=>placement?createMemberWork({...caller,store,isCurrent:()=>true,resolveBinding:resolver}):createDirectMemberWork({...caller,memberName:'fixture-member',store,nativePermissionProfile,withRpc:fn=>fn(rpc),isCurrent:()=>true,resolveRoots:async()=>roots});
 const work=createWork(store);
 const args={projectId:'p',brief:'Audit the project',requestId:randomUUID()};
 const commission=()=>work.callTool(caller,{name:'member_commission',arguments:args});
 const result=()=>work.callTool(caller,{name:'member_result',arguments:{requestId:args.requestId}});
 return {work,store,dir,threadId,turnId,calls,names,args,commission,result,profile:()=>profile,prompt:()=>prompt,changeIdentity:()=>{userId='user-b'},expireAllowance:()=>{entitled=false},restoreAllowance:()=>{entitled=true},changeRoots:()=>{roots[0]='/fixture/replacement'},resume:()=>work.callTool(caller,{name:'member_resume',arguments:{requestId:args.requestId}}),restart:()=>{const restartedStore=createMemberReceiptStore(dir);return {store:restartedStore,work:createWork(restartedStore)}},routes,placementCount:()=>placements,changeSelection:()=>{selected='worker-c'},revoke:()=>{revoked=true},setWriterBusy:value=>{writerBusy=value}};
}
test('locked native writer leaves continuation on its original thread until the lease releases',async t=>{
 const f=await fixture(t);
 const parent=(await f.commission()).structuredContent;
 const child={...f.args,requestId:randomUUID(),continueFrom:f.args.requestId,brief:'Review the original work'};
 const commission=()=>f.work.callTool(caller,{name:'member_commission',arguments:child});
 f.setWriterBusy(true);
 const pending=(await commission()).structuredContent;
 assert.equal(pending.status,'pending');
 assert.equal(pending.reason,'native_thread_writer_busy');
 assert.equal(f.calls.filter(method=>method==='turn/start').length,1);
 const retained=await f.store.read(child.requestId);
 assert.equal(retained.threadId,null);
 assert.equal(retained.continuation.threadId,parent.threadId);
 f.setWriterBusy(false);
 const resumed=(await f.work.callTool(caller,{name:'member_resume',arguments:{requestId:child.requestId}})).structuredContent;
 assert.equal(resumed.status,'accepted');
 assert.equal(resumed.threadId,parent.threadId);
 assert.notEqual(resumed.turnId,parent.turnId);
 assert.equal((await commission()).structuredContent.turnId,resumed.turnId);
 assert.equal(f.calls.filter(method=>method==='thread/start').length,1);
 assert.equal(f.calls.filter(method=>method==='turn/start').length,2);
});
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
test('quiescent legacy lock inode resumes the retained assignment once',async t=>{
 const f=await fixture(t,{allowed:false});
 assert.equal((await f.commission()).structuredContent.status,'pending');
 const receipt=await f.store.read(f.args.requestId);
 const legacyLock=join(f.dir,f.args.requestId+'.json.resume');await writeFile(legacyLock,'');
 const inode=(await stat(legacyLock)).ino;
 f.restoreAllowance();
 const restarted=f.restart();
 const resumed=await restarted.work.callTool(caller,{name:'member_resume',arguments:{requestId:f.args.requestId}});
 assert.equal(resumed.structuredContent.status,'accepted');
 assert.equal(resumed.structuredContent.requestId,f.args.requestId);
 assert.equal(resumed.structuredContent.threadId,f.threadId);
 assert.equal((await f.store.read(f.args.requestId)).binding.id,receipt.binding.id);
 assert.equal((await f.store.read(f.args.requestId)).workerEvidence.ownerFingerprint,receipt.workerEvidence.ownerFingerprint);
 assert.equal((await restarted.work.callTool(caller,{name:'member_resume',arguments:{requestId:f.args.requestId}})).structuredContent.turnId,f.turnId);
 assert.equal((await stat(legacyLock)).ino,inode);
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});
test('kernel locks exclude contenders, isolate requests and release after holder process death',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'member-work-flock-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=createMemberReceiptStore(dir),requestId=randomUUID();
 const simultaneous=await Promise.all([store.acquireResume(requestId),store.acquireResume(requestId)]);
 assert.equal(simultaneous.filter(Boolean).length,1);
 const release=simultaneous.find(Boolean);
 const lockPath=join(dir,requestId+'.json.resume');
 const crossProcess=spawn('/usr/bin/flock',['--nonblock','--conflict-exit-code','75',lockPath,'/bin/true'],{stdio:'ignore'});
 const [conflictCode]=await new Promise(resolve=>crossProcess.once('close',(...args)=>resolve(args)));
 assert.equal(conflictCode,75);
 await release();
 const distinct=await Promise.all([store.acquireResume(randomUUID()),store.acquireResume(randomUUID())]);
 assert.ok(distinct.every(Boolean));await Promise.all(distinct.map(unlock=>unlock()));
 const holder=await startLockHolder(dir,requestId);
 const blocked=await store.acquireResume(requestId);assert.equal(blocked,null);
 const stopped=new Promise(resolve=>holder.once('close',resolve));holder.kill('SIGKILL');await stopped;
 let reclaimed=null;
 for(let attempt=0;attempt<50&&!reclaimed;attempt++){
  reclaimed=await store.acquireResume(requestId);
  if(!reclaimed)await new Promise(resolve=>setTimeout(resolve,20));
 }
 assert.equal(typeof reclaimed,'function');await reclaimed();
 assert.ok(!(await readdir(dir)).includes('3'));
});
test('flock startup failure closes the lock handle',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'member-work-flock-startup-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const requestId=randomUUID(),broken=createMemberReceiptStore(dir,{flockPath:join(dir,'missing-flock')});
 await assert.rejects(broken.acquireResume(requestId),{code:'ENOENT'});
 const release=await createMemberReceiptStore(dir).acquireResume(requestId);
 assert.equal(typeof release,'function');await release();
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
 assert.equal(f.profile(),':workspace');assert.match(f.prompt(),/Own the complete assigned outcome/);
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
test('restart reconciles around a conflicting interrupted receipt candidate without replay',async t=>{
 const f=await fixture(t,{lostReply:true});
 assert.equal((await f.commission()).structuredContent.status,'reconciliation_required');
 const retained=await f.store.read(f.args.requestId);
 await writeFile(join(f.dir,f.args.requestId+'.json.next'),JSON.stringify({...retained,subject:'another-member',status:'accepted',threadId:randomUUID(),turnId:randomUUID()}));
 const restarted=f.restart();
 const recovered=await restarted.store.read(f.args.requestId);
 assert.equal(recovered.status,'reconciliation_required');
 assert.equal(recovered.requestId,f.args.requestId);
 assert.equal(recovered.threadId,f.threadId);
 assert.equal(recovered.turnId,null);
 const observed=await restarted.work.callTool(caller,{name:'member_result',arguments:{requestId:f.args.requestId}});
 assert.equal(observed.structuredContent.status,'accepted');
 assert.equal(observed.structuredContent.threadId,f.threadId);
 assert.equal(observed.structuredContent.turnId,f.turnId);
 assert.equal((await restarted.store.read(f.args.requestId)).subject,caller.subject);
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});
test('conflicting temporary threads cannot downgrade a committed turn receipt',async t=>{
 const f=await fixture(t);
 const accepted=(await f.commission()).structuredContent;
 const durable=await f.store.read(f.args.requestId);
 await writeFile(join(f.dir,f.args.requestId+'.json.next'),JSON.stringify({...durable,status:'thread_created',threadId:randomUUID(),turnId:randomUUID()}));
 await writeFile(join(f.dir,f.args.requestId+'.json.next-'+process.pid+'-'+randomUUID()),JSON.stringify({...durable,status:'thread_created',threadId:randomUUID(),turnId:randomUUID()}));
 const restarted=f.restart(),retained=await restarted.store.read(f.args.requestId);
 assert.equal(retained.status,'accepted');
 assert.equal(retained.threadId,accepted.threadId);
 assert.equal(retained.turnId,accepted.turnId);
 assert.equal((await restarted.work.callTool(caller,{name:'member_result',arguments:{requestId:f.args.requestId}})).structuredContent.turnId,accepted.turnId);
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});
test('restart uses an interrupted thread receipt only to reconcile native history',async t=>{
 const f=await fixture(t,{lostReply:true});
 assert.equal((await f.commission()).structuredContent.status,'reconciliation_required');
 const prior=await f.store.read(f.args.requestId);
 await f.store.save({...prior,status:'creating',threadId:null,turnId:null});
 await writeFile(join(f.dir,f.args.requestId+'.json.next-'+process.pid+'-'+randomUUID()),JSON.stringify({...prior,status:'accepted',turnId:randomUUID()}));
 const restarted=f.restart();
 const retained=await restarted.store.read(f.args.requestId);
 assert.equal(retained.status,'reconciliation_required');
 assert.equal(retained.threadId,f.threadId);
 assert.equal(retained.turnId,null);
 const observed=await restarted.work.callTool(caller,{name:'member_result',arguments:{requestId:f.args.requestId}});
 assert.equal(observed.structuredContent.status,'accepted');
 assert.equal(observed.structuredContent.turnId,f.turnId);
 assert.equal(observed.structuredContent.threadId,f.threadId);
 assert.equal((await restarted.store.read(f.args.requestId)).subject,caller.subject);
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});
test('restart leaves contradictory matching temporary thread receipts explicitly unresolved',async t=>{
 const f=await fixture(t,{lostReply:true});
 assert.equal((await f.commission()).structuredContent.status,'reconciliation_required');
 const prior=await f.store.read(f.args.requestId);
 await f.store.save({...prior,status:'creating',threadId:null,turnId:null});
 const first={...prior,status:'thread_created',threadId:randomUUID(),turnId:randomUUID()};
 const second={...prior,status:'thread_created',threadId:randomUUID(),turnId:randomUUID()};
 await writeFile(join(f.dir,f.args.requestId+'.json.next'),JSON.stringify(first));
 await writeFile(join(f.dir,f.args.requestId+'.json.next-'+process.pid+'-'+randomUUID()),JSON.stringify(second));
 const restarted=f.restart(),retained=await restarted.store.read(f.args.requestId);
 assert.equal(retained.status,'reconciliation_required');
 assert.equal(retained.threadId,null);
 assert.equal(retained.turnId,null);
 assert.equal((await restarted.work.callTool(caller,{name:'member_result',arguments:{requestId:f.args.requestId}})).structuredContent.status,'reconciliation_required');
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});


test('continue same native thread with inherited account and mode, pending capacity and immutable predecessor',async t=>{
 const f=await fixture(t);f.args.executionMode='implement';
 Object.assign(f.args,{model:'gpt-6-luna',effort:'high'});
 const original=(await f.commission()).structuredContent;
 const args={projectId:f.args.projectId,requestId:randomUUID(),continueFrom:f.args.requestId,brief:'Finish the actual implementation'};
 const invoke=(a)=>f.work.callTool(caller,{name:'member_commission',arguments:a});

 f.expireAllowance();
 const pending=(await invoke(args)).structuredContent;assert.equal(pending.status,'pending');assert.equal(pending.reason,'ordinary_blocked');assert.equal(pending.continueFrom,f.args.requestId);
 assert.equal((await invoke({...args,requestId:randomUUID()})).structuredContent.status,'continuation_exists');
 f.restoreAllowance();
 const accepted=(await f.work.callTool(caller,{name:'member_resume',arguments:{requestId:args.requestId}})).structuredContent;
 assert.equal(accepted.status,'accepted');assert.equal(accepted.threadId,original.threadId);assert.notEqual(accepted.turnId,original.turnId);assert.equal(accepted.executionMode,'implement');assert.deepEqual(accepted.executor,original.executor);
 assert.equal((await invoke(args)).structuredContent.turnId,accepted.turnId);
 assert.equal(f.calls.filter(c=>c==='thread/start').length,1);assert.equal(f.calls.filter(c=>c==='thread/resume').length,1);assert.equal(f.calls.filter(c=>c==='turn/start').length,2);
 assert.deepEqual(accepted.effectiveModel,{model:'gpt-6-luna',effort:'high'});
 assert.deepEqual(accepted.requestedModel,original.requestedModel);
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


test('review and implementation use the same enrolled host profile; intent is instructional',async t=>{
 const f=await fixture(t,{nativePermissionProfile:':danger-full-access'});
 f.args.executionMode='implement';
 const accepted=(await f.commission()).structuredContent;
 assert.equal(accepted.status,'accepted');
 assert.equal(accepted.nativePermissionProfile,':danger-full-access');
 assert.equal((await f.store.read(f.args.requestId)).nativePermissionProfile,':danger-full-access');
 assert.equal(f.profile(),':danger-full-access');
 assert.match(f.prompt(),/canonical checkout/);assert.match(f.prompt(),/do not end the turn at an intermediate milestone/);
 const review={...f.args,requestId:randomUUID(),executionMode:'review'};
 assert.equal((await f.work.callTool(caller,{name:'member_commission',arguments:review})).structuredContent.nativePermissionProfile,':danger-full-access');
 assert.equal(f.profile(),':danger-full-access');
 // The fixture reuses a completed native thread; instructional review text is tested separately.
});
test('pending receipt keeps its original scoped permission across a policy update',async t=>{
 const f=await fixture(t,{allowed:false});
 f.args.executionMode='implement';
 assert.equal((await f.commission()).structuredContent.nativePermissionProfile,':workspace');
 // A later service configuration cannot elevate an already-pending receipt.
 const worker=createNativeWorker({nativePermissionProfile:':danger-full-access',withRpc:fn=>fn(async(method,params)=>{
  if(method==='account/read')return {account:{type:'chatgpt'},userId:'user-a'};
  if(method==='account/rateLimits/read')return {accountId:'account-a',ordinaryUsageAllowed:true,rateLimits:{spendControlReached:false}};
  if(method==='project/read')return {project:{id:'p',roots:[{path:'/fixture/project'}]}};
  if(method==='thread/start'){assert.equal(params.permissions,':workspace');return {thread:{id:f.threadId,projectId:'p'},cwd:'/fixture/project',modelProvider:'openai',activePermissionProfile:{id:params.permissions},approvalPolicy:params.approvalPolicy,approvalsReviewer:params.approvalsReviewer,sandbox:{type:'workspaceWrite',networkAccess:false,writableRoots:['/fixture/project']},runtimeWorkspaceRoots:['/fixture/project']}}
  if(method==='turn/start')return {turn:{id:f.turnId}};
  throw Error(method);
 }),resolveRoots:async()=>['/fixture/project']});
 const upgraded=createDirectMemberWork({...caller,store:f.store,isCurrent:()=>true,nativePermissionProfile:':danger-full-access',worker});
 const resumed=(await upgraded.callTool(caller,{name:'member_resume',arguments:{requestId:f.args.requestId}})).structuredContent;
 assert.equal(resumed.status,'accepted');assert.equal(resumed.nativePermissionProfile,':workspace');
});


test('review can continue into remediation on the same native thread, without changing authority',async t=>{
 const f=await fixture(t,{nativePermissionProfile:':danger-full-access'});
 const original=(await f.commission()).structuredContent;
 const next=(await f.work.callTool(caller,{name:'member_commission',arguments:{...f.args,requestId:randomUUID(),continueFrom:f.args.requestId,executionMode:'implement',brief:'Remediate the findings'}})).structuredContent;
 assert.equal(next.status,'accepted');assert.equal(next.threadId,original.threadId);
 assert.equal(next.nativePermissionProfile,original.nativePermissionProfile);
 assert.equal(next.executionMode,'implement');assert.deepEqual(next.executor,original.executor);
});


test('commission catalogue gives coordinators whole-outcome guidance without role gates',async t=>{
 const f=await fixture(t);
 const tools=(await f.work.listTools(caller)).tools;
 const commission=tools.find(t=>t.name==='member_commission');
 assert.match(commission.description,/Commission a complete outcome/);
 assert.match(commission.description,/do not impose a role sandbox/);
 assert.match(commission.description,/Do not invent turn limits, token budgets/);
 assert.doesNotMatch(commission.description,/engineering outcome/);
 assert.match(commission.inputSchema.properties.brief.description,/end-to-end completion/);
 assert.match(commission.inputSchema.properties.executionMode.description,/not native permissions/);
 assert.match(tools.find(t=>t.name==='member_result').description,/not that the assignment is accepted/);
 assert.equal((await f.work.listTools({...caller,subject:'other'})).tools.length,0);
});


test('loaded continuation applies authorised native settings and verifies readback instead of falling back to stale sandbox',async t=>{
 const f=await fixture(t,{nativePermissionProfile:':danger-full-access',staleResumeProfile:true});
 const first=(await f.commission()).structuredContent;
 const next=(await f.work.callTool(caller,{name:'member_commission',arguments:{...f.args,requestId:randomUUID(),continueFrom:f.args.requestId,brief:'Complete delivery'}})).structuredContent;
 assert.equal(next.status,'accepted');assert.equal(next.threadId,first.threadId);
 assert.equal(f.profile(),':danger-full-access');
 assert.equal(f.calls.filter(c=>c==='thread/settings/update').length,1);
 assert.equal(f.calls.filter(c=>c==='turn/start').length,2);
});
test('native settings denial preserves original thread and does not start an incorrectly scoped turn',async t=>{
 const f=await fixture(t,{nativePermissionProfile:':danger-full-access',staleResumeProfile:true,denySettings:true});
 await f.commission();
 const next=(await f.work.callTool(caller,{name:'member_commission',arguments:{...f.args,requestId:randomUUID(),continueFrom:f.args.requestId,brief:'Complete delivery'}})).structuredContent;
 assert.equal(next.status,'effective_scope_mismatch');
 assert.equal(f.calls.filter(c=>c==='turn/start').length,1);
});


test('native usage telemetry observes exact owner/thread/turn cumulative usage without imposing limits',async t=>{
 const {readNativeTurnUsage}=await import('./native-usage.mjs');
 const {mkdir,writeFile}=await import('node:fs/promises');
 const dir=await mkdtemp(join(tmpdir(),'native-usage-fixture-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const home=dir,root=join(dir,'sessions');await mkdir(root);
 const threadId=randomUUID(),turnId=randomUUID(),otherTurn=randomUUID();
 const path=join(root,'rollout-fixture-'+threadId+'.jsonl');
 const ownerFingerprint=createHash('sha256').update(JSON.stringify(['fixture-user','fixture-account'])).digest('hex');
 const meta={type:'session_meta',payload:{id:threadId,creator_user_id:'fixture-user',creator_account_id:'fixture-account'}};
 const counters=n=>({input_tokens:n-3,cached_input_tokens:n-10,cache_write_input_tokens:0,output_tokens:3,reasoning_output_tokens:1,total_tokens:n});
 const record=(thread,turn,n)=>({timestamp:'2026-12-20T00:00:00Z',type:'token_usage_record',payload:{thread_id:thread,turn_id:turn,response_id:randomUUID(),turn_token_usage:counters(n),thread_token_usage:counters(n+100)}});
 const rows=[meta,record(threadId,turnId,1000),{type:'response_item',payload:{type:'message',text:'x'.repeat(160000)}},record(threadId,turnId,197112665),record(threadId,otherTurn,3000),record(randomUUID(),turnId,4000)];
 await writeFile(path,rows.map(x=>JSON.stringify(x)).join('\n')+'\n'+JSON.stringify(record(threadId,turnId,9999)).slice(0,-3));
 const params={path,threadId,turnId,ownerFingerprint,home};
 const out=await readNativeTurnUsage(params);
 assert.equal(out.turn.total_tokens,197112665);assert.equal(out.thread.total_tokens,197112765);
 assert.equal(out.source,'native_token_usage_record');
 assert.equal(await readNativeTurnUsage({...params,ownerFingerprint:'wrong'}),null);
 assert.equal(await readNativeTurnUsage({...params,turnId:randomUUID()}),null);
 assert.equal(await readNativeTurnUsage({...params,home:join(dir,'other')}),null);
 const aborted=new AbortController();aborted.abort();assert.equal(await readNativeTurnUsage({...params,signal:aborted.signal}),null);
});

test('ordinary continuation follows an existing owner-local successor on the same thread',async t=>{
 const f=await fixture(t);const parent=(await f.commission()).structuredContent;
 const invoke=brief=>f.work.callTool(caller,{name:'member_commission',arguments:{projectId:f.args.projectId,requestId:randomUUID(),continueFrom:parent.requestId,brief}});
 const first=(await invoke('First follow-up')).structuredContent;assert.equal(first.status,'accepted');
 const second=(await invoke('Finish the existing work')).structuredContent;
 assert.equal(second.status,'accepted',JSON.stringify(second));assert.equal(second.threadId,parent.threadId);assert.notEqual(second.turnId,first.turnId);
 assert.equal(f.calls.filter(c=>c==='thread/start').length,1);assert.equal(f.calls.filter(c=>c==='turn/start').length,3);
 assert.equal((await f.store.read(first.requestId)).nextRequestId,second.requestId);
});

test('owner capabilities, explicit settings, replay conflicts and pending resume',async t=>{
 const f=await fixture(t,{allowed:false});
 const caps=(await f.work.callTool(caller,{name:'member_capabilities',arguments:{}})).structuredContent;
 assert.deepEqual(caps.models.map(m=>m.name),['Luna']);
 assert.ok(caps.hostTools.includes('node'));
 const selection={model:'gpt-6-luna',effort:'high'};
 Object.assign(f.args,selection);
 assert.equal((await f.commission()).structuredContent.status,'pending');
 f.restoreAllowance();
 const accepted=(await f.resume()).structuredContent;
 assert.equal(accepted.status,'accepted');
 assert.deepEqual(accepted.requestedModel,selection);
 assert.deepEqual(accepted.effectiveModel,selection);
 assert.match(f.prompt(),/Avoid recursive AGENTS/);
 f.args.effort='low';
 assert.equal((await f.commission()).structuredContent.status,'request_conflict');
 assert.equal(f.calls.filter(x=>x==='turn/start').length,1);
});

test('invalid, unavailable and silently substituted models cannot start inference',async t=>{
 const f=await fixture(t,{modelMismatch:true});
 f.args.model='gpt-6-luna';
 assert.equal((await f.commission()).structuredContent.status,'invalid_request');
 f.args.effort='unknown';
 assert.equal((await f.commission()).structuredContent.status,'unsupported_model_selection');
 assert.ok(!f.calls.includes('thread/start'));
 f.args.requestId=randomUUID();
 f.args.effort='high';
 const out=(await f.commission()).structuredContent;
 assert.equal(out.status,'effective_model_mismatch');
 assert.equal(out.effectiveModel.model,'different');
 assert.ok(!f.calls.includes('turn/start'));
});

test('corrected continuation replaces rejected selection without replay or fork',async t=>{
 const f=await fixture(t);
 const parent=(await f.commission()).structuredContent;
 const rejected={...f.args,requestId:randomUUID(),continueFrom:f.args.requestId,model:'gpt-6-luna',effort:'unknown'};
 const submit=async args=>(await f.work.callTool(caller,{name:'member_commission',arguments:args})).structuredContent;
 assert.equal((await submit(rejected)).status,'unsupported_model_selection');
 assert.equal((await submit({...rejected,effort:'high'})).status,'request_conflict');
 const corrected={...rejected,requestId:randomUUID(),effort:'high'};
 const child=await submit(corrected);
 assert.equal(child.status,'accepted');
 assert.equal(child.threadId,parent.threadId);
 assert.equal((await submit(rejected)).status,'unsupported_model_selection');
 assert.equal((await f.result()).structuredContent.nextRequestId,corrected.requestId);
 assert.equal(f.calls.filter(x=>x==='thread/start').length,1);
 assert.equal(f.calls.filter(x=>x==='turn/start').length,2);
});

test('effective model mismatch leaves continuation open for corrected native defaults',async t=>{
 const f=await fixture(t,{modelMismatch:true});
 const parent=(await f.commission()).structuredContent;
 const next={...f.args,continueFrom:f.args.requestId};
 const submit=async args=>(await f.work.callTool(caller,{name:'member_commission',arguments:{...next,...args,requestId:randomUUID()}})).structuredContent;
 assert.equal((await submit({model:'gpt-6-luna',effort:'high'})).status,'effective_model_mismatch');
 const child=await submit({});
 assert.equal(child.status,'accepted');
 assert.equal(child.threadId,parent.threadId);
 assert.equal(f.calls.filter(x=>x==='turn/start').length,2);
});

test('commission identity is the original user message only, never a steer or a turn label',()=>{
 const id=randomUUID();
 const start={type:'userMessage',clientId:id};
 const steer={type:'userMessage',clientId:randomUUID()};
 assert.equal(matchesCommission({clientTurnId:null,items:[{type:'hookPrompt'},start,steer]},id),true);
 for(const items of [undefined,[],[steer],[steer,start],[start,start],[{type:'userMessage'},start]]){
  assert.equal(matchesCommission({clientTurnId:id,items},id),false);
 }
});

test('new direct work gets one native title from effective settings and safe assignment metadata',async t=>{
 const f=await fixture(t);
 Object.assign(f.args,{assignmentTitle:'Repair inbox registration',model:'gpt-6-luna',effort:'high'});
 assert.equal((await f.commission()).structuredContent.status,'accepted');
 assert.deepEqual(f.names,[{threadId:f.threadId,name:'Work · Project · gpt-6-luna high · Repair inbox registration'}]);
 assert.equal((await f.commission()).structuredContent.status,'accepted');
 f.args.assignmentTitle='Different';
 assert.equal((await f.commission()).structuredContent.status,'request_conflict');
 const child={...f.args,requestId:randomUUID(),continueFrom:f.args.requestId};
 const follow=()=>f.work.callTool(caller,{name:'member_commission',arguments:child});
 assert.equal((await follow()).structuredContent.status,'invalid_request');
 delete child.assignmentTitle;
 assert.equal((await follow()).structuredContent.status,'accepted');
 assert.equal(f.names.length,1);
});
test('preserve user names and accepted turns when naming is unavailable',async t=>{
 for(const existingName of ['Personal title',null]){
  const f=await fixture(t,{existingName,denyName:true});
  Object.assign(f.args,{model:'gpt-6-luna',effort:'high'});
  assert.equal((await f.commission()).structuredContent.status,'accepted');
  assert.equal(f.names.length,existingName?0:1);
  if(!existingName)assert.equal(f.names[0].name,'Work · Project · gpt-6-luna high · Review '+f.args.requestId.slice(0,8));
  assert.equal(f.calls.filter(m=>m==='turn/start').length,1);
 }
});
