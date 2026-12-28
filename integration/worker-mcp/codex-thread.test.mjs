import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openNativeCodex} from './codex-thread.mjs';
import {openReceiptStore} from './chatgpt/receipts.mjs';

const threadId='01a2bda1-f24d-74f1-b808-171719df17c3';
const turnId='22222222-2222-4222-8222-222222222222';
const input={threadId,prompt:'Communications inbox wakeup.\nUse assistant_claim.',operationId:'communications:worker:message'};
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'codex-native-inbox-'));
 t.after(()=>rm(dir,{force:true,recursive:true}));
 let calls=[],status='idle',accountId='owner-1',scopedAccountId='owner-1',failStart=false,scopedReads=0,onScoped=()=>{},valid=true;
 const rpc=async(method,args)=>{
  calls.push({method,args});
  if(method==='account/read')return {account:{type:'chatgpt'},userId:'owner'};
  if(method==='account/rateLimits/read'){
   if(args.threadId&&status==='notLoaded')throw Error('thread not found: '+args.threadId);
   if(args.threadId)onScoped(++scopedReads);
   return {accountId:args.threadId?scopedAccountId:accountId};
  }
  if(method==='thread/read')return {thread:{id:args.threadId,status:{type:status},source:'vscode',ephemeral:false,projectId:null}};
  if(method==='thread/resume'){status='idle';return {thread:{id:args.threadId}}}
  if(method==='turn/start'){if(failStart)throw Error('lost native reply');return {turn:{id:turnId}}}
  throw Error('unexpected method: '+method);
 };
 const openStore=()=>openReceiptStore(join(dir,'receipts.sqlite'));
 const make=()=>openNativeCodex({withRpc:async fn=>fn(rpc),receiptStoreFactory:openStore,assertCurrent:async()=>{if(!valid)throw Error('source authority withdrawn')}});
 return {make,openStore,calls,threadId,setStatus:v=>{status=v},setScopedAccount:v=>{scopedAccountId=v},
  failStart:()=>{failStart=true},withdraw:()=>{valid=false},onScopedRead:fn=>{onScoped=fn}};
}
test('exact native Codex validation is read-only and does not contact a desktop or create a worker',async t=>{
 const f=await fixture(t),client=await f.make();
 assert.equal((await client.read(threadId)).thread.id,threadId);
 assert.equal(f.calls.some(v=>['turn/start','thread/start','thread/resume'].includes(v.method)),false);
 assert.equal(f.calls.some(v=>v.method==='account/rateLimits/read'&&v.args.threadId===threadId),true);
});
test('a native Codex wakeup starts a turn on the same existing thread with no permission overrides',async t=>{
 const f=await fixture(t),client=await f.make();
 const sent=await client.send(input);
 assert.equal(sent.status,'submitted');assert.equal(sent.turnId,turnId);
 const starts=f.calls.filter(v=>v.method==='turn/start');
 assert.equal(starts.length,1);
 assert.deepEqual(starts[0].args,{
  threadId,input:[{type:'text',text:input.prompt}],
  clientUserMessageId:input.operationId,turnTrigger:'communications-inbox'
 });
 assert.equal(f.calls.some(v=>v.method==='thread/start'),false);
 const repeat=await (await f.make()).send(input);
 assert.equal(repeat.duplicate,true);
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,1);
 const receipts=f.openStore();
 try{assert.equal(receipts.lookup(input).receipt.turnId,turnId)}finally{receipts.close()}
});
test('cold original thread validates after resume without starting a turn or altering permissions',async t=>{
 const f=await fixture(t);f.setStatus('notLoaded');
 const client=await f.make();
 const read=await client.read(threadId);
 assert.equal(read.thread.id,threadId);
 assert.deepEqual(f.calls.filter(v=>v.method==='thread/resume').map(v=>v.args),[{threadId,excludeTurns:true}]);
 assert.equal(f.calls.some(v=>v.method==='turn/start'),false);
 const scoped=f.calls.findIndex(v=>v.method==='account/rateLimits/read'&&v.args.threadId);
 const resume=f.calls.findIndex(v=>v.method==='thread/resume');
 assert.ok(scoped>resume,'account-scoped validation must follow native resume');
});
test('cold original thread delivers on that same resumed instance without permission overrides',async t=>{
 const f=await fixture(t);f.setStatus('notLoaded');
 const receipt=await (await f.make()).send(input);
 assert.equal(receipt.status,'submitted');
 const resumes=f.calls.filter(v=>v.method==='thread/resume');
 assert.deepEqual(resumes.map(v=>v.args),[{threadId,excludeTurns:true}]);
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,1);
});
test('a cold foreign-owned thread remains denied after native resume and cannot start a turn',async t=>{
 const f=await fixture(t);f.setStatus('notLoaded');f.setScopedAccount('foreign-owner');
 await assert.rejects((await f.make()).read(threadId),{code:'not_authorised'});
 assert.equal(f.calls.filter(v=>v.method==='thread/resume').length,1);
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,0);
});
test('changed account ownership or withdrawn Communications authority prevents reservation and native turns',async t=>{
 const f=await fixture(t);f.setScopedAccount('foreign-owner');
 const client=await f.make();
 await assert.rejects(client.read(threadId),{code:'not_authorised'});
 await assert.rejects(client.send(input),{code:'not_authorised'});
 f.setScopedAccount('owner-1');f.withdraw();
 await assert.rejects(client.send(input),/withdrawn/);
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,0);
 const store=f.openStore();try{assert.equal(store.lookup(input),null)}finally{store.close()}
});
test('lost native response is fenced through durable receipts across restarts, without another turn',async t=>{
 const f=await fixture(t);f.failStart();
 await assert.rejects((await f.make()).send(input),{code:'send_outcome_unknown'});
 const store=f.openStore();
 try{assert.equal(store.lookup(input).state,'uncertain')}finally{store.close()}
 await assert.rejects((await f.make()).send(input),{code:'send_outcome_unknown'});
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,1);
 await assert.rejects((await f.make()).send({...input,prompt:'different'}),{code:'operation_conflict'});
});

test('Communications grant withdrawal during the final native read prevents any reserved turn',async t=>{
 const f=await fixture(t);
 f.onScopedRead(n=>{if(n===2)f.withdraw()});
 await assert.rejects((await f.make()).send(input),/withdrawn/);
 assert.equal(f.calls.filter(v=>v.method==='turn/start').length,0);
 const store=f.openStore();
 try{assert.equal(store.lookup(input),null)}finally{store.close()}
});
