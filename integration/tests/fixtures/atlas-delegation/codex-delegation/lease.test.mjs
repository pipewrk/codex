import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionDelegation} from './lease.mjs';

function fixture(runtimeWorkspaceRoots) {
  let time = 1000;
  const binding = {leaseId:'L1',assignmentId:'task1',threadId:'thread1',actor:'operator-b',project:'fixture',operation:'fixture.read'};
  let approval = {...binding,approvedBy:'owner-a',status:'approved',expiresAt:2000};
  const calls=[],stopped=[];
  const adapter = createExecutionDelegation({
    resolveApprovedLease:async id => id === approval?.leaseId ? approval : null,
    provision:async ({environmentId})=>({environmentId,url:'ws://127.0.0.1:12345',token:'x'.repeat(32),cwd:'/fixture',runtimeWorkspaceRoots}),
    stop:async executor=>{stopped.push(executor?.environmentId);},
    rpc:async (method,params)=>{calls.push({method,params});},
    now:()=>time,
  });
  return {adapter,binding,calls,stopped,change:patch=>{approval={...approval,...patch}},advance:n=>{time=n}};
}
test('approved assignment registers one local executor and returns no credential',async()=>{
  const f=fixture(), result=await f.adapter.acquire(f.binding);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].method,'environment/add');
  assert.equal(result.environmentId,f.calls[0].params.environmentId);
  assert.equal(Object.hasOwn(result,'token'),false);assert.equal(Object.hasOwn(result,'authBearerToken'),false);
  assert.deepEqual(await f.adapter.select(f.binding),{environmentId:result.environmentId,cwd:'/fixture',runtimeWorkspaceRoots:['/fixture']});
  await f.adapter.revoke(f.binding.leaseId);assert.equal(f.stopped.length,1);
});
for (const [field,value] of Object.entries({actor:'other',threadId:'other',assignmentId:'other',project:'RTA',operation:'shell',leaseId:'unknown'})) {
  test('reject mismatched '+field,async()=>{const f=fixture();await assert.rejects(f.adapter.acquire({...f.binding,[field]:value}));assert.equal(f.calls.length,0);});
}
test('denied or expired grant never provisions',async()=>{
  const f=fixture();f.change({status:'denied'});await assert.rejects(f.adapter.acquire(f.binding));f.change({status:'approved',expiresAt:1000});await assert.rejects(f.adapter.acquire(f.binding));assert.equal(f.calls.length,0);
});
test('expired and revoked authority tears down executor',async()=>{
  const f=fixture();await f.adapter.acquire(f.binding);f.advance(2000);await f.adapter.sweep();assert.equal(f.stopped.length,1);await assert.rejects(f.adapter.select(f.binding));
});
test('duplicate acquisition rejected and revoked authority cannot be selected',async()=>{
  const f=fixture();await f.adapter.acquire(f.binding);await assert.rejects(f.adapter.acquire(f.binding));await f.adapter.revoke(f.binding.leaseId);await assert.rejects(f.adapter.select(f.binding));
});
test('native approval withdrawal revokes an active lease',async()=>{
  const f=fixture();await f.adapter.acquire(f.binding);f.change({status:'revoked'});await assert.rejects(f.adapter.select(f.binding));assert.equal(f.stopped.length,1);
});

test('revocation during provisioning stops the resulting executor and rejects replay',async()=>{
  let finish,started;
  const ready=new Promise(r=>{started=r});
  const binding={leaseId:'race',assignmentId:'task',threadId:'thread',actor:'operator',project:'fixture',operation:'fixture.read'};
  const grant={...binding,approvedBy:'owner',status:'approved',expiresAt:2000};
  let stopCount=0,rpcCount=0;
  const adapter=createExecutionDelegation({resolveApprovedLease:async()=>grant,now:()=>1000,
    provision:({environmentId})=>new Promise(r=>{finish=()=>r({environmentId,url:'ws://127.0.0.1:12345',token:'x'.repeat(32),cwd:'/fixture'});started();}),
    stop:async e=>{assert.ok(e);stopCount++;},rpc:async()=>{rpcCount++;}});
  const acquisition=adapter.acquire(binding);
  await ready;
  const revoked=adapter.revoke(binding.leaseId);
  finish();
  await assert.rejects(acquisition);
  assert.equal(await revoked,true);
  assert.equal(stopCount,1);assert.equal(rpcCount,0);
  await assert.rejects(adapter.acquire(binding));
});

test('native environment selection preserves multiple authorised workspace roots',async()=>{
  const roots=['/fixture','/dependency'],f=fixture(roots);
  const result=await f.adapter.acquire(f.binding);
  assert.deepEqual(result.runtimeWorkspaceRoots,roots);
  assert.deepEqual((await f.adapter.select(f.binding)).runtimeWorkspaceRoots,roots);
  await f.adapter.revoke(f.binding.leaseId);
});
test('invalid native executor root lists do not reach registration',async()=>{
  for(const roots of [[],['/dependency'],['/fixture','/fixture'],['/fixture','/'],['/fixture','../foreign']]){
    const f=fixture(roots);
    await assert.rejects(f.adapter.acquire(f.binding));assert.equal(f.calls.length,0);
  }
});
