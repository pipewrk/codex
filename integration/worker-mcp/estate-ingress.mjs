import {operations} from './operations.mjs';
// The ingress owns voluntary work-request receipts, not any inference identity.
// Existing native operations continue through the caller's own private broker.
import {join} from 'node:path';
import {createRecoveryIngress} from './session-recovery.mjs';
import {createWorkNotificationDrain} from './workforce-notification-drain.mjs';
import {createWorkerMcpHttp} from './http.mjs';
import {createPocketIdAuthenticator} from './pocket-id-auth.mjs';
import {createIdentityPolicyView,memberForSubject,brokerSocket} from './identity-policy.mjs';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {brokerTools,composeIngressTools} from './ingress-tools.mjs';
import {collaborationTransport} from './workforce-collaboration-ipc.mjs';
import {loadHostRoutes,createHostPins,hostAwareBroker} from './host-dispatch.mjs';
import {createWorkforceBrowser,createWorkforceHubAuthenticator} from './workforce-browser.mjs';
const {policy,isCurrent}=createIdentityPolicyView(),{resource,issuer,scopes}=policy;
const auth=createPocketIdAuthenticator({policy,isCurrent,reportUnavailable:true});
const authority=new URL(resource);
const local=createWorkforceRequests({databasePath:join(process.env.STATE_DIRECTORY,'work-requests.sqlite'),policy,isCurrent});
// Each installed host owns its own infrastructure identity and route projection.
// Atlas is the backward-compatible default; no remote identity policy is shared.
const localHostId=process.env.CODEX_INFRASTRUCTURE_ID??'atlas';
const pins=createHostPins(join(process.env.STATE_DIRECTORY,'host-pins.sqlite'));
const server=createWorkerMcpHttp({resource,issuer,scopes,authenticate:auth,maxRequestBytes:1024*1024,
 validateRequest:req=>{
   if(req.headers.host!==authority.host&&req.headers.host!==authority.host+':443')return {status:404,error:'not_found'};
   if(!isCurrent())return {status:503,error:'identity_policy_reload_required'};
 },
 prepareTools:(caller,token)=>{
   const member=memberForSubject(policy,caller.subject);
   if(!member)return null;
   let routes;
   try{routes=loadHostRoutes(policy,undefined,{localHostId})}catch{routes=null}
   return composeIngressTools(local,{...hostAwareBroker({caller,token,member,atlas:brokerTools({socketPath:brokerSocket(member),token}),routes,pins,localHostId}),
    collaborate:(recipient,envelope)=>{
     const target=memberForSubject(policy,recipient);
     if(!target||!isCurrent()||caller.runner)throw Error('collaboration unavailable');
     return collaborationTransport({socketPath:brokerSocket(target),token})(envelope);
    }});
 }});
server.requestTimeout=operations.requestTimeoutMs;
server.headersTimeout=operations.headersTimeoutMs;
if(process.env.LISTEN_FDS){
 if(process.env.LISTEN_PID!==String(process.pid)||!['1','2'].includes(process.env.LISTEN_FDS))throw Error('Invalid workforce socket activation');
 const names=(process.env.LISTEN_FDNAMES??'').split(':');
 if(process.env.LISTEN_FDS==='1')createWorkforceBrowser({requests:local,authenticate:createWorkforceHubAuthenticator({policy,isCurrent})}).listen({fd:3});
 else{
  if(names.length!==2||!names.includes('atlas-workforce-hub')||!names.includes('atlas-codex-recovery'))throw Error('Invalid workforce socket names');
  createWorkforceBrowser({requests:local,authenticate:createWorkforceHubAuthenticator({policy,isCurrent})}).listen({fd:3+names.indexOf('atlas-workforce-hub')});
  createRecoveryIngress(local.recordGrantFailure).listen({fd:3+names.indexOf('atlas-codex-recovery')});
 }
}
const drainNotifications=createWorkNotificationDrain(local,{hostId:localHostId,
 onStatus:status=>console.log(JSON.stringify({operation:'workforce_events_publisher',status}))
});
if(drainNotifications)setInterval(()=>drainNotifications().catch(()=>{}),1000).unref();
server.listen(18846,'127.0.0.1',()=>console.log('Codex MCP listening on loopback 18846'));
