// Assignment admission is distinct from both inference routing and native ACLs.
// The host supplies authenticated actor/worker context and reads the canonical
// TaskGraph assignment; it never accepts a worker's own assertion of authority.
export function createAssignmentAdmission({readAssignment,readNativeAuthority,now=Date.now}) {
  return async function admit({assignmentId,workerId,operation,resource}) {
    const a=await readAssignment(assignmentId);
    if(!a||a.id!==assignmentId||a.status!=='in_progress'||!a.authorisingSubject||
       !Array.isArray(a.workers)||!a.workers.includes(workerId)||
       !Array.isArray(a.permissions)||!a.permissions.some(p=>p.operation===operation&&p.resource===resource)||
       !Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now()) throw Error('assignment authority denied');
    // Native resolver must confirm current sponsor's grant, not issue a new grant.
    const native=await readNativeAuthority({subject:a.authorisingSubject,resource,operation});
    if(!native||native.subject!==a.authorisingSubject||native.resource!==resource||
       native.operation!==operation||native.allowed!==true||
       !Number.isSafeInteger(native.uid)||native.uid<=0||
       !Number.isSafeInteger(native.gid)||native.gid<=0) throw Error('native authority denied');
    return Object.freeze({assignmentId,workerId,authorisingSubject:a.authorisingSubject,
      resource,operation,uid:native.uid,gid:native.gid,expiresAt:a.expiresAt});
  };
}
