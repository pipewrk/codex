import test from 'node:test';
import assert from 'node:assert/strict';
import {createAssignmentAdmission} from './assignment.mjs';
function fixture(){
  const a={id:'qa-1',status:'in_progress',authorisingSubject:'chris-fixture',
    workers:['worker-a','worker-b'],permissions:[{resource:'qa-fixture',operation:'test.write'}],expiresAt:2000};
  const n={subject:a.authorisingSubject,resource:'qa-fixture',operation:'test.write',allowed:true,uid:1001,gid:1001};
  const admit=createAssignmentAdmission({readAssignment:async()=>a,readNativeAuthority:async()=>n,now:()=>1000});
  const run=(workerId,extra={})=>admit({assignmentId:a.id,workerId,resource:'qa-fixture',operation:'test.write',...extra});
  return {a,n,run};
}
test('independent workers use the same assignment grant and native UID after handover',async()=>{
  const f=fixture();
  const one=await f.run('worker-a',{inferenceIdentity:'synthetic-provider-a'});
  f.a.workers=['worker-b'];
  const two=await f.run('worker-b',{inferenceIdentity:'synthetic-provider-b'});
  assert.deepEqual({...one,workerId:'worker-b'},two);
  await assert.rejects(f.run('worker-a'),/assignment authority/);
});
test('the assignment cannot confer unassigned resource, operation, worker or native authority',async()=>{
  const f=fixture();
  for(const [worker,extra] of [['worker-x',{}],['worker-a',{resource:'production'}],['worker-a',{operation:'root'}]])await assert.rejects(f.run(worker,extra),/assignment authority/);
  f.n.allowed=false;await assert.rejects(f.run('worker-a'),/native authority/);
});
test('caller cannot substitute a founder UID; native resolver must match exact sponsor and resource',async()=>{
  const f=fixture();
  const a=await f.run('worker-a',{uid:0,authorisingSubject:'founder'});
  assert.equal(a.uid,1001);assert.equal(a.authorisingSubject,'chris-fixture');
  f.n.subject='founder';await assert.rejects(f.run('worker-a'),/native authority/);
});
test('closed or expired assignment cannot be resumed under an old grant',async()=>{
  const f=fixture();f.a.status='done';await assert.rejects(f.run('worker-b'),/assignment authority/);
  f.a.status='in_progress';f.a.expiresAt=1000;await assert.rejects(f.run('worker-b'),/assignment authority/);
});
