import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createRunnerService,createRunnerStore,createOAuth,Reauthorise,createMcpCaller} from './session-runner-service.mjs';
import {AuthenticationUnavailable} from './pocket-id-auth.mjs';
import {createWorkerMcpHttp} from './http.mjs';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {createMemberSessionRunner} from './member-session-runner.mjs';
import {composeIngressTools} from './ingress-tools.mjs';

const issuer='https://id.fixture.invalid',resource='https://codex.fixture.invalid/mcp';
const members=[{username:'a',subject:'first',uid:1001},{username:'b',subject:'second',uid:1002}];
const policy={issuer,resource,permission:'urn:fixture:workers',scopes:['openid','groups','urn:fixture:workers'],members,
 runner:{clientId:'fixture-runner',permission:'urn:fixture:runner',scopes:['openid','groups','urn:fixture:runner']}};
const a={issuer,subject:'first'},b={issuer,subject:'second'},recipient={...b,runner:true};
const close=async server=>{if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}};
async function harness(t){
 const dir=await mkdtemp(join(tmpdir(),'account-grants-'));
 let clock=1000000,starts=0,exchanges=0,refreshes=0,activationAvailable=true;
 const now=()=>clock,store=createRunnerStore(join(dir,'grants.sqlite'));
 const requests=createWorkforceRequests({databasePath:join(dir,'work.sqlite'),policy,isCurrent:()=>true,now});
 const native=createMemberSessionRunner({issuer,subject:b.subject,directory:dir,isCurrent:()=>true,
  workerFactory:()=>({observeBinding:async project=>({ownerFingerprint:'a'.repeat(64),projectFingerprint:createHash('sha256').update(project).digest('hex'),status:'ordinary_allowed'})})});
 const call=(actor,name,args)=>requests.callTool(actor,{name,arguments:args});
 const credential=()=>({subject:b.subject,accessToken:'b-token-'+clock,refreshToken:'b-refresh-'+clock,expiresAt:clock+120000,verified:true});
 const oauth={
  start:({state})=>{starts++;return issuer+'/authorize?state='+state},
  complete:async()=>{exchanges++;return credential()},
  refresh:async()=>{refreshes++;return credential()},
  validate:async grant=>{assert.ok(grant.accessToken.startsWith(grant.subject===b.subject?'b-token':'a-token'));return {...grant,verified:true}}
 };
 const service=createRunnerService({policy,store,oauth,now,reportRecovery:async()=>true,
  authenticateHub:async token=>token==='b'?b:token==='a'?a:null,
  call:async(token,name,args)=>{
   if(name==='workforce_runner_activate'&&!activationAvailable)throw Error('member temporarily unavailable');
   return composeIngressTools(requests,native).callTool(
    token.startsWith('b-token')?recipient:{...a,runner:true},{name,arguments:args});
  }});
 service.server.listen(0,'127.0.0.1');await once(service.server,'listening');
 t.after(async()=>{await close(service.server);native.close();requests.close();store.close();await rm(dir,{recursive:true,force:true})});
 const post=async(actor,path,data)=>{
  const response=await fetch('http://127.0.0.1:'+service.server.address().port+path,{method:'POST',
   headers:{authorization:'Bearer '+actor,'content-type':'application/json'},body:JSON.stringify(data)});
  return {status:response.status,value:await response.json()};
 };
 async function accept(){
  const sessionId=randomUUID();
  await call(a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef:'repository-'+sessionId,brief:'Deliver the accepted repository outcome'});
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  return sessionId;
 }
 async function authorise(sessionId){
  const request=requests.createRunnerChallenge(b,sessionId);
  assert.equal(request.isError,false,JSON.stringify(request.structuredContent));
  const challenge=request.structuredContent.challenge;
  const begin=await post('b','/begin',{sessionId,challenge});
  assert.equal(begin.status,200);
  if(begin.value.activated)return begin;
  const state=new URL(begin.value.url).searchParams.get('state');
  const completed=await post('b','/callback',{state,code:'authorised-code'});
  assert.equal(completed.status,200);return completed;
 }
 return {dir,store,requests,service,post,call,accept,authorise,now,
  setActivationAvailable:value=>{activationAvailable=value},
  advance:milliseconds=>{clock+=milliseconds},counts:()=>({starts,exchanges,refreshes})};
}

