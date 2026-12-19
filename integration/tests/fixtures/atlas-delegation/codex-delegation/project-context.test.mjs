import test from 'node:test';
import assert from 'node:assert/strict';
import {parseProjectPolicy,createProjectContextResolver} from './project-context.mjs';
const issuer='https://id.fixture.invalid',subject='owner',workerId='worker';
const source={schemaVersion:2,projects:[{project:'example',resource:'checkout',host:'atlas',projectId:'native-example',permissions:':read-only',operations:['engineering:read']}]};
const caller={issuer,subject,workerId},request={assignmentId:'task',project:'example',operation:'engineering:read'};
function fixture(){
  let p=parseProjectPolicy(JSON.stringify(source));
  const a={id:'task',status:'in_progress',authorisingIssuer:issuer,authorisingSubject:subject,project:'example',revision:'a1',workers:[workerId],permissions:[{resource:'checkout',operation:request.operation}],expiresAt:2000};
  const project={id:'native-example',roots:[{path:'/srv/example'},{path:'/srv/dependency'}]};
  const n={issuer,subject,project:'example',resource:'checkout',operation:request.operation,allowed:true,uid:1001,gid:1001,host:'atlas',projectId:project.id,runtimeWorkspaceRoots:project.roots.map(r=>r.path),permissions:':read-only',revision:'n1'};
  let wrongPath;
  const resolve=createProjectContextResolver({now:()=>1000,readPolicy:async()=>p,readAssignment:async()=>a,
    readProject:async()=>({project}),readNativeAuthority:async()=>n,resolvePath:async v=>wrongPath??v,statPath:async()=>({isDirectory:()=>true})});
  return {resolve,a,n,project,changePath:v=>wrongPath=v,changePolicy:v=>p=parseProjectPolicy(JSON.stringify(v))};
}
test('native project identity and ordered roots intersect assignment and native authority',async()=>{
  const f=fixture(),v=await f.resolve(caller,request);
  assert.equal(v.projectId,'native-example');assert.equal(v.cwd,'/srv/example');assert.equal(v.uid,1001);
  assert.deepEqual(v.runtimeWorkspaceRoots,['/srv/example','/srv/dependency']);assert.equal(v.permissions,':read-only');
  assert.equal(v.assignmentRevision,'a1');assert.equal(v.nativeRevision,'n1');assert.match(v.policyRevision,/^[a-f0-9]{64}$/);
  assert.match(v.projectRevision,/^[a-f0-9]{64}$/);assert.ok(Object.isFrozen(v.runtimeWorkspaceRoots));
});
test('caller cannot choose native project, roots, permissions, UID or foreign operations',async()=>{
  const f=fixture();
  for(const change of [{cwd:'/root'},{uid:0},{projectId:'foreign'},{runtimeWorkspaceRoots:['/root']},{permissions:':workspace'},{operation:'host.shell'},{project:'foreign'}])
    await assert.rejects(f.resolve(caller,{...request,...change}));
  await assert.rejects(f.resolve({...caller,subject:'other'},request));
  await assert.rejects(f.resolve({...caller,issuer:'https://foreign.invalid'},request));
});
test('native project, root, profile and authority mismatches fail closed',async()=>{
  const f=fixture();f.changePath('/srv/other');await assert.rejects(f.resolve(caller,request));f.changePath(undefined);
  for(const [key,value] of [['projectId','foreign'],['runtimeWorkspaceRoots',['/srv/example']],['uid',0],['permissions',':workspace'],['host','other'],['allowed',false]]){
    const previous=f.n[key];f.n[key]=value;await assert.rejects(f.resolve(caller,request));f.n[key]=previous;
  }
  f.a.expiresAt=999;await assert.rejects(f.resolve(caller,request));
});
test('changing native project roots requires exact renewed native authority',async()=>{
  const f=fixture(),before=await f.resolve(caller,request);
  f.project.roots.push({path:'/srv/new'});
  await assert.rejects(f.resolve(caller,request));
  f.n.runtimeWorkspaceRoots.push('/srv/new');const after=await f.resolve(caller,request);
  assert.notEqual(before.projectRevision,after.projectRevision);assert.equal(before.policyRevision,after.policyRevision);
});
test('reject obsolete policy, duplicate project, caller paths and unknown permission fields',()=>{
  assert.throws(()=>parseProjectPolicy(JSON.stringify({...source,schemaVersion:1})));
  for(const change of [{root:'/srv/example'},{permissions:'bad profile'},{operations:['engineering:read','engineering:read']},{uid:0}])
    assert.throws(()=>parseProjectPolicy(JSON.stringify({...source,projects:[{...source.projects[0],...change}]})));
  assert.throws(()=>parseProjectPolicy(JSON.stringify({...source,projects:[...source.projects,...source.projects]})));
});
test('invalid or duplicate native root paths rejected',async()=>{
  const f=fixture();
  for(const path of ['/','/srv/../root','relative','/srv/example']){
    f.project.roots.push({path});await assert.rejects(f.resolve(caller,request));f.project.roots.pop();
  }
});
