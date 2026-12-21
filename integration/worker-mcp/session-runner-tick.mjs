// One member's explicitly delegated, accepted project session. No worker
// selection, cross-account capacity discovery or account substitution.
import {graphReasons} from './taskgraph-binding.mjs';
const waitingProject=new Set([...graphReasons,'native_project_unavailable','native_thread_busy','native_thread_unavailable','native_thread_advanced','native_thread_binding_mismatch']);
const terminal=new Set(['completed','failed','interrupted','cancelled']);
const uncertainStates=new Set(['checking','bound','creating','thread_created','submitting','reconciliation_required']);
const safeFailureStates=new Set(['taskgraph_revision_changed','account_mismatch','effective_scope_mismatch','ordinary_blocked','spend_control_blocked','no_authorised_binding']);
export function createSessionTick({now=Date.now,refreshMs=240000,blockedMs=300000}={}){
 const cursors=new Map();
 const terminalReport=(j,v,finish)=>finish(j,v.turnStatus==='completed'?'completed':'failed',typeof v.output==='string'&&v.output.trim()?v.output.slice(0,16000):'Native turn '+v.turnStatus+(v.failureCode?' ('+v.failureCode+')':''));
 return async function tick({session,readJobs,refresh,execute,observe,resume,finishJob,finishSession,markBlocked}){
  if(session.status!=='accepted'){cursors.delete(session.requestId);return {status:'closed',nextDelayMs:null};}
  const jobs=readJobs();
  const unresolved=j=>j.executionReceipt&&(uncertainStates.has(j.executionReceipt.status)||!['accepted','pending'].includes(j.executionReceipt.status)||j.executionReceipt.status==='accepted'&&!j.executionReceipt.turnId)||j.dispatchIntent&&!j.executionReceipt;
  const candidate=j=>j.executionReceipt?.status==='pending'||!j.executionReceipt&&!j.dispatchIntent;
  const knownFailure=jobs.find(j=>j.executionReceipt&&!j.executionReceipt.turnId&&safeFailureStates.has(j.executionReceipt.status));
  if(knownFailure){
   finishJob(knownFailure,'failed','Native preflight stopped before turn submission ('+knownFailure.executionReceipt.status+').');
   return {status:'preflight_failed',nextDelayMs:1000};
  }
  // Reconcile one retained effect per tick, fairly across active and
  // uncertain jobs. Never replay it; do not let its observation monopolise
  // unrelated dispatch. A proven pending receipt is safe to resume even
  // if a TaskGraph claim records the previous dispatch intent.
  const retained=jobs.filter(j=>!candidate(j)&&(j.executionReceipt?.turnId||unresolved(j)));
  let observation=null;
  if(retained.length){
   const last=cursors.get(session.requestId),index=retained.findIndex(j=>j.requestId===last);
   const current=retained[(index+1)%retained.length];
   cursors.set(session.requestId,current.requestId);
   const observed=await observe(current),v=observed?.structuredContent;
   if(v&&terminal.has(v.turnStatus)){
    terminalReport(current,v,finishJob);
    observation={status:'observed',nextDelayMs:1000};
   }else if(v?.admission?.status==='blocked')return {status:'blocked',nextDelayMs:blockedMs};
   else if(unresolved(current)){
    observation={status:v?.turnId&&v.status==='accepted'?'native_receipt_recovered':'reconciliation_required',nextDelayMs:30000};
   }else observation={status:!v||observed.isError&&!v.turnStatus?'observation_unavailable':'running',nextDelayMs:30000};
  }else cursors.delete(session.requestId);
  if(!jobs.length&&session.closing){finishSession();return {status:'closed',nextDelayMs:null};}
  const eligible=jobs.filter(candidate);
  if(!eligible.length)return observation??{status:'idle',nextDelayMs:30000};
  const a=session.admission,age=a?.observedAt?now()-Date.parse(a.observedAt):Infinity;
  if(a?.status!=='available'||age>=refreshMs){
   if(a?.status==='blocked'&&age<blockedMs)return {status:'blocked',nextDelayMs:Math.max(1000,blockedMs-age)};
   const refreshed=await refresh();
   if(refreshed?.structuredContent?.admission?.status!=='available')return {status:'blocked',nextDelayMs:blockedMs};
   return {status:'admitted',nextDelayMs:1000};
  }
  const job=eligible.find(j=>!waitingProject.has(j.executionReceipt?.reason))??eligible[0];
  const out=job.executionReceipt?.status==='pending'?await resume(job):await execute(job);
  const value=out?.structuredContent;
  if(value?.admission?.status==='blocked')return {status:'blocked',nextDelayMs:blockedMs};
  if(value?.status==='taskgraph_revision_changed'&&!value.threadId&&!value.turnId){finishJob(job,'failed','TaskGraph revision changed before native submission. Review the current task before creating a new attempt.');return {status:value.status,nextDelayMs:1000};}
  if(value?.status==='pending'&&waitingProject.has(value.reason))return {status:value.reason,nextDelayMs:30000};
  if(!value||out.isError)return {status:'dispatch_unavailable',nextDelayMs:30000};
  return {status:value.status,nextDelayMs:30000};
 };
}