test('one owner authorisation serves two independently accepted sessions and rejects another owner',async t=>{
 const h=await harness(t),one=await h.accept(),two=await h.accept();
 await h.authorise(one);
 const result=await h.authorise(two);
 assert.equal(result.value.reusedAuthorisation,true);
 assert.deepEqual(h.counts(),{starts:1,exchanges:1,refreshes:0});
 const before=h.store.get(two);
 h.store.saveAccount({subject:a.subject,accessToken:'a-token',refreshToken:'a-refresh',expiresAt:h.now()+120000});
 const challenge=h.requests.createRunnerChallenge(b,two).structuredContent.challenge;
 const foreign=await h.post('a','/begin',{sessionId:two,challenge});
 assert.equal(foreign.status,403);
 assert.equal(h.store.get(two).activationId,before.activationId);
 assert.equal(h.store.get(two).subject,b.subject);
});
test('concurrent accepted sessions rotate the shared credential once and preserve their own pins',async t=>{
 const h=await harness(t),one=await h.accept(),two=await h.accept(),three=await h.accept();
 await h.authorise(one);h.advance(120001);
 const outcomes=await Promise.all([h.authorise(two),h.authorise(three)]);
 assert.ok(outcomes.every(out=>out.value.reusedAuthorisation===true));
 assert.deepEqual(h.counts(),{starts:1,exchanges:1,refreshes:1});
 assert.equal(new Set([one,two,three].map(id=>h.store.get(id).activationId)).size,3);
 assert.equal(new Set([one,two,three].map(id=>h.store.get(id).refreshToken)).size,1);
});
test('one genuine reauthorisation restores all still-accepted sessions while revocation remains final',async t=>{
 const h=await harness(t),one=await h.accept(),two=await h.accept(),closed=await h.accept();
 for(const id of [one,two,closed])await h.authorise(id);
 await h.call(a,'workforce_session_revoke',{sessionId:closed});
 const before=new Map([one,two,closed].map(id=>[id,h.store.get(id).activationId]));
 h.store.retire(one,'reauthorisation_required');
 for(const id of [one,two])h.requests.recordGrantFailure({sessionId:id,activationId:before.get(id),subject:b.subject,reason:'delegated_grant_rejected'});
 await h.authorise(one);
 for(let i=0;i<4;i++)await h.service.runOnce();
 const current=await h.call(b,'workforce_session_read',{sessionId:two});
 assert.equal(current.structuredContent.status,'accepted');
 assert.notEqual(current.structuredContent.recovery.state,'reauthorisation_required');
 assert.notEqual(h.store.get(two).activationId,before.get(two));
 assert.equal(h.store.get(closed).status,'closed');
 assert.deepEqual(h.counts(),{starts:2,exchanges:2,refreshes:0});
});
test('a rotated credential survives an identity outage and process restart without an unauthorised dispatch',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'rotated-grant-')),path=join(dir,'grants.sqlite'),sessionId=randomUUID();
 let clock=1000000,unavailable=true,refreshes=0,dispatches=0;
 let store=createRunnerStore(path);
 t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true})});
 store.save({sessionId,subject:b.subject,accessToken:'old-access',refreshToken:'old-refresh',expiresAt:clock,activationId:randomUUID(),nextAt:0});
 const oauth=createOAuth({policy,now:()=>clock,authenticate:async()=>{if(unavailable)throw new AuthenticationUnavailable();return recipient},
  fetcher:async()=>{refreshes++;return Response.json({access_token:'rotated-access',refresh_token:'rotated-refresh',expires_in:172800})}});
 const make=()=>createRunnerService({policy,store,oauth,now:()=>clock,authenticateHub:async()=>b,reportRecovery:async()=>true,
  call:async(token)=>{assert.equal(token,'rotated-access');dispatches++;return {structuredContent:{status:'idle',nextDelayMs:30000}}}});
 await make().runOnce();
 assert.equal(dispatches,0);
 assert.equal(store.get(sessionId).status,'active');
 assert.equal(store.get(sessionId).verified,false);
 assert.equal(store.get(sessionId).refreshToken,'rotated-refresh');
 assert.equal(store.get(sessionId).expiresAt,clock+172800000,'native expiry is preserved');
 store.close();store=createRunnerStore(path);unavailable=false;clock+=30001;
 await make().runOnce();
 assert.equal(dispatches,1);assert.equal(refreshes,1);
 assert.equal(store.get(sessionId).verified,true);
});
test('temporary MCP failure retains the grant and does not renew or discard it',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'temporary-grant-')),store=createRunnerStore(join(dir,'grant.sqlite'));
 t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true})});
 const sessionId=randomUUID(),now=1000000;let refreshes=0;
 store.save({sessionId,subject:b.subject,accessToken:'valid',refreshToken:'retained',expiresAt:now+120000,nextAt:0,activationId:randomUUID()});
 const service=createRunnerService({policy,store,now:()=>now,authenticateHub:async()=>b,reportRecovery:async()=>true,
  oauth:{refresh:async()=>{refreshes++;throw Error('must not refresh')}},
  call:createMcpCaller(policy,{fetcher:async()=>new Response('',{status:503})})});
 await service.runOnce();
 assert.equal(refreshes,0);assert.equal(store.get(sessionId).status,'active');
 assert.equal(store.get(sessionId).refreshToken,'retained');
});
test('definitive issuer revocation withdraws all account grants and retains session history',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'revoked-grant-')),store=createRunnerStore(join(dir,'grant.sqlite'));
 t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true})});
 const ids=[randomUUID(),randomUUID()];let dispatches=0;
 for(const sessionId of ids)store.save({sessionId,subject:b.subject,accessToken:'old',refreshToken:'old',expiresAt:0,nextAt:0,activationId:randomUUID()});
 const oauth=createOAuth({policy,authenticate:async()=>recipient,fetcher:async()=>Response.json({error:'invalid_grant'},{status:400})});
 const service=createRunnerService({policy,store,oauth,authenticateHub:async()=>b,reportRecovery:async()=>true,
  call:async()=>{dispatches++;throw Error('must not dispatch')}});
 await service.runOnce();
 assert.equal(dispatches,0);assert.equal(store.account(b.subject),null);
 for(const id of ids){assert.equal(store.get(id).status,'reauthorisation_required');assert.equal(store.get(id).refreshToken,'');}
});
test('refresh-token omission retains the native credential; another subject is never accepted',async()=>{
 const oauth=createOAuth({policy,authenticate:async token=>token==='own'?recipient:{...a,runner:true},
  fetcher:async()=>Response.json({access_token:'own',expires_in:3600})});
 const grant=await oauth.refresh({subject:b.subject,refreshToken:'native-retained'});
 assert.equal(grant.refreshToken,'native-retained');
 const foreign=createOAuth({policy,authenticate:async()=>({...a,runner:true}),
  fetcher:async()=>Response.json({access_token:'foreign',refresh_token:'foreign-refresh',expires_in:3600})});
 await assert.rejects(foreign.refresh({subject:b.subject,refreshToken:'own-refresh'}),Reauthorise);
});
test('the MCP resource reports identity outages as temporary and invalid credentials as unauthorised',async t=>{
 let unavailable=true,calls=0;
 const server=createWorkerMcpHttp({resource,issuer,scopes:policy.scopes,
  authenticate:async()=>{if(unavailable)throw new AuthenticationUnavailable();return null},
  tools:{listTools:async()=>{calls++;return {tools:[]}}}});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>close(server));
 const send=()=>fetch('http://127.0.0.1:'+server.address().port+'/mcp',{method:'POST',
  headers:{authorization:'Bearer fixture','content-type':'application/json'},body:'{}'});
 const temporary=await send();assert.equal(temporary.status,503);assert.equal(temporary.headers.get('www-authenticate'),null);
 unavailable=false;const rejected=await send();assert.equal(rejected.status,401);assert.match(rejected.headers.get('www-authenticate'),/resource_metadata/);
 assert.equal(calls,0);
});


