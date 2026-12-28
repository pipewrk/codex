import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {createMemberSessionRunner} from './member-session-runner.mjs';
import {createRunnerService,createRunnerStore,createOAuth,Reauthorise} from './session-runner-service.mjs';
import {createRecoveryIngress,reportGrantFailure,recoveryFor} from './session-recovery.mjs';
import {composeIngressTools} from './ingress-tools.mjs';
const issuer='https://id.fixture.invalid',resource='https://codex.fixture.invalid/mcp',permission='urn:fixture:workers';
const members=['a','b','c'].map((username,i)=>({username,subject:'subject-'+i,uid:1001+i}));
const policy={issuer,resource,permission,scopes:['openid','groups',permission],runner:{clientId:'fixture-runner',permission:'urn:fixture:runner',scopes:['openid','groups','urn:fixture:runner']},members};
const [a,b,c]=members.map(m=>({issuer,subject:m.subject})),runner={...b,runner:true};
const call=(w,actor,name,args={})=>w.callTool(actor,{name,arguments:args});
const owner='a'.repeat(64),projectFingerprint='b'.repeat(64);
test('long repository service journey: own PKCE delegation, persistent pin, silent execution, observation, report and close',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'session-runner-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 let clock=1000000,usage='ordinary_allowed',ownerId=owner,dispatches=0,reads=0,admissions=0,refreshes=0,turnStatus='completed',failureCode=null,rejectGrant=false,recoveryTransportAvailable=true,recoveryPosts=0,goalFlags=[];
 const projectRoot=join(dir,'accessible-'+ 'a'.repeat(70),'repository-'+ 'b'.repeat(70)),projectRef='repo:'+projectRoot;
 await mkdir(join(projectRoot,'.git'),{recursive:true});assert.ok(projectRef.length>128);
 const now=()=>clock;
 const w=createWorkforceRequests({databasePath:join(dir,'work.sqlite'),policy,isCurrent:()=>true,now});
 const recoverySocket=join(dir,'recovery.sock');
 const recoveryServer=createRecoveryIngress(w.recordGrantFailure);
 recoveryServer.listen(recoverySocket);await once(recoveryServer,'listening');
 const reportRecovery=async e=>{recoveryPosts++;return recoveryTransportAvailable?reportGrantFailure(e,{socketPath:recoverySocket}):false};
 const native=createMemberSessionRunner({issuer,subject:b.subject,directory:dir,isCurrent:()=>true,workerFactory:opts=>({
   async observeBinding(projectId){assert.equal(projectId,projectRef);admissions++;return {ownerFingerprint:ownerId,projectFingerprint,status:usage};},
   async execute({receipt,brief,persist,checkAuthority}){
    assert.equal(opts.expectedOwner,owner);assert.equal(opts.expectedProject,projectFingerprint);
    await checkAuthority();dispatches++;
    if(ownerId!==owner){await persist('account_mismatch');return;}
    assert.equal(receipt.projectId,projectRef);assert.match(brief,/Review/);goalFlags.push(receipt.nativeGoal===true);
    await persist('creating');await persist('thread_created',{threadId:randomUUID()});await persist('submitting');await persist('accepted',{turnId:randomUUID(),workerEvidence:{ownerFingerprint:owner,projectFingerprint}});
   },
   async result({checkAuthority}){await checkAuthority();reads++;return {turnStatus,output:'Independent native report',...(failureCode?{failureCode}:{})};}
 })});
 let store=createRunnerStore(join(dir,'grants.sqlite'));
 const rpc=async(token,name,args)=>{
  assert.match(token,/^fixture-access/);
  return composeIngressTools(w,native).callTool(runner,{name,arguments:args});
 };
 const tokens=()=>({accessToken:'fixture-access-'+clock,refreshToken:'fixture-refresh-'+clock,expiresAt:clock+120000});
 const oauth={start:({state,verifier})=>{assert.equal(verifier.length,43);return issuer+'/authorize?state='+state;},complete:async(code,flow)=>{assert.equal(code,'fixture-code');assert.equal(flow.subject,b.subject);return tokens();},refresh:async g=>{assert.equal(g.subject,b.subject);refreshes++;if(rejectGrant)throw new Reauthorise();return tokens();}};
 const auth=async token=>({'a':a,'b':b,'c':c}[token]??null);
 let svc=createRunnerService({policy,store,oauth,authenticateHub:auth,call:rpc,reportRecovery,now});
 const sessionId=randomUUID(),jobId=randomUUID();
 async function listen(){svc.server.listen(0,'127.0.0.1');await once(svc.server,'listening');}
 async function stop(){if(svc.server.listening){svc.server.closeAllConnections();await new Promise(r=>svc.server.close(r));}}
 async function post(actor,path,input){const res=await fetch('http://127.0.0.1:'+svc.server.address().port+path,{method:'POST',headers:{authorization:'Bearer '+actor,'content-type':'application/json'},body:JSON.stringify(input)});return {status:res.status,data:await res.json()};}
 try{
  await listen();
  await call(w,a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef,brief:'Review the project documentation independently'});
  assert.equal(w.createRunnerChallenge(b,sessionId).isError,true);
  await call(w,b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  assert.equal(w.createRunnerChallenge(a,sessionId).isError,true);
  assert.equal((await rpc('fixture-access','workforce_runner_tick',{sessionId})).isError,true);
  assert.equal((await rpc('fixture-access','member_commission',{projectId:'other',requestId:jobId,brief:'not allowed'})).isError,true);
  assert.equal((await rpc('fixture-access','workforce_request',{requestId:jobId,recipient:'c',projectRef:'other',brief:'not allowed'})).isError,true);
  const ch=w.createRunnerChallenge(b,sessionId).structuredContent.challenge;
  const start=await post('b','/begin',{sessionId,challenge:ch});assert.equal(start.status,200);
  const state=new URL(start.data.url).searchParams.get('state');
  assert.equal((await post('a','/callback',{state,code:'fixture-code'})).status,403);
  assert.equal((await post('b','/callback',{state,code:'fixture-code'})).status,200);
  assert.equal((await post('b','/callback',{state,code:'fixture-code'})).status,403);
  assert.equal((await rpc('fixture-access','workforce_runner_activate',{sessionId,challenge:ch})).isError,true);
  assert.equal(store.get(sessionId).status,'active');
  assert.equal(admissions,1,'activation pin is the first admission; do not probe twice');
  for(const e of w.pendingNotifications())w.acknowledgeNotification(e);
  assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:jobId,brief:'Review file A',nativeGoal:true})).structuredContent.status,'accepted');
  await svc.runOnce();assert.equal(dispatches,1);
  assert.deepEqual(goalFlags,[true]);
  await svc.runOnce();assert.equal(dispatches,1);
  assert.equal((await call(w,b,'workforce_session_admission',{sessionId})).isError,true);
  clock+=30001;
  await svc.runOnce();assert.equal(reads,1);
  assert.equal((await call(w,a,'workforce_read',{requestId:jobId})).structuredContent.report,'Independent native report');
  assert.equal((await call(w,a,'workforce_read',{requestId:jobId})).structuredContent.status,'completed');
  assert.deepEqual(w.pendingNotifications(),[]);
  // Store and service restart retain the same grant; rotate only after expiry approaches.
  await stop();store.close();store=createRunnerStore(join(dir,'grants.sqlite'));
  svc=createRunnerService({policy,store,oauth,authenticateHub:auth,call:rpc,reportRecovery,now});await listen();
  clock+=61000;await svc.runOnce();assert.equal(refreshes,1);
  assert.equal(store.get(sessionId).refreshToken,'fixture-refresh-'+clock);
  const second=randomUUID();
  assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:second,brief:'Review file B'})).structuredContent.status,'accepted');
  clock+=30001;await svc.runOnce();assert.equal(dispatches,2);
  assert.deepEqual(goalFlags,[true,false]);
  turnStatus='failed';failureCode='usageLimitExceeded';
  clock+=30001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_read',{requestId:second})).structuredContent.status,'failed');
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.admission.reason,'usageLimitExceeded');
  const third=randomUUID(),thirdJob={sessionId,requestId:third,brief:'Review file C'};
  for(let i=0;i<50;i++){const queued=(await call(w,a,'workforce_session_job',thirdJob)).structuredContent;assert.equal(queued.status,'accepted');assert.equal(queued.dispatchState,'waiting');assert.equal(queued.recovery.state,'capacity_blocked');}
  assert.equal(dispatches,2);
  assert.deepEqual(w.pendingNotifications(),[{requestId:sessionId,subject:a.subject,stage:'pending'}]);
  // No account switching, even after a new observation of an available account.
  ownerId='c'.repeat(64);
  clock+=300001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.admission.reason,'account_mismatch');
  assert.equal(dispatches,2);
  ownerId=owner;clock+=300001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.admission.status,'available');
  // Rejecting an expired delegated grant pauses intake and asks only the
  // original human to reauthorise. Simulate an unavailable internal socket
  // followed by a service restart before delivery of the failure receipt.
  for(const e of w.pendingNotifications())w.acknowledgeNotification(e);
  assert.equal((await call(w,a,'workforce_session_job',thirdJob)).structuredContent.status,'accepted');
  const oldActivation=store.get(sessionId).activationId;
  rejectGrant=true;recoveryTransportAvailable=false;clock+=120001;
  await svc.runOnce();
  assert.equal(store.get(sessionId).status,'reauthorisation_required');
  assert.equal(store.get(sessionId).refreshToken,'');
  assert.equal(recoveryPosts,1);
  await stop();store.close();store=createRunnerStore(join(dir,'grants.sqlite'));
  svc=createRunnerService({policy,store,oauth,authenticateHub:auth,call:rpc,reportRecovery,now});await listen();
  recoveryTransportAvailable=true;clock+=30001;await svc.runOnce();
  assert.equal(recoveryPosts,2);
  const recovery=(await call(w,a,'workforce_recovery',{sessionId})).structuredContent;
  assert.equal(recovery.state,'reauthorisation_required');assert.equal(recovery.recipient,'b');
  assert.equal((await call(w,c,'workforce_recovery',{sessionId})).isError,true);
  for(let i=0;i<50;i++){const queued=(await call(w,a,'workforce_session_job',thirdJob)).structuredContent;assert.equal(queued.status,'accepted');assert.equal(queued.recovery.state,'reauthorisation_required');assert.equal(queued.dispatchState,'waiting');}
  const incident={sessionId,activationId:oldActivation,subject:b.subject,reason:'delegated_grant_rejected'};
  assert.equal(await reportGrantFailure(incident,{socketPath:recoverySocket}),true);
  assert.equal(w.pendingNotifications().filter(e=>e.stage==='reauthorise').length,1);
  assert.deepEqual(w.pendingNotifications().find(e=>e.stage==='reauthorise'),{requestId:sessionId,subject:b.subject,stage:'reauthorise',incident:oldActivation});
  assert.equal(w.createRunnerChallenge(a,sessionId).isError,true);
  await svc.runOnce();assert.equal(recoveryPosts,2);
  rejectGrant=false;
  const renewedChallenge=w.createRunnerChallenge(b,sessionId).structuredContent.challenge;
  const renewed=await post('b','/begin',{sessionId,challenge:renewedChallenge});
  const renewedState=new URL(renewed.data.url).searchParams.get('state');
  assert.equal((await post('a','/callback',{state:renewedState,code:'fixture-code'})).status,403);
  assert.equal((await post('b','/callback',{state:renewedState,code:'fixture-code'})).status,200);
  assert.notEqual(store.get(sessionId).activationId,oldActivation);
  assert.equal((await call(w,a,'workforce_recovery',{sessionId})).structuredContent.state,'ready');
  assert.equal(await reportGrantFailure(incident,{socketPath:recoverySocket}),true,'obsolete receipt is acknowledged but cannot block the new activation');
  assert.equal(w.pendingNotifications().filter(e=>e.stage==='reauthorise').length,0);
  assert.equal((await call(w,a,'workforce_read',{requestId:jobId})).structuredContent.report,'Independent native report');
  assert.equal(dispatches,2,'no old job replay or alternate account dispatch');
  turnStatus='completed';failureCode=null;
  await svc.runOnce();
  assert.equal(dispatches,3,'previously admitted job resumes on the same native owner');
  clock+=30001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_read',{requestId:third})).structuredContent.status,'completed');
  await call(w,a,'workforce_session_finish',{sessionId});
  assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:randomUUID(),brief:'Review file'})).isError,true);
  clock+=30001;await svc.runOnce();
  assert.equal(store.get(sessionId).status,'closed');assert.equal(store.get(sessionId).refreshToken,'');
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.status,'failed');
  assert.equal(w.pendingNotifications().filter(e=>e.stage==='failed').length,1);
 }finally{await stop();recoveryServer.closeAllConnections();await new Promise(r=>recoveryServer.close(r));store.close();native.close();w.close();}
});
test('PKCE and refresh preserve the dedicated resource scope and exact member, never offline access',async()=>{
 let clock=5000,requests=[];
 const oauth=createOAuth({policy,now:()=>clock,authenticate:async token=>token==='valid'?runner:null,fetcher:async(url,opts)=>{
  requests.push({url:String(url),params:Object.fromEntries(opts.body)});
  return Response.json({access_token:'valid',refresh_token:'rotated',expires_in:3600});
 }});
 const url=new URL(oauth.start({state:'state',verifier:'test-verifier'}));
 assert.equal(url.origin,issuer);assert.equal(url.searchParams.get('resource'),resource);
 assert.equal(url.searchParams.get('scope'),policy.runner.scopes.join(' '));
 assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert.equal(url.searchParams.has('prompt'),false,'Hub acceptance is the decision; authenticate without a forced second consent');
 assert.ok(!url.searchParams.get('scope').includes('offline_access'));
 const grant=await oauth.complete('code',{verifier:'test-verifier',subject:b.subject});
 assert.equal(requests[0].params.code_verifier,'test-verifier');
 await oauth.refresh({...grant,subject:b.subject});
 assert.equal(requests[1].params.grant_type,'refresh_token');
 assert.equal(requests[1].params.refresh_token,'rotated');
 await assert.rejects(oauth.complete('code',{verifier:'test-verifier',subject:a.subject}));
});

