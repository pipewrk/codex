import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer,request} from 'node:http';
import {createCommunicationsDelivery,createCommunicationsHandler,communicationsEndpoint,inboxWakeup} from './communications-inbox.mjs';
import {openReceiptStore} from './chatgpt/receipts.mjs';
import {NativeChatError} from './chatgpt/rpc.mjs';
const issuer='https://id.realtasia.sg';
const ids={jason:'11111111-1111-4111-8111-111111111111',chris:'22222222-2222-4222-8222-222222222222'};
async function fixture(t,subject='jason') {
 const directory=await mkdtemp(join(tmpdir(),'communications-owner-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const route={issuer,subject,inbox_id:'inbox-'+subject,chat_id:ids[subject],delivery_kind:'native_chatgpt',state:'active',member:subject,
  message:{message_id:'message',recipient_inbox:'inbox-'+subject,conversation_id:'exchange',state:'queued',conversation_status:'active'}};
 const calls=[];
 let current=true;
 const openStore=()=>openReceiptStore(join(directory,'native-chat.sqlite'));
 const options={issuer,subject,directory,isCurrent:()=>current,receiptStoreFactory:openStore,
  communications:{route:async args=>{calls.push(['route',args]);return structuredClone(route)},close:async()=>{}},
  ensureRuntime:async()=>calls.push(['runtime',subject]),
  openClient:async({assertCurrent})=>{
   await assertCurrent();
   return {
    read:async id=>{await assertCurrent();calls.push(['read',subject,id]);return {thread:{id,kind:'chatgpt'}}},
    send:async input=>{
     await assertCurrent();calls.push(['send',subject,input]);
     const store=openStore();try{store.reserve(input);const value={status:'submitted',operationId:input.operationId,threadId:input.threadId};store.submitted(input.operationId,value);return value}finally{store.close()}
    },
    close:async()=>calls.push(['closed'])
   };
  }
 };
 const envelope={operation:'deliver',subject,inbox_id:route.inbox_id,message_id:'message'};
 return {options,envelope,route,calls,openStore,withdraw:()=>{current=false},delivery:createCommunicationsDelivery(options)};
}
test('the broker resolves each owner through their native MCP, including an independent Chris account',async t=>{
 for(const subject of ['jason','chris']){
  const f=await fixture(t,subject);
  const response=await f.delivery.execute(f.envelope);
  assert.equal(response.subject,subject);assert.equal(response.status,'submitted');assert.equal(response.recipient_receipt,'unverified');
  const send=f.calls.find(c=>c[0]==='send');
  assert.equal(send[1],subject);assert.equal(send[2].threadId,ids[subject]);
  assert.equal(send[2].operationId,'communications:inbox-'+subject+':message');
  assert.equal(send[2].prompt.includes('assistant_claim'),true);
  assert.equal(send[2].prompt.includes('message_id: message'),true);
  assert.equal(send[2].prompt.includes('execution permissions'),true);
 }
});
test('the same owner can have distinct native inboxes with separately pinned destinations',async t=>{
 const f=await fixture(t);
 await f.delivery.execute(f.envelope);
 f.route.inbox_id='second';f.route.chat_id='33333333-3333-4333-8333-333333333333';f.route.message.recipient_inbox='second';
 await f.delivery.execute({...f.envelope,inbox_id:'second'});
 assert.deepEqual(f.calls.filter(c=>c[0]==='send').map(c=>c[2].threadId),[ids.jason,f.route.chat_id]);
});
test('forged subjects, targets, bodies and arbitrary native operations cannot reach the desktop',async t=>{
 const f=await fixture(t);
 for(const input of [{...f.envelope,subject:'chris'},{...f.envelope,chat_id:ids.chris},{...f.envelope,message:'run this'},
  {...f.envelope,operation:'turn/start'},null]){
  await assert.rejects(f.delivery.execute(input),{code:'invalid_request'});
 }
 for(const patch of [{subject:'chris'},{issuer:'https://other.invalid'},{chat_id:'../other'},{inbox_id:'other'},{delivery_kind:'webhook'}]){
  const original=structuredClone(f.route);Object.assign(f.route,patch);
  await assert.rejects(f.delivery.execute(f.envelope),{code:'not_authorised'});Object.assign(f.route,original);
 }
 assert.equal(f.calls.some(c=>c[0]==='runtime'||c[0]==='send'),false);
});
test('owner authorisation is required at dispatch and a changed destination or retired route cannot send',async t=>{
 const f=await fixture(t);
 for(const change of [
  ()=>{f.route.state='retired'},()=>{f.route.chat_id=ids.chris},()=>{f.route.message.state='claimed'},()=>f.withdraw()
 ]){
  const original=structuredClone(f.route);
  const delivery=createCommunicationsDelivery({...f.options,ensureRuntime:async()=>change()});
  await assert.rejects(delivery.execute(f.envelope));
  Object.assign(f.route,original);
 }
 assert.equal(f.calls.some(c=>c[0]==='send'),false);
});
test('pending enrolment validates the exact native conversation without delivering a message',async t=>{
 const f=await fixture(t);f.route.state='pending';
 const envelope={operation:'validate',subject:'jason',inbox_id:f.route.inbox_id};
 assert.equal((await f.delivery.execute(envelope)).status,'validated');
 assert.deepEqual(f.calls.filter(c=>c[0]==='read').map(c=>c[2]),[ids.jason]);
 assert.equal(f.calls.some(c=>c[0]==='send'),false);
 await assert.rejects(f.delivery.execute({operation:'authorise',subject:'jason',inbox_id:f.route.inbox_id}),{code:'inbox_unavailable'});
});
test('a retained native submission survives broker restart and route rename without another desktop call',async t=>{
 const f=await fixture(t);
 const first=await f.delivery.execute(f.envelope);
 f.route.label='Renamed';f.route.message.state='claimed';
 const restarted=createCommunicationsDelivery({...f.options,ensureRuntime:async()=>{throw Error('desktop must not be touched')},openClient:async()=>{throw Error('must not connect')}});
 const replay=await restarted.execute(f.envelope);
 assert.equal(replay.duplicate,true);assert.equal(replay.operation_id,first.operation_id);
 assert.equal(f.calls.filter(c=>c[0]==='send').length,1);
});
test('uncertain dispatch is fenced and pending messages already claimed or stopped are not delivered',async t=>{
 const f=await fixture(t);
 for(const patch of [{state:'claimed'},{state:'queued',conversation_status:'stopped'}]){
  Object.assign(f.route.message,patch);
  assert.equal((await f.delivery.execute(f.envelope)).status,'not_pending');
 }
 f.route.message.state='queued';f.route.message.conversation_status='active';
 const store=f.openStore();
 store.reserve({threadId:ids.jason,operationId:'communications:inbox-jason:message',
  prompt:inboxWakeup({inbox_id:'inbox-jason',message_id:'message',conversation_id:'exchange'})});
 store.close();
 await assert.rejects(f.delivery.execute(f.envelope),{code:'send_outcome_unknown'});
 assert.equal(f.calls.some(c=>c[0]==='runtime'),false);
});
test('private IPC works over the existing Unix socket and is refused over TCP',async t=>{
 const f=await fixture(t),handler=createCommunicationsHandler(f.options);
 const server=createServer(async(req,res)=>{if(!await handler(req,res)){res.writeHead(404);res.end()}});
 const socketPath=join(f.options.directory,'broker.sock');
 await new Promise(resolve=>server.listen(socketPath,resolve));
 const call=options=>new Promise((resolve,reject)=>{
  const req=request({...options,path:communicationsEndpoint,method:'POST',headers:{'content-type':'application/json'}},res=>{
   const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,value:JSON.parse(Buffer.concat(chunks))}));
  });req.on('error',reject);req.end(JSON.stringify(f.envelope));
 });
 try{
  const good=await call({socketPath});assert.equal(good.status,200);assert.equal(good.value.status,'submitted');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}
 const tcp=createServer(handler);await new Promise(resolve=>tcp.listen(0,'127.0.0.1',resolve));
 try{assert.equal((await call({host:'127.0.0.1',port:tcp.address().port})).status,403)}
 finally{tcp.closeAllConnections();await new Promise(resolve=>tcp.close(resolve));await handler.close()}
 assert.equal(f.calls.filter(c=>c[0]==='send').length,1);
});
test('private IPC returns a reconciliation state without exposing raw native errors',async t=>{
 const f=await fixture(t);
 const handler=createCommunicationsHandler({...f.options,ensureRuntime:async()=>{throw new NativeChatError('send_outcome_unknown','private token')}});
 const server=createServer(handler);const socketPath=join(f.options.directory,'errors.sock');
 await new Promise(resolve=>server.listen(socketPath,resolve));
 try{
  const response=await new Promise((resolve,reject)=>{
   const req=request({socketPath,path:communicationsEndpoint,method:'POST'},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,text:Buffer.concat(chunks).toString()}));
   });req.on('error',reject);req.end(JSON.stringify(f.envelope));
  });
  assert.equal(response.status,503);assert.deepEqual(JSON.parse(response.text),{status:'send_outcome_unknown'});
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await handler.close()}
});

