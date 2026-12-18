// Dedicated delegated Pocket ID client. Tokens belong to the independently
// consenting recipient and the exact activated session. No provider
// credentials, other members' usage, or client-credentials grant.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readIdentityPolicy,currentIdentityPolicy} from './identity-policy.mjs';
import {createPocketIdAuthenticator} from './pocket-id-auth.mjs';
import {createWorkforceHubAuthenticator} from './workforce-browser.mjs';
const callback='https://hub.realtasia.sg/resources/workforce/runner/callback';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const key=/^[A-Za-z0-9_-]{43}$/;
const random=()=>randomBytes(32).toString('base64url');
const challenge=s=>createHash('sha256').update(s).digest('base64url');
const validToken=s=>typeof s==='string'&&s.length>0&&s.length<=16384;
const validRefresh=s=>typeof s==='string'&&s.length>0&&s.length<=16384;
class Reauthorise extends Error {}
export function createOAuth({policy,authenticate,fetcher=fetch,now=Date.now}){
 const client=policy.runner?.clientId;
 if(!client)throw Error('Runner client not configured');
 const ctx={issuer:policy.issuer,resource:policy.resource,scopes:policy.scopes};
 async function exchange(params,subject){
  const res=await fetcher(new URL('/api/oidc/token',policy.issuer),{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client,...params}),signal:AbortSignal.timeout(10000),redirect:'error'});
  const payload=await res.json();
  if(!res.ok){if(['invalid_grant','invalid_client','unauthorized_client','access_denied'].includes(payload.error))throw new Reauthorise();throw Error('token endpoint unavailable');}
  if(!validToken(payload.access_token)||!validRefresh(payload.refresh_token)||!Number.isFinite(payload.expires_in)||payload.expires_in<=0)throw new Reauthorise();
  const actor=await authenticate(payload.access_token,ctx);
  if(!actor?.runner||actor.subject!==subject)throw new Reauthorise();
  return {accessToken:payload.access_token,refreshToken:payload.refresh_token,expiresAt:now()+Math.min(payload.expires_in,86400)*1000};
 }
 return {
  start({state,verifier}){return new URL('/authorize',policy.issuer).href+'?'+new URLSearchParams({client_id:client,response_type:'code',redirect_uri:callback,resource:policy.resource,scope:policy.runner.scopes.join(' '),state,code_challenge:challenge(verifier),code_challenge_method:'S256',prompt:'consent'});},
  complete:(code,flow)=>exchange({grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:flow.verifier},flow.subject),
  refresh:grant=>exchange({grant_type:'refresh_token',refresh_token:grant.refreshToken},grant.subject)
 };
}
export function createRunnerStore(path){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS grants(session_id TEXT PRIMARY KEY, subject TEXT NOT NULL, access_token TEXT NOT NULL, refresh_token TEXT NOT NULL, expires_at INTEGER NOT NULL, next_at INTEGER NOT NULL, status TEXT NOT NULL);`);
 const map=r=>r?{sessionId:r.session_id,subject:r.subject,accessToken:r.access_token,refreshToken:r.refresh_token,expiresAt:r.expires_at,nextAt:r.next_at,status:r.status}:null;
 return {
  save(g){db.prepare("INSERT INTO grants VALUES(?,?,?,?,?,?,'active') ON CONFLICT(session_id) DO UPDATE SET subject=excluded.subject,access_token=excluded.access_token,refresh_token=excluded.refresh_token,expires_at=excluded.expires_at,next_at=excluded.next_at,status='active'").run(g.sessionId,g.subject,g.accessToken,g.refreshToken,g.expiresAt,g.nextAt);},
  get(id){return map(db.prepare('SELECT * FROM grants WHERE session_id=?').get(id));},
  due(now){return map(db.prepare("SELECT * FROM grants WHERE status='active' AND next_at<=? ORDER BY next_at,session_id LIMIT 1").get(now));},
  delay(id,at){db.prepare("UPDATE grants SET next_at=? WHERE session_id=? AND status='active'").run(at,id);},
  retire(id,status){db.prepare("UPDATE grants SET status=?,access_token='',refresh_token='',expires_at=0 WHERE session_id=?").run(status,id);db.exec('PRAGMA wal_checkpoint(TRUNCATE)');},
  close(){db.close();}
 };
}
export function createRunnerService({policy,store,oauth,authenticateHub,call,now=Date.now}){
 const flows=new Map(),busy=new Set();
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
    const tokens=await oauth.complete(data.code,flow);
    const activated=await call(tokens.accessToken,'workforce_runner_activate',{sessionId:flow.sessionId,challenge:flow.challenge});
    if(activated?.isError||activated?.structuredContent?.activated!==true||activated.structuredContent.sessionId!==flow.sessionId)return respond(res,403,{error:'activation_denied'});
    store.save({...tokens,sessionId:flow.sessionId,subject:flow.subject,nextAt:now()});
    return respond(res,200,{sessionId:flow.sessionId});
   }finally{busy.delete(flow.sessionId);}
  }catch{return respond(res,403,{error:'delegation_unavailable'});}
 });
 server.requestTimeout=45000;server.headersTimeout=5000;
 let processing=false;
 async function runOnce(){
  if(processing)return;processing=true;
  try{
   let g=store.due(now());
   if(!g||busy.has(g.sessionId))return;
   busy.add(g.sessionId);
   try{
    if(g.expiresAt<=now()+60000){
     const rotated=await oauth.refresh(g);
     g={...g,...rotated};store.save(g);
    }
    const out=await call(g.accessToken,'workforce_runner_tick',{sessionId:g.sessionId});
    const value=out?.structuredContent;
    if(value?.status==='closed'||value?.status==='not_found'||value?.status==='not_authorised'){store.retire(g.sessionId,'closed');return;}
    if(!value||out.isError){store.delay(g.sessionId,now()+30000);return;}
    store.delay(g.sessionId,now()+Math.max(1000,Math.min(Number(value.nextDelayMs)||30000,300000)));
   }catch(e){if(e instanceof Reauthorise)store.retire(g.sessionId,'reauthorisation_required');else store.delay(g.sessionId,now()+30000);}
   finally{busy.delete(g.sessionId);}
  }finally{processing=false;}
 }
 return {server,runOnce};
}
export function createMcpCaller(policy,{fetcher=fetch}={}){
 return async(token,name,args)=>{
  const id=randomUUID();
  const res=await fetcher('http://127.0.0.1:18846/mcp',{method:'POST',headers:{host:new URL(policy.resource).host,authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}}),signal:AbortSignal.timeout(45000),redirect:'error'});
  if(res.status===401||res.status===403)throw new Reauthorise();
  if(!res.ok)throw Error('MCP unavailable');
  const payload=await res.json();
  if(payload.id!==id||!payload.result||payload.error)throw Error('MCP response invalid');
  return payload.result;
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const policy=readIdentityPolicy(),isCurrent=()=>currentIdentityPolicy(policy);
 if(!policy.runner||!process.env.STATE_DIRECTORY||process.env.LISTEN_PID!==String(process.pid)||process.env.LISTEN_FDS!=='1')throw Error('Managed session runner configuration required');
 const store=createRunnerStore(join(process.env.STATE_DIRECTORY,'grants.sqlite'));
 const oauth=createOAuth({policy,authenticate:createPocketIdAuthenticator({policy,isCurrent})});
 const runner=createRunnerService({policy,store,oauth,authenticateHub:createWorkforceHubAuthenticator({policy,isCurrent}),call:createMcpCaller(policy)});
 runner.server.listen({fd:3});
 const timer=setInterval(()=>runner.runOnce().catch(()=>{}),1000);
 for(const sig of ['SIGTERM','SIGINT'])process.once(sig,()=>{clearInterval(timer);runner.server.closeAllConnections();runner.server.close(()=>{store.close();process.exit(0);});});
 console.log('Codex delegated session runner ready');
}
