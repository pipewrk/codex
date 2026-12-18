import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {createMemberSessionRunner} from './member-session-runner.mjs';
import {createRunnerService,createRunnerStore,createOAuth} from './session-runner-service.mjs';
import {composeIngressTools} from './ingress-tools.mjs';
const issuer='https://id.fixture.invalid',resource='https://codex.fixture.invalid/mcp',permission='urn:fixture:workers';
const members=['a','b','c'].map((username,i)=>({username,subject:'subject-'+i,uid:1001+i}));
const policy={issuer,resource,permission,scopes:['openid','groups',permission],runner:{clientId:'fixture-runner',permission:'urn:fixture:runner',scopes:['openid','groups','urn:fixture:runner']},members};
const [a,b,c]=members.map(m=>({issuer,subject:m.subject})),runner={...b,runner:true};
const call=(w,actor,name,args={})=>w.callTool(actor,{name,arguments:args});
const owner='a'.repeat(64),projectFingerprint='b'.repeat(64);
test('two participant service journey: own PKCE delegation, persistent pin, silent execution, observation, report and close',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'session-runner-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 let clock=1000000,usage='ordinary_allowed',ownerId=owner,dispatches=0,reads=0,admissions=0,refreshes=0,turnStatus='completed',failureCode=null;
 const now=()=>clock;
 const w=createWorkforceRequests({databasePath:join(dir,'work.sqlite'),policy,isCurrent:()=>true,now});
 const native=createMemberSessionRunner({issuer,subject:b.subject,directory:dir,isCurrent:()=>true,workerFactory:opts=>({
   async observeBinding(projectId){assert.equal(projectId,'project-b');admissions++;return {ownerFingerprint:ownerId,projectFingerprint,status:usage};},
   async execute({receipt,brief,persist,checkAuthority}){
    assert.equal(opts.expectedOwner,owner);assert.equal(opts.expectedProject,projectFingerprint);
    await checkAuthority();dispatches++;
    if(ownerId!==owner){await persist('account_mismatch');return;}
    assert.equal(receipt.projectId,'project-b');assert.match(brief,/Review/);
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
 const oauth={start:({state,verifier})=>{assert.equal(verifier.length,43);return issuer+'/authorize?state='+state;},complete:async(code,flow)=>{assert.equal(code,'fixture-code');assert.equal(flow.subject,b.subject);return tokens();},refresh:async g=>{assert.equal(g.subject,b.subject);refreshes++;return tokens();}};
 const auth=async token=>({'a':a,'b':b,'c':c}[token]??null);
 let svc=createRunnerService({policy,store,oauth,authenticateHub:auth,call:rpc,now});
 const sessionId=randomUUID(),jobId=randomUUID();
 async function listen(){svc.server.listen(0,'127.0.0.1');await once(svc.server,'listening');}
 async function stop(){if(svc.server.listening){svc.server.closeAllConnections();await new Promise(r=>svc.server.close(r));}}
 async function post(actor,path,input){const res=await fetch('http://127.0.0.1:'+svc.server.address().port+path,{method:'POST',headers:{authorization:'Bearer '+actor,'content-type':'application/json'},body:JSON.stringify(input)});return {status:res.status,data:await res.json()};}
 try{
  await listen();
  await call(w,a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef:'project-b',brief:'Review the project documentation independently'});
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
  assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:jobId,brief:'Review file A'})).structuredContent.status,'accepted');
  await svc.runOnce();assert.equal(dispatches,1);
  await svc.runOnce();assert.equal(dispatches,1);
  assert.equal((await call(w,b,'workforce_session_admission',{sessionId})).isError,true);
  clock+=30001;
  await svc.runOnce();assert.equal(reads,1);
  assert.equal((await call(w,a,'workforce_read',{requestId:jobId})).structuredContent.report,'Independent native report');
  assert.equal((await call(w,a,'workforce_read',{requestId:jobId})).structuredContent.status,'completed');
  assert.deepEqual(w.pendingNotifications(),[]);
  // Store and service restart retain the same grant; rotate only after expiry approaches.
  await stop();store.close();store=createRunnerStore(join(dir,'grants.sqlite'));
  svc=createRunnerService({policy,store,oauth,authenticateHub:auth,call:rpc,now});await listen();
  clock+=61000;await svc.runOnce();assert.equal(refreshes,1);
  assert.equal(store.get(sessionId).refreshToken,'fixture-refresh-'+clock);
  const second=randomUUID();
  assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:second,brief:'Review file B'})).structuredContent.status,'accepted');
  clock+=30001;await svc.runOnce();assert.equal(dispatches,2);
  turnStatus='failed';failureCode='usageLimitExceeded';
  clock+=30001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_read',{requestId:second})).structuredContent.status,'failed');
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.admission.reason,'usageLimitExceeded');
  for(let i=0;i<50;i++)assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:randomUUID(),brief:'Review file'})).isError,true);
  assert.deepEqual(w.pendingNotifications(),[{requestId:sessionId,subject:a.subject,stage:'pending'}]);
  // No account switching, even after a new observation of an available account.
  ownerId='c'.repeat(64);
  clock+=300001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.admission.reason,'account_mismatch');
  assert.equal(dispatches,2);
  ownerId=owner;clock+=300001;await svc.runOnce();
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.admission.status,'available');
  await call(w,a,'workforce_session_finish',{sessionId});
  assert.equal((await call(w,a,'workforce_session_job',{sessionId,requestId:randomUUID(),brief:'Review file'})).isError,true);
  clock+=30001;await svc.runOnce();
  assert.equal(store.get(sessionId).status,'closed');assert.equal(store.get(sessionId).refreshToken,'');
  assert.equal((await call(w,a,'workforce_session_read',{sessionId})).structuredContent.status,'failed');
  assert.equal(w.pendingNotifications().filter(e=>e.stage==='failed').length,1);
 }finally{await stop();store.close();native.close();w.close();}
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
 assert.ok(!url.searchParams.get('scope').includes('offline_access'));
 const grant=await oauth.complete('code',{verifier:'test-verifier',subject:b.subject});
 assert.equal(requests[0].params.code_verifier,'test-verifier');
 await oauth.refresh({...grant,subject:b.subject});
 assert.equal(requests[1].params.grant_type,'refresh_token');
 assert.equal(requests[1].params.refresh_token,'rotated');
 await assert.rejects(oauth.complete('code',{verifier:'test-verifier',subject:a.subject}));
});
