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
