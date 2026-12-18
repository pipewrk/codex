// Collaboration-only browser interface. A Hub token is NOT a Codex resource
// token. This server cannot access any native worker or provider operation.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {createRemoteJWKSet,jwtVerify} from 'jose';
const hubClient='0d82b482-20fd-4e11-a893-c35c556c4baf';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const key=/^[A-Za-z0-9_-]{43}$/;
export function createWorkforceHubAuthenticator({policy,isCurrent,keys=createRemoteJWKSet(new URL('/.well-known/jwks.json',policy.issuer)),fetcher=fetch}){
 return async token=>{
  try{
   if(!isCurrent()||typeof token!=='string'||token.length>16384)return null;
   const {payload:p,protectedHeader:h}=await jwtVerify(token,keys,{issuer:policy.issuer,audience:hubClient,algorithms:['RS256'],requiredClaims:['sub','iat','exp','client_id'],clockTolerance:30});
   if(h.typ!=='at+jwt'||p.client_id!==hubClient||!Array.isArray(p.aud)||p.aud.length!==2||!p.aud.includes(policy.issuer)||!p.aud.includes(hubClient)||!policy.members.some(m=>m.subject===p.sub))return null;
   const scopes=typeof p.scope==='string'?p.scope.split(/\s+/):[];
   if(!['openid','profile','email','groups'].every(s=>scopes.includes(s)))return null;
   const response=await fetcher(new URL('/api/oidc/userinfo',policy.issuer),{headers:{authorization:'Bearer '+token,accept:'application/json'},signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!response.ok)return null;
   const u=await response.json();
   if(u.sub!==p.sub||!Array.isArray(u.groups)||!u.groups.some(g=>['estate-members','termix-admin'].includes(g))||!isCurrent())return null;
   return {issuer:policy.issuer,subject:p.sub};
  }catch{return null;}
 };
}
const result=(res,status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
async function body(req){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>24000)throw Error('too large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
export function createWorkforceBrowser({requests,authenticate,now=Date.now}){
 const challenges=new Map();
 const call=(caller,name,args={})=>requests.callTool(caller,{name,arguments:args});
 const server=createServer(async(req,res)=>{
  if(req.method!=='POST'||!['/inbox','/read','/decide','/runner-challenge'].includes(req.url))return result(res,404,{error:'not_found'});
  try{
   const input=await body(req),raw=req.headers.authorization;
   const caller=typeof raw==='string'&&raw.startsWith('Bearer ')?await authenticate(raw.slice(7)):null;
   if(!caller)return result(res,403,{error:'not_authorised'});
   for(const [k,c] of challenges)if(c.expiresAt<=now())challenges.delete(k);
   if(req.url==='/inbox'){
    const out=await call(caller,'workforce_inbox');return result(res,out.isError?403:200,out.structuredContent);
   }
   if(!uuid.test(input.requestId??''))return result(res,400,{error:'invalid_request'});
   if(req.url==='/runner-challenge'){
     const out=requests.createRunnerChallenge(caller,input.requestId);
     return result(res,out.isError?403:200,out.structuredContent);
   }
   if(req.url==='/read'){
    const out=await call(caller,'workforce_read',{requestId:input.requestId});
    if(out.isError)return result(res,404,{error:'not_found'});
    let view=out.structuredContent;
    if(view.kind==='session'){
      const session=await call(caller,'workforce_session_read',{sessionId:view.requestId});
      if(session.isError)return result(res,404,{error:'not_found'});
      view=session.structuredContent;
    }
    const members=await call(caller,'workforce_members');
    const own=members.structuredContent.members?.find(m=>m.isYou)?.username;
    if(view.kind==='session'&&view.status==='accepted'&&view.recipient===own)view={...view,canEnableRunner:true};
    if(view.status==='pending'&&view.recipient===own){
      if(challenges.size>=1024)return result(res,503,{error:'busy'});
      const challenge=randomBytes(32).toString('base64url');
      challenges.set(challenge,{issuer:caller.issuer,subject:caller.subject,requestId:view.requestId,briefDigest:view.briefDigest,expiresAt:now()+300000});
      return result(res,200,{...view,challenge});
    }
    return result(res,200,view);
   }
   if(!key.test(input.challenge??'')||!['accept','decline'].includes(input.decision))return result(res,400,{error:'invalid_request'});
   const c=challenges.get(input.challenge);
   if(!c||c.issuer!==caller.issuer||c.subject!==caller.subject||c.requestId!==input.requestId||c.briefDigest!==input.briefDigest)return result(res,403,{error:'invalid_decision'});
   challenges.delete(input.challenge);
   const out=requests.decideInBrowser(caller,{requestId:c.requestId,briefDigest:c.briefDigest,decision:input.decision});
   return result(res,out.isError?409:200,out.structuredContent);
  }catch{return result(res,403,{error:'request_rejected'});}
 });
 server.requestTimeout=25000;server.headersTimeout=5000;
 return server;
}