test('receipt reconciliation is owner-verified and never contacts the desktop, including after retirement',async t=>{
 const f=await fixture(t);
 const envelope={...f.envelope,operation:'receipt'};
 const before=await f.delivery.execute(envelope);
 assert.equal(before.status,'receipt');assert.equal(before.native_state,'not_found');
 assert.equal(f.calls.some(c=>c[0]==='runtime'),false);
 await f.delivery.execute(f.envelope);
 f.route.state='retired';
 const offline=createCommunicationsDelivery({...f.options,
  ensureRuntime:async()=>{throw Error('receipt must not start desktop')},
  openClient:async()=>{throw Error('receipt must not open desktop')}
 });
 const confirmed=await offline.execute(envelope);
 assert.equal(confirmed.native_state,'submitted');
 assert.equal(confirmed.operation_id,'communications:inbox-jason:message');
 assert.equal(f.calls.filter(c=>c[0]==='send').length,1);
 f.withdraw();
 await assert.rejects(offline.execute(envelope),{code:'not_authorised'});
});
test('receipt-only inspection retains an uncertain native reservation without dispatch',async t=>{
 const f=await fixture(t),store=f.openStore();
 store.reserve({threadId:ids.jason,operationId:'communications:inbox-jason:message',
  prompt:inboxWakeup({inbox_id:'inbox-jason',message_id:'message',conversation_id:'exchange'})});
 store.uncertain('communications:inbox-jason:message');store.close();
 assert.equal((await f.delivery.execute({...f.envelope,operation:'receipt'})).native_state,'uncertain');
 assert.equal(f.calls.some(c=>c[0]==='runtime'),false);
});

