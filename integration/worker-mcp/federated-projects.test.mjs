import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,chmod,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createFederatedProjects,repositoryRef,listNativeProjects} from './federated-projects.mjs';
import {createNativeWorker,readProjectKey} from './native-worker.mjs';
import {parseIdentityPolicy,createIdentityPolicyView,memberForUser,memberForSubject} from './identity-policy.mjs';

const base={schemaVersion:1,issuer:'https://id.fixture.invalid',resource:'https://codex.fixture.invalid/mcp',
 permission:'urn:fixture:codex',requiredGroup:'estate-admin',clients:['https://client.fixture.invalid/client.json'],
 members:[{username:'first',uid:1001,subject:'one'},{username:'second',uid:1002,subject:'two'}]};
test('canonical membership changes are consumed without interrupting other account bindings',()=>{
 let source=base;
 const view=createIdentityPolicyView({read:()=>parseIdentityPolicy(JSON.stringify(source))});
 assert.equal(memberForSubject(view.policy,'two').username,'second');
 source={...base,members:[base.members[0],{username:'third',uid:1003,subject:'three'}]};
 assert.equal(view.isCurrent(),true);
 assert.equal(memberForSubject(view.policy,'two'),undefined);
 assert.equal(memberForUser(view.policy,{username:'first',uid:1001}).subject,'one');
 assert.equal(memberForSubject(view.policy,'three').username,'third');
 source={...source,members:[{username:'first',uid:1004,subject:'one'}]};
 assert.equal(memberForUser(view.policy,{username:'first',uid:1001}),undefined);
 source={...source,resource:'https://foreign.fixture.invalid/mcp'};
 assert.equal(view.isCurrent(),false);
 assert.deepEqual(view.policy.members,[]);
});
test('membership projection has no account-count quota',()=>{
 const members=Array.from({length:140},(_,i)=>({username:'user'+i,uid:1000+i,subject:'member-'+i}));
 assert.equal(parseIdentityPolicy(JSON.stringify({...base,members})).members.length,140);
});

async function fixture(t){
 const directory=await realpath(await mkdtemp(join(tmpdir(),'federated-projects-')));
 t.after(async()=>{await chmod(join(directory,'repository'),0o700).catch(()=>{});await rm(directory,{recursive:true,force:true})});
 const root=join(directory,'repository');
 await mkdir(join(root,'.git'),{recursive:true});
 await writeFile(join(root,'AGENTS.md'),'Use the existing native owner.');
 const projects=[],calls=[];
 const rpc=async(method,args)=>{
  calls.push({method,args});
  if(method==='project/list')return {data:projects,nextCursor:null};
  if(method==='project/read')return {project:projects.find(p=>p.id===args.projectId)};
  if(method==='project/create'){
   let project=projects.find(p=>p.key===args.idempotencyKey);
   if(!project){project={id:'native-'+projects.length,name:args.name,roots:args.roots,key:args.idempotencyKey};projects.push(project);}
   return {project};
  }
  throw Error('unexpected '+method);
 };
 const options={readPolicy:()=>({roots:[root],workspaceRoot:null}),ownRepositories:join(directory,'own'),readKey:readProjectKey};
 return {directory,root,projects,calls,rpc,options,federation:createFederatedProjects(options)};
}
test('available repository and governing context require no native registration or TaskGraph manifest',async t=>{
 const f=await fixture(t);
 const worker=createNativeWorker({federation:f.federation,withRpc:fn=>fn(f.rpc)});
 const listed=await worker.listProjects();
 assert.equal(listed.projects.length,1);
 assert.equal(listed.projects[0].projectId,repositoryRef(f.root));
 assert.equal(listed.projects[0].registered,false);
 const context=await worker.readProjectContext({projectId:repositoryRef(f.root)});
 assert.equal(context.nativeProjectId,null);
 assert.equal(context.contextOutcome,'resolved');
 assert.equal(context.root,f.root);
 assert.equal(f.calls.filter(x=>x.method==='project/create').length,0);
});
test('accepted work creates and reuses one exact native project, preserving other projects',async t=>{
 const f=await fixture(t);
 const other={id:'existing-other',name:'Other',roots:[{path:join(f.directory,'other')}]};
 f.projects.push(other);
 const resolve=register=>f.federation.resolve(f.rpc,repositoryRef(f.root),{register,resolveNative:()=>{throw Error('not native')}});
 const first=await resolve(true),second=await resolve(true);
 assert.equal(first.project.id,second.project.id);
 assert.deepEqual(first.roots,[f.root]);
 assert.equal(f.calls.filter(x=>x.method==='project/create').length,1);
 assert.equal(f.projects[0],other);
 const listed=await f.federation.list(f.rpc);
 assert.equal(listed.projects.filter(p=>p.repositoryRef===repositoryRef(f.root)).length,1);
});
test('native rights remain authoritative before and after registration; private paths do not become visible',async t=>{
 const f=await fixture(t);
 await chmod(f.root,0);
 t.after(()=>chmod(f.root,0o700).catch(()=>{}));
 assert.deepEqual(await f.federation.available(),[]);
 await assert.rejects(f.federation.resolve(f.rpc,repositoryRef(f.root),{register:true}),/unavailable/);
 assert.equal(f.calls.filter(x=>x.method==='project/create').length,0);
});
test('authority withdrawal during native project creation prevents execution',async t=>{
 const f=await fixture(t);
 let admitted=true;
 const federation=createFederatedProjects({...f.options,inspect:async path=>admitted&&path===f.root?{root:f.root,writable:true}:null});
 const rpc=async(method,args)=>{const out=await f.rpc(method,args);if(method==='project/create')admitted=false;return out};
 await assert.rejects(federation.resolve(rpc,repositoryRef(f.root),{register:true}),/unavailable|authority changed/);
 assert.equal(f.calls.some(x=>x.method==='thread/start'||x.method==='turn/start'),false);
});
test('canonical TaskGraph reference can select an accessible unregistered repository',async t=>{
 const f=await fixture(t);
 await mkdir(join(f.root,'.taskgraph'));
 await writeFile(join(f.root,'.taskgraph/project.json'),JSON.stringify({project:{id:'example'}}));
 const worker=createNativeWorker({federation:f.federation,withRpc:fn=>fn(f.rpc)});
 const context=await worker.readProjectContext({projectId:'taskgraph:example'});
 assert.equal(context.root,f.root);
 assert.equal(context.nativeProjectId,null);
});
test('pagination has no project-count quota and detects a looping native cursor',async()=>{
 let page=0;
 const projects=await listNativeProjects(async()=>({data:[{id:String(page)}],nextCursor:++page<105?String(page):null}));
 assert.equal(projects.length,105);
 await assert.rejects(listNativeProjects(async()=>({data:[],nextCursor:'loop'})),/pagination loop/);
});

test('repository discovery and instructions remain available before the native runtime is connected',async t=>{
 const f=await fixture(t);
 const worker=createNativeWorker({federation:f.federation,withRpc:async()=>{throw Error('native runtime unavailable')}});
 const listing=await worker.listProjects();
 assert.equal(listing.nativeProjects,'unavailable');
 assert.equal(listing.projects[0].projectId,repositoryRef(f.root));
 const context=await worker.readProjectContext({projectId:repositoryRef(f.root)});
 assert.equal(context.contextOutcome,'resolved');assert.equal(context.nativeProjectId,null);
 assert.equal(f.calls.length,0);
});
