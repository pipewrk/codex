import test from 'node:test';
import assert from 'node:assert/strict';
import {openNativeCodex} from './codex-thread.mjs';

const threadId='01a2bda1-f24d-74f1-b808-171719df17c3';
function fixture(){
 const calls=[];
 let status='idle',scopedAccountId='owner-1',valid=true;
 const rpc=async(method,args)=>{
  calls.push({method,args});
  if(method==='account/read')return {account:{type:'chatgpt'},userId:'owner'};
  if(method==='account/rateLimits/read'){
   if(args.threadId&&status==='notLoaded')throw Error('thread not found: '+args.threadId);
   return {accountId:args.threadId?scopedAccountId:'owner-1'};
  }
  if(method==='thread/read')return {thread:{id:args.threadId,status:{type:status},source:'vscode',ephemeral:false,projectId:null}};
  if(method==='thread/resume'){status='idle';return {thread:{id:args.threadId}}}
  throw Error('unexpected method: '+method);
 };
 const make=()=>openNativeCodex({withRpc:async fn=>fn(rpc),assertCurrent:async()=>{if(!valid)throw Error('source authority withdrawn')}});
 return {make,calls,setStatus:v=>{status=v},setScopedAccount:v=>{scopedAccountId=v},withdraw:()=>{valid=false}};
}
test('exact native Codex validation is read-only and does not contact a desktop or create a worker',async()=>{
 const f=fixture(),client=await f.make();
 assert.equal((await client.read(threadId)).thread.id,threadId);
 assert.equal(f.calls.some(v=>['turn/start','thread/start','thread/resume'].includes(v.method)),false);
 assert.equal(f.calls.some(v=>v.method==='account/rateLimits/read'&&v.args.threadId===threadId),true);
});
test('cold original thread validates after resume without starting a turn or altering permissions',async()=>{
 const f=fixture();f.setStatus('notLoaded');
 const client=await f.make();
 const read=await client.read(threadId);
 assert.equal(read.thread.id,threadId);
 assert.deepEqual(f.calls.filter(v=>v.method==='thread/resume').map(v=>v.args),[{threadId,excludeTurns:true}]);
 assert.equal(f.calls.some(v=>v.method==='turn/start'),false);
 const scoped=f.calls.findIndex(v=>v.method==='account/rateLimits/read'&&v.args.threadId);
 const resume=f.calls.findIndex(v=>v.method==='thread/resume');
 assert.ok(scoped>resume,'account-scoped validation must follow native resume');
});
test('a cold foreign-owned thread remains denied after native resume and cannot start a turn',async()=>{
 const f=fixture();f.setStatus('notLoaded');f.setScopedAccount('foreign-owner');
 await assert.rejects((await f.make()).read(threadId),{code:'not_authorised'});
 assert.equal(f.calls.filter(v=>v.method==='thread/resume').length,1);
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,0);
});
test('withdrawn Communications authority prevents native access',async()=>{
 const f=fixture(),client=await f.make();
 f.withdraw();
 await assert.rejects(client.read(threadId),/withdrawn/);
 assert.deepEqual(f.calls,[]);
});
