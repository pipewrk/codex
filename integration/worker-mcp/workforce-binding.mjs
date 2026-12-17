// Resolve an explicitly assigned, independently authorised workforce member.
// This is not an allocation policy or a grant issuer. The authority owns the
// assignment and the worker owns admission, credentials and execution.
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128;
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const validGrant=(g,c,r,now)=>g&&g.issuer===c.issuer&&g.subject===c.subject&&g.projectId===r.projectId&&g.requestId===r.requestId&&digest(r.briefDigest)&&g.briefDigest===r.briefDigest&&id(g.workerId)&&g.workerId!=='member-own'&&id(g.revision)&&typeof g.ownerRef==='string'&&g.ownerRef.length>0&&g.ownerRef.length<=256&&Number.isSafeInteger(g.expiresAt)&&g.expiresAt>now;
export function createWorkforceBindingResolver({claimAssignment,readAssignment,resolveWorker,now=Date.now}){
  return async(caller,request)=>{
    if(!caller?.issuer||!caller.subject||!id(request?.projectId)||!id(request?.requestId)||!digest(request?.briefDigest))return null;
    const initial=request.operation==='place';
    if(initial?request.binding!==null:!['commission','result'].includes(request.operation)||!request.binding)return null;
    // Claim a pre-authorised assignment to its specified worker atomically.
    // Neither the caller nor this resolver chooses an inference account.
    const g=initial?await claimAssignment(caller,request):await readAssignment(caller,request);
    if(!validGrant(g,caller,request,now()))return null;
    if(!initial&&(request.binding.id!==g.workerId||request.binding.revision!==g.revision||request.binding.ownerRef!==g.ownerRef))return null;
    const target=await resolveWorker(g,request.operation);
    if(!target||target.workerId!==g.workerId||target.ownerRef!==g.ownerRef||target.assignmentScoped!==true||typeof target.worker?.execute!=='function'||typeof target.worker?.result!=='function')return null;
    // Resolve only an existing accepted assignment, not an inferred worker.
    // Re-observe canonical authority after asynchronous runtime resolution.
    const current=await readAssignment(caller,request);
    if(!validGrant(current,caller,request,now())||
       ['workerId','ownerRef','revision','briefDigest','expiresAt'].some(k=>current[k]!==g[k]))return null;
    return {id:g.workerId,revision:g.revision,ownerRef:g.ownerRef,worker:target.worker};
  };
}