test('failure classifications preserve the original owner and distinguish authorisation, capacity, binding, uncertainty and transport',()=>{
 const ready={status:'accepted',admission:{status:'available',reason:'native_admitted'},runnerEnabled:true,runnerLastSeen:1000};
 const get=(patch)=>recoveryFor({...ready,...patch},200000);
 assert.equal(get({status:'pending'}).state,'awaiting_recipient_decision');
 assert.equal(get({status:'declined'}).state,'closed');
 assert.equal(get({status:'cancelled'}).state,'closed');
 assert.equal(get({}).state,'runner_unreachable');
 assert.equal(get({runnerLastSeen:199999}).state,'ready');
 assert.equal(get({admission:{status:'blocked',reason:'usageLimitExceeded'}}).action,'await_original_worker_availability');
 assert.equal(get({admission:{status:'blocked',reason:'account_mismatch'}}).state,'binding_review_required');
 assert.equal(get({admission:{status:'blocked',reason:'native_reconciliation_required'}}).state,'reconciliation_required');
 assert.equal(get({grantFailure:{activation_id:'incident',reason:'delegated_grant_rejected'}}).state,'reauthorisation_required');
 assert.equal(get({admission:{status:'stale',reason:'admission_refresh_required'}}).state,'runner_unreachable');
 assert.equal(get({runnerLastSeen:199999,admission:{status:'stale',reason:'admission_refresh_required'}}).state,'admission_required');
});
