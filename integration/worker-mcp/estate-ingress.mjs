import {operations} from './operations.mjs';
// Unprivileged gateway. It never opens a Codex control socket or an account
// home. The per-user broker re-verifies the original OAuth token independently.
import {createServer,request} from 'node:http';
import {createPocketIdAuthenticator} from './pocket-id-auth.mjs';
import {readIdentityPolicy,currentIdentityPolicy,memberForSubject,brokerSocket} from './identity-policy.mjs';
const policy=readIdentityPolicy();
const {resource,issuer,scopes}=policy;
const auth=createPocketIdAuthenticator({policy,isCurrent:()=>currentIdentityPolicy(policy)});
const context={resource,issuer,scopes};
const authority=new URL(resource);
const challenge='Bearer resource_metadata="'+new URL('/.well-known/oauth-protected-resource/mcp',resource).href+'", scope="'+scopes.join(' ')+'"';
const reply=(res,status,value,headers={})=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',...headers});res.end(JSON.stringify(value))};
const server=createServer(async(req,res)=>{
  try {
    if(req.headers.host!==authority.host&&req.headers.host!==authority.host+':443')return reply(res,404,{error:'not_found'});
    if(!currentIdentityPolicy(policy))return reply(res,503,{error:'identity_policy_reload_required'});
    if(['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp'].includes(req.url)) {
      if(req.method!=='GET')return reply(res,405,{error:'method_not_allowed'},{allow:'GET'});
      return reply(res,200,{...context,authorization_servers:[issuer],scopes_supported:scopes,bearer_methods_supported:['header'],issuer:undefined,scopes:undefined});
    }
    if(req.url!=='/mcp')return reply(res,404,{error:'not_found'});
    const raw=req.headers.authorization;
    if(req.headersDistinct.authorization?.length!==1||typeof raw!=='string'||!/^Bearer [A-Za-z0-9._~-]+$/.test(raw)||raw.length>16391)
      return reply(res,401,{error:'authentication_required'},{'www-authenticate':challenge});
    const caller=await auth(raw.slice(7),context);
    if(!caller)return reply(res,401,{error:'invalid_token'},{'www-authenticate':challenge});
    const member=memberForSubject(policy,caller.subject);
    const socketPath=member?brokerSocket(member):null;
    if(!socketPath)return reply(res,403,{error:'runtime_not_enrolled'});
    if(req.method!=='POST')return reply(res,405,{error:'method_not_allowed'},{allow:'POST'});
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>1024*1024)return reply(res,413,{error:'payload_too_large'});chunks.push(chunk)}
    const headers={authorization:raw,'content-type':req.headers['content-type']??'application/json',accept:req.headers.accept??'application/json, text/event-stream','content-length':size};
    if(typeof req.headers['mcp-protocol-version']==='string')headers['mcp-protocol-version']=req.headers['mcp-protocol-version'];
    const upstream=request({socketPath,path:'/mcp',method:'POST',headers,timeout:operations.upstreamTimeoutMs},r=>{
      const h={};
      for(const k of ['content-type','content-length','cache-control','www-authenticate','allow','mcp-protocol-version'])if(r.headers[k])h[k]=r.headers[k];
      res.writeHead(r.statusCode??502,h);r.pipe(res);
    });
    upstream.on('timeout',()=>upstream.destroy());
    upstream.on('error',()=>{if(!res.headersSent)reply(res,502,{error:'runtime_unavailable'});else res.destroy()});
    res.on('close',()=>upstream.destroy());
    upstream.end(Buffer.concat(chunks));
  }catch{if(!res.headersSent)reply(res,500,{error:'runtime_unavailable'});else res.destroy()}
});
server.requestTimeout=operations.requestTimeoutMs;
server.headersTimeout=operations.headersTimeoutMs;
server.listen(18846,'127.0.0.1',()=>console.log('Codex MCP listening on loopback 18846'));