test('completed account authorisation is retained when native session activation is temporarily unavailable',async t=>{
 const h=await harness(t),sessionId=await h.accept();
 const challenge=h.requests.createRunnerChallenge(b,sessionId).structuredContent.challenge;
 const begin=await h.post('b','/begin',{sessionId,challenge});
 const state=new URL(begin.value.url).searchParams.get('state');
 h.setActivationAvailable(false);
 const deferred=await h.post('b','/callback',{state,code:'authorised-code'});
 assert.equal(deferred.status,503);
 assert.equal(h.store.account(b.subject).verified,true);
 assert.equal(h.store.get(sessionId),null,'no session activation is fabricated');
 h.setActivationAvailable(true);
 const recovered=await h.authorise(sessionId);
 assert.equal(recovered.value.reusedAuthorisation,true);
 assert.deepEqual(h.counts(),{starts:1,exchanges:1,refreshes:0});
 assert.equal(h.store.get(sessionId).status,'active');
});

test('an expired pending access token renews with its retained refresh token before validation',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'expired-pending-grant-'));
 const store=createRunnerStore(join(dir,'grants.sqlite'));
 t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true})});
 const sessionId=randomUUID(),now=1000000;let refreshed=0,dispatched=0;
 store.save({sessionId,subject:b.subject,accessToken:'expired-pending',refreshToken:'retained-refresh',
  expiresAt:now-1,nextAt:0,activationId:randomUUID(),verified:false});
 const oauth=createOAuth({policy,now:()=>now,
  authenticate:async token=>{assert.equal(token,'renewed');return recipient},
  fetcher:async(_url,options)=>{
   assert.equal(options.body.get('refresh_token'),'retained-refresh');refreshed++;
   return Response.json({access_token:'renewed',refresh_token:'next-refresh',expires_in:3600});
  }});
 const service=createRunnerService({policy,store,oauth,now:()=>now,
  authenticateHub:async()=>b,reportRecovery:async()=>true,
  call:async token=>{assert.equal(token,'renewed');dispatched++;return {structuredContent:{status:'idle'}}}});
 await service.runOnce();
 assert.equal(refreshed,1);assert.equal(dispatched,1);
 assert.equal(store.get(sessionId).status,'active');
 assert.equal(store.get(sessionId).verified,true);
 assert.equal(store.get(sessionId).refreshToken,'next-refresh');
});
