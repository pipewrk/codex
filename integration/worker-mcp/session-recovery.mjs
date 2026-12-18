// Recovery never changes the selected native owner or project. A capacity
// denial is not an authorisation failure. An uncertain effect is not a retry.
import {createServer,request} from 'node:http';
const capacity=new Set(['ordinary_blocked','spend_control_blocked','usageLimitExceeded','sessionBudgetExceeded','apiKeySpendLimitExceeded','projectSpendLimitExceeded','organizationSpendLimitExceeded','gatewaySpendLimitExceeded','rateLimitExceeded']);
const scope=new Set(['account_mismatch','effective_scope_mismatch','native_project_or_owner_unavailable']);
export function recoveryFor({status,admission,grantFailure,runnerEnabled,runnerLastSeen,closing},now=Date.now()){
 if(status==='pending')return {state:'awaiting_recipient_decision',action:'await_decision'};
 if(status!=='accepted')return {state:'closed',action:'none'};
 const reason=admission?.reason;
 if(grantFailure)return {state:'reauthorisation_required',action:'recipient_authorises_existing_session',recipientActionRequired:true,incidentId:grantFailure.activation_id,reason:grantFailure.reason};
 if(reason==='native_reconciliation_required'||reason==='native_observation_unavailable'||reason==='native_dispatch_unavailable')
  return {state:'reconciliation_required',action:'reconcile_original_native_receipt',reason};
 if(capacity.has(reason))return {state:'capacity_blocked',action:'await_original_worker_availability',reason};
 if(scope.has(reason))return {state:'binding_review_required',action:'recipient_reviews_original_project_and_identity',reason};
 if(runnerEnabled&&runnerLastSeen!=null&&now-runnerLastSeen>120000&&['available','stale'].includes(admission?.status))
  return {state:'runner_unreachable',action:'inspect_or_restore_existing_runner',reason:'heartbeat_stale'};
 if(admission?.status!=='available')return {state:'admission_required',action:runnerEnabled?'await_same_worker_admission':'recipient_refreshes_admission',reason};
 return {state:closing?'draining':'ready',action:closing?'await_session_completion':'continue'};
}
export function createRecoveryIngress(record){
 const server=createServer(async(req,res)=>{
  const reply=(status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
  if(req.method!=='POST'||req.url!=='/grant-failure')return reply(404,{status:'not_found'});
  try{
   let n=0;const chunks=[];
   for await(const c of req){n+=c.length;if(n>4096)throw Error('too large');chunks.push(c)}
   const data=JSON.parse(Buffer.concat(chunks).toString());
   const out=record(data);
   return reply(out.accepted?202:out.obsolete?200:400,out);
  }catch{return reply(400,{status:'rejected'})}
 });
 server.requestTimeout=10000;server.headersTimeout=3000;return server;
}
export function reportGrantFailure(event,{socketPath='/run/atlas-codex-recovery.sock'}={}){
 return new Promise(resolve=>{
  const body=JSON.stringify(event);
  const req=request({socketPath,method:'POST',path:'/grant-failure',headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)},signal:AbortSignal.timeout(5000)},res=>{
   res.resume();res.on('end',()=>resolve(res.statusCode===202||res.statusCode===200));res.on('error',()=>resolve(false));res.on('aborted',()=>resolve(false));
  });req.on('error',()=>resolve(false));req.end(body);
 });
}
