import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir,userInfo} from 'node:os';
import {createDirectMemberWork} from './member-work.mjs';
test('own native project context; unrelated project and traversal fail',async t=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'project-context-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 await mkdir(join(root,'feature'));await writeFile(join(root,'AGENTS.md'),'root instructions');await writeFile(join(root,'feature','AGENTS.md'),'feature instructions');
 const caller={subject:'member',issuer:'issuer'};
 let calls=0;
 const work=createDirectMemberWork({...caller,isCurrent:()=>true,store:{},withRpc:fn=>fn(async(method,args)=>{
   assert.equal(method,'project/read');calls++;return {project:{id:'p',roots:[{path:root}]}};
 })});
 const invoke=(args,c=caller)=>work.callTool(c,{name:'member_project_context',arguments:args});
 const good=await invoke({projectId:'p',path:'feature'});
 assert.equal(good.structuredContent.contextOutcome,'resolved');assert.equal(good.structuredContent.instructions.length,2);assert.equal(good.structuredContent.executionIdentity.uid,userInfo().uid);
 assert.equal((await invoke({projectId:'other'})).isError,true);
 assert.equal((await invoke({projectId:'p',path:'../other'})).isError,true);
 assert.equal((await invoke({projectId:'p'},{...caller,subject:'other'})).isError,true);assert.equal(calls,2);
});

test('canonical project references resolve only the selected member catalogue and refuse ambiguity',async t=>{
 const {resolveNativeProject}=await import('./native-worker.mjs');
 const root=await realpath(await mkdtemp(join(tmpdir(),'native-project-map-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 for(const folder of ['a','b','other']){
  await mkdir(join(root,folder,'.taskgraph'),{recursive:true});
  await writeFile(join(root,folder,'.taskgraph/project.json'),JSON.stringify({project:{id:folder==='other'?'other':'shared'}}));
 }
 const p=(id,folder)=>({id,roots:[{path:join(root,folder)}]});
 const a=p('jason-native','a'),b=p('chris-native','b'),other=p('unrelated','other');
 const rpc=projects=>async(method,args)=>{
  if(method==='project/list')return args.cursor?{data:projects.slice(1),nextCursor:null}:{data:projects.slice(0,1),nextCursor:projects.length>1?'next':null};
  if(method==='project/read')return {project:projects.find(x=>x.id===args.projectId)};
  throw Error(method);
 };
 assert.equal((await resolveNativeProject(rpc([other,a]),'taskgraph:shared')).project.id,a.id);
 assert.equal((await resolveNativeProject(rpc([other,b]),'taskgraph:shared')).project.id,b.id);
 await assert.rejects(resolveNativeProject(rpc([a,b]),'taskgraph:shared'),/ambiguous/);
 await assert.rejects(resolveNativeProject(rpc([other]),'taskgraph:shared'),/unavailable/);
 assert.equal((await resolveNativeProject(rpc([a,b]),b.id)).project.id,b.id);
});