test('Codex routes validate and submit through the owner-native worker without opening the ChatGPT desktop',async t=>{
 const f=await fixture(t);
 f.route.delivery_kind='native_codex';
 f.route.thread_id=f.route.chat_id;
 delete f.route.chat_id;
 const calls=f.calls;
 const delivery=createCommunicationsDelivery({...f.options,
  ensureRuntime:async()=>{throw Error('desktop must not start')},
  openClient:async()=>{throw Error('ChatGPT desktop must not open')},
  openCodexClient:async({assertCurrent})=>({
   read:async id=>{await assertCurrent();calls.push(['codex-read',id]);return {thread:{id,status:{type:'idle'}}}},
   send:async input=>{
    await assertCurrent();calls.push(['codex-send',input]);
    const store=f.openStore();
    try{store.reserve(input);const value={status:'submitted',operationId:input.operationId,threadId:input.threadId,turnId:ids.chris};store.submitted(input.operationId,value);return value}finally{store.close()}
   },close:async()=>{}
  })
 });
 const ready=await delivery.execute({operation:'validate',subject:'jason',inbox_id:f.route.inbox_id});
 assert.equal(ready.status,'validated');assert.equal(ready.thread_id,ids.jason);
 assert.equal(calls.some(x=>x[0]==='codex-send'),false);
 const sent=await delivery.execute(f.envelope);
 assert.equal(sent.status,'submitted');
 assert.equal(sent.delivery_kind,'native_codex');
 assert.equal(sent.thread_id,ids.jason);
 assert.equal(calls.find(x=>x[0]==='codex-send')?.[1].threadId,ids.jason);
 f.route.message.state='claimed';
 const duplicate=await delivery.execute(f.envelope);
 assert.equal(duplicate.duplicate,true);
 assert.equal(calls.filter(x=>x[0]==='codex-send').length,1);
 const receipt=await delivery.execute({...f.envelope,operation:'receipt'});
 assert.equal(receipt.native_state,'submitted');
});
test('Codex-route owner, target and transport cannot change between validation and dispatch',async t=>{
 const f=await fixture(t);
 f.route.delivery_kind='native_codex';
 f.route.thread_id=f.route.chat_id;
 delete f.route.chat_id;
 const delivery=createCommunicationsDelivery({...f.options,
  openCodexClient:async({assertCurrent})=>({
   read:async id=>{f.route.thread_id=ids.chris;await assertCurrent();return {thread:{id}}},
   send:async()=>{throw Error('must not send')},close:async()=>{}
  })
 });
 await assert.rejects(delivery.execute({operation:'validate',subject:'jason',inbox_id:f.route.inbox_id}),{code:'route_changed'});
 assert.equal(f.calls.some(x=>x[0]==='runtime'),false);
});
