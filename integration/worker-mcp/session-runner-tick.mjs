// One member's explicitly delegated, accepted project session. No worker
// selection, cross-account capacity discovery or account substitution.
import {graphReasons} from './taskgraph-binding.mjs';
const waitingProject=new Set([...graphReasons,'native_project_unavailable','native_thread_busy','native_thread_unavailable','native_thread_advanced','native_thread_binding_mismatch']);
const terminal=new Set(['completed','failed','interrupted','cancelled']);
const uncertainStates=new Set(['checking','bound','creating','thread_created','submitting','reconciliation_required']);
const safeFailureStates=new Set(['taskgraph_revision_changed','account_mismatch','effective_scope_mismatch','ordinary_blocked','spend_control_blocked','usage_unknown','unknown','unavailable','no_authorised_binding']);
export function createSessionTick({now=Date.now,refreshMs=240000,blockedMs=300000}={}){
 return async function tick({session,readJobs,refresh,execute,observe,resume,finishJob,finishSession,markBlocked}){
  if(session.status!=='accepted')return {status:'closed',nextDelayMs:null};
  const jobs=readJobs();
  const current=jobs.find(j=>j.executionReceipt?.status==='accepted'&&j.executionReceipt?.turnId&&!terminal.has(j.executionReceipt.turnStatus));
  if(current){
   const observed=await observe(current);
   const value=observed?.structuredContent;
   if(value&&terminal.has(value.turnStatus)){
    finishJob(current,value.turnStatus==='completed'?'completed':'failed',typeof value.output==='string'&&value.output.trim()?value.output.slice(0,16000):'Native turn '+value.turnStatus+(value.failureCode?' ('+value.failureCode+')':''));
    return {status:'observed',nextDelayMs:1000};
   }
   if(value?.admission?.status==='blocked')return {status:'blocked',nextDelayMs:blockedMs};
   if(!value||observed.isError&&!value.turnStatus){markBlocked('native_observation_unavailable');return {status:'observation_unavailable',nextDelayMs:30000};}
   return {status:'running',nextDelayMs:30000};
  }
  // A terminal native receipt after a restart may still need a shared result.
  const terminalReceipt=jobs.find(j=>j.executionReceipt?.status==='accepted'&&j.executionReceipt?.turnId&&terminal.has(j.executionReceipt.turnStatus));
  if(terminalReceipt){
   const observed=await observe(terminalReceipt),v=observed?.structuredContent;
   if(v&&terminal.has(v.turnStatus)){finishJob(terminalReceipt,v.turnStatus==='completed'?'completed':'failed',typeof v.output==='string'&&v.output.trim()?v.output.slice(0,16000):'Native turn '+v.turnStatus+(v.failureCode?' ('+v.failureCode+')':''));return {status:'observed',nextDelayMs:1000};}
   return {status:'observation_unavailable',nextDelayMs:30000};
  }
  // Never replay an uncertain native effect, even after a process restart.
  const knownFailure=jobs.find(j=>j.executionReceipt&&!j.executionReceipt.turnId&&safeFailureStates.has(j.executionReceipt.status));
  if(knownFailure){
   finishJob(knownFailure,'failed','Native preflight stopped before turn submission ('+knownFailure.executionReceipt.status+').');
   return {status:'preflight_failed',nextDelayMs:1000};
  }
  const uncertain=jobs.find(j=>j.executionReceipt&&(uncertainStates.has(j.executionReceipt.status)||!['accepted','pending'].includes(j.executionReceipt.status)||j.executionReceipt.status==='accepted'&&!j.executionReceipt.turnId));
  const unresolved=uncertain??jobs.find(j=>j.dispatchIntent&&!j.executionReceipt);
  if(unresolved){
   const observed=await observe(unresolved),v=observed?.structuredContent;
   if(v?.turnId&&v.status==='accepted'){
    if(terminal.has(v.turnStatus))finishJob(unresolved,v.turnStatus==='completed'?'completed':'failed',typeof v.output==='string'&&v.output.trim()?v.output.slice(0,16000):'Native turn '+v.turnStatus);
    return {status:'native_receipt_recovered',nextDelayMs:1000};
   }
   markBlocked('native_reconciliation_required');return {status:'reconciliation_required',nextDelayMs:60000};
  }
  if(!jobs.length&&session.closing){finishSession();return {status:'closed',nextDelayMs:null};}
  const a=session.admission,age=a?.observedAt?now()-Date.parse(a.observedAt):Infinity;
  if(a?.status!=='available'||age>=refreshMs){
   if(a?.status==='blocked'&&age<blockedMs)return {status:'blocked',nextDelayMs:Math.max(1000,blockedMs-age)};
   if(a?.reason==='native_reconciliation_required')return {status:'reconciliation_required',nextDelayMs:60000};
   const refreshed=await refresh();
   if(refreshed?.structuredContent?.admission?.status!=='available')return {status:'blocked',nextDelayMs:blockedMs};
   // The next tick uses the newly persisted admission decision.
   return {status:'admitted',nextDelayMs:1000};
  }
  // A graph prerequisite blocks its job, not independent jobs in this session.
  const job=jobs.find(j=>!waitingProject.has(j.executionReceipt?.reason))??jobs[0];
  if(!job)return {status:'idle',nextDelayMs:30000};
  const out=job.executionReceipt?.status==='pending'?await resume(job):await execute(job);
  const value=out?.structuredContent;
  if(value?.admission?.status==='blocked')return {status:'blocked',nextDelayMs:blockedMs};
  if(value?.status==='taskgraph_revision_changed'&&!value.threadId&&!value.turnId){finishJob(job,'failed','TaskGraph revision changed before native submission. Review the current task before creating a new attempt.');return {status:value.status,nextDelayMs:1000};}
  if(value?.status==='pending'&&waitingProject.has(value.reason))return {status:value.reason,nextDelayMs:30000};
  if(!value||out.isError){markBlocked('native_dispatch_unavailable');return {status:'dispatch_unavailable',nextDelayMs:30000};}
  return {status:value.status,nextDelayMs:30000};
 };
}
