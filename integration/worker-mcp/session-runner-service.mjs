// Dedicated delegated Pocket ID client. Tokens belong to the independently
// consenting recipient's account; accepted sessions retain their native pins. The Hub records
// consent before starting PKCE; do not force a second consent screen. No provider
// credentials, other members' usage, or client-credentials grant.
import {createServer} from 'node:http';
import {createRunnerStore} from './runner-grants.mjs';
export {createRunnerStore} from './runner-grants.mjs';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createIdentityPolicyView} from './identity-policy.mjs';
import {createPocketIdAuthenticator,AuthenticationUnavailable} from './pocket-id-auth.mjs';
import {reportGrantFailure} from './session-recovery.mjs';
import {createWorkforceHubAuthenticator} from './workforce-browser.mjs';
const callback='https://hub.realtasia.sg/resources/workforce/runner/callback';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const key=/^[A-Za-z0-9_-]{43}$/;
const random=()=>randomBytes(32).toString('base64url');
const challenge=s=>createHash('sha256').update(s).digest('base64url');
const validToken=s=>typeof s==='string'&&s.length>0&&s.length<=16384;
const validRefresh=s=>typeof s==='string'&&s.length>0&&s.length<=16384;
export class Reauthorise extends Error {}
class AccessRejected extends Error {}
export function createOAuth({policy,authenticate,fetcher=fetch,now=Date.now}){
 const client=policy.runner?.clientId;
 if(!client)throw Error('Runner client not configured');
 const ctx={issuer:policy.issuer,resource:policy.resource,scopes:policy.scopes};
 async function validate(grant){
  const actor=await authenticate(grant.accessToken,ctx);
  if(!actor?.runner||actor.subject!==grant.subject)throw new Reauthorise();
  return {...grant,verified:true};
 }
 async function exchange(params,subject,priorRefresh){
  const res=await fetcher(new URL('/api/oidc/token',policy.issuer),{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client,resource:policy.resource,...params}),signal:AbortSignal.timeout(10000),redirect:'error'});
  const payload=await res.json();
  if(!res.ok){if(['invalid_grant','invalid_client','unauthorized_client','access_denied'].includes(payload.error))throw new Reauthorise();throw Error('token endpoint unavailable');}
  const refreshToken=payload.refresh_token??priorRefresh;
  if(!validToken(payload.access_token)||!validRefresh(refreshToken)||!Number.isFinite(payload.expires_in)||payload.expires_in<=0)throw Error('renewable token response unavailable');
  const grant={subject,accessToken:payload.access_token,refreshToken,expiresAt:now()+payload.expires_in*1000};
  try{return await validate(grant)}
  catch(error){
   // A successful refresh may have rotated the credential before UserInfo
   // becomes unavailable. Retain it privately for validation, never dispatch.
   if(error instanceof AuthenticationUnavailable)error.grant={...grant,verified:false};
   throw error;
  }
 }
 return {
  validate,
  start({state,verifier}){return new URL('/authorize',policy.issuer).href+'?'+new URLSearchParams({client_id:client,response_type:'code',redirect_uri:callback,resource:policy.resource,scope:policy.runner.scopes.join(' '),state,code_challenge:challenge(verifier),code_challenge_method:'S256'});},
  complete:(code,flow)=>exchange({grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:flow.verifier},flow.subject),
  refresh:grant=>exchange({grant_type:'refresh_token',refresh_token:grant.refreshToken},grant.subject,grant.refreshToken)
 };
}
export function createRunnerService({policy,store,oauth,authenticateHub,call,reportRecovery=reportGrantFailure,now=Date.now}){
 const flows=new Map(),busy=new Set(),accountLocks=new Map();
 async function withAccount(subject,operation){
  const prior=accountLocks.get(subject)??Promise.resolve();
  const next=prior.catch(()=>{}).then(operation);accountLocks.set(subject,next);
  try{return await next}finally{if(accountLocks.get(subject)===next)accountLocks.delete(subject)}
 }
 async function rotate(grant){
  try{const next={...grant,...await oauth.refresh(grant)};store.saveAccount(next);return next}
  catch(error){if(error instanceof AuthenticationUnavailable&&error.grant)store.saveAccount(error.grant);throw error}
 }
 async function activate(grant,sessionId,challenge){
  const activated=await call(grant.accessToken,'workforce_runner_activate',{sessionId,challenge});
  if(activated?.isError||activated?.structuredContent?.activated!==true||activated.structuredContent.sessionId!==sessionId||!uuid.test(activated.structuredContent.activationId??''))return false;
  store.save({...grant,sessionId,activationId:activated.structuredContent.activationId,nextAt:now()});
  return true;
 }
 const respond=(res,status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
 async function body(req){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>12000)throw Error('too large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString());}
 const server=createServer(async(req,res)=>{
  if(req.method!=='POST'||!['/begin','/callback'].includes(req.url))return respond(res,404,{error:'not_found'});
  try{
   const raw=req.headers.authorization;
   const actor=typeof raw==='string'&&raw.startsWith('Bearer ')?await authenticateHub(raw.slice(7)):null;
   if(!actor)return respond(res,403,{error:'not_authorised'});
   const data=await body(req);
   for(const [k,f] of flows)if(f.expiresAt<=now())flows.delete(k);
   if(req.url==='/begin'){
    if(!uuid.test(data.sessionId??'')||!key.test(data.challenge??'')||flows.size>=128)return respond(res,400,{error:'invalid_request'});
    const reused=await withAccount(actor.subject,async()=>{
     let grant=store.account(actor.subject);
     if(!grant)return null;
     try{
      if(grant.expiresAt<=now()+60000)grant=await rotate(grant);
      if(oauth.validate)grant=await oauth.validate(grant);
      store.saveAccount(grant);
      return await activate(grant,data.sessionId,data.challenge);
     }catch(error){
      if(error instanceof Reauthorise){store.forgetAccount(actor.subject,'reauthorisation_required');return null}
      throw error;
     }
    });
    if(reused===true)return respond(res,200,{sessionId:data.sessionId,activated:true,reusedAuthorisation:true});
    if(reused===false)return respond(res,403,{error:'activation_denied'});
    const state=random(),verifier=random();
    for(const [k,f] of flows)if(f.sessionId===data.sessionId&&f.subject===actor.subject)flows.delete(k);
    flows.set(state,{sessionId:data.sessionId,subject:actor.subject,challenge:data.challenge,verifier,expiresAt:now()+600000});
    return respond(res,200,{url:oauth.start({state,verifier})});
   }
   if(!key.test(data.state??'')||typeof data.code!=='string'||!data.code||data.code.length>4096)return respond(res,400,{error:'invalid_callback'});
   const flow=flows.get(data.state);
   if(!flow||flow.subject!==actor.subject||flow.expiresAt<=now()||busy.has(flow.sessionId))return respond(res,403,{error:'not_authorised'});
   flows.delete(data.state);busy.add(flow.sessionId);
   try{
    return await withAccount(flow.subject,async()=>{
     let tokens;
     try{tokens={...await oauth.complete(data.code,flow),subject:flow.subject}}
     catch(error){if(error instanceof AuthenticationUnavailable&&error.grant)store.saveAccount(error.grant);throw error}
     store.saveAccount(tokens);
     if(!await activate(tokens,flow.sessionId,flow.challenge))return respond(res,403,{error:'activation_denied'});
     return respond(res,200,{sessionId:flow.sessionId});
    });
   }finally{busy.delete(flow.sessionId);}
  }catch(error){return respond(res,error instanceof Reauthorise?403:503,{error:error instanceof Reauthorise?'reauthorisation_required':'delegation_unavailable'});}
 });
 server.requestTimeout=45000;server.headersTimeout=5000;
 async function publishRecovery(){
  const g=store.pendingRecovery(now());if(!g)return;
  let acknowledged=false;
  try{acknowledged=await reportRecovery({sessionId:g.sessionId,activationId:g.activationId,subject:g.subject,reason:'delegated_grant_rejected'})}catch{}
  if(acknowledged)store.recoveryAck(g.sessionId,g.activationId);
  else store.recoveryDelay(g.sessionId,g.activationId,now()+30000);
 }
 let processing=false;
 async function runOnce(){
  if(processing)return;processing=true;
  try{
   await publishRecovery();
   let g=store.due(now());
   if(!g||busy.has(g.sessionId))return;
   busy.add(g.sessionId);
   await withAccount(g.subject,async()=>{
   try{
    g=store.get(g.sessionId);
    if(!g||g.status!=='active')return;
    let refreshed=false;
    if(g.expiresAt<=now()+60000){
     g=await rotate(g);refreshed=true;
    }else if(g.verified===false){
     g={...g,...await oauth.validate(g)};store.saveAccount(g);
    }
    let out;
    try{out=await call(g.accessToken,'workforce_runner_tick',{sessionId:g.sessionId})}
    catch(e){
     if(!(e instanceof AccessRejected))throw e;
     if(refreshed)throw new Reauthorise();
     g=await rotate(g);
     // A rejected HTTP call has no native effect. Check the refreshed grant
     // once; the native receipt protocol still protects any resumed work.
     try{out=await call(g.accessToken,'workforce_runner_tick',{sessionId:g.sessionId})}catch(e){if(e instanceof AccessRejected)throw new Reauthorise();throw e}
    }
    const value=out?.structuredContent;
    if(uuid.test(value?.activationId??''))store.activate(g.sessionId,g.subject,value.activationId);
    if(value?.status==='closed'||value?.status==='not_found'||value?.status==='not_authorised'){store.retire(g.sessionId,'closed');return;}
    if(!value||out.isError){store.delay(g.sessionId,now()+30000);return;}
    store.delay(g.sessionId,now()+Math.max(1000,Math.min(Number(value.nextDelayMs)||30000,300000)));
   }catch(e){
    if(e instanceof Reauthorise){store.retire(g.sessionId,'reauthorisation_required');store.recoveryDelay(g.sessionId,g.activationId,now());await publishRecovery();}
    else store.delay(g.sessionId,now()+30000);
   }
   finally{busy.delete(g.sessionId);}
   });
  }finally{processing=false;}
 }
 return {server,runOnce};
}
export function createMcpCaller(policy,{fetcher=fetch}={}){
 return async(token,name,args)=>{
  const id=randomUUID();
  const res=await fetcher('http://127.0.0.1:18846/mcp',{method:'POST',headers:{host:new URL(policy.resource).host,authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}}),signal:AbortSignal.timeout(45000),redirect:'error'});
  if(res.status===401||res.status===403)throw new AccessRejected();
  if(!res.ok)throw Error('MCP unavailable');
  const payload=await res.json();
  if(payload.id!==id||!payload.result||payload.error)throw Error('MCP response invalid');
  return payload.result;
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {policy,isCurrent}=createIdentityPolicyView();
 if(!policy.runner||!process.env.STATE_DIRECTORY||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=='1')throw Error('Managed session runner configuration required');
 const store=createRunnerStore(join(process.env.STATE_DIRECTORY,'grants.sqlite'));
 const oauth=createOAuth({policy,authenticate:createPocketIdAuthenticator({policy,isCurrent,reportUnavailable:true})});
 const runner=createRunnerService({policy,store,oauth,authenticateHub:createWorkforceHubAuthenticator({policy,isCurrent}),call:createMcpCaller(policy)});
 runner.server.listen({fd:3});
 const timer=setInterval(()=>runner.runOnce().catch(()=>{}),1000);
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{clearInterval(timer);runner.server.closeAllConnections();runner.server.close(()=>{store.close();process.exit(0);});});
 console.log('Codex delegated session runner ready');
}
