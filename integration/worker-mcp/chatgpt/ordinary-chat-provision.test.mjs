import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOrdinaryChatProvisioner} from './ordinary-chat-provision.mjs';

const actor={issuer:'https://fixture.invalid',subject:'owner'};
const ownerRef='native-owner-fixture';
const chatId='11111111-1111-4111-8111-111111111111';
const inboxId='sub_fixture';
const args={title:'Exact ordinary chat',inbox:'Fixture inbox',operationId:'stable-create'};

function assembly(db,options={}){
 let creates=0,registrations=0,ready=false,providerReceipt;
 const owned={id:chatId,kind:'chatgpt',ownerRef,title:args.title};
 const receipt={chatId,ownerRef,kind:'chatgpt',operationId:args.operationId};
 const native={
  create:async request=>{
   creates++;
   assert.deepEqual(request,{title:args.title,operationId:args.operationId});
   if(creates===1&&options.interruptBeforeCreate)throw Error('native dispatch interrupted');
   providerReceipt=options.invalidReceipt??receipt;
   if(options.loseCreate)throw Error('lost create response');
   return providerReceipt;
  },
  creationReceipt:async ({operationId})=>operationId===args.operationId ?
   (providerReceipt??options.absentReceipt) : null,
  readChat:async requested=>{
   assert.deepEqual(requested,{chatId});
   if(options.readUnavailable)throw Error('native read disconnected');
   return options.chatReadback??owned;
  }
 };
 const route=()=>({...actor,inbox_id:inboxId,chat_id:chatId,delivery_kind:'native_chatgpt',
  label:args.inbox,state:ready?'active':'pending'});
 const communications={
  assistant_register:async requested=>{
   assert.deepEqual(requested,{inbox:args.inbox,chat_id:chatId});
   registrations++;
   if(registrations===1&&options.loseRegister)throw Error('lost registration response');
   return route();
  },
  route:async requested=>{
   assert.deepEqual(requested,{inbox_id:inboxId});
   return options.routeReadback??route();
  }
 };
 const app={db,...actor,ownerRef,isCurrent:()=>true,native,communications};
 return {app,ready:()=>{ready=true},counts:()=>({creates,registrations})};
}

test('lost native response is reconciled by operation identity; partial registration retains both destination IDs',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const f=assembly(db,{loseCreate:true,loseRegister:true});
  let provision=createOrdinaryChatProvisioner(f.app);
  assert.equal((await provision(actor,args)).status,'create_outcome_unknown');
  provision=createOrdinaryChatProvisioner(f.app);
  const registered=await provision(actor,args);
  assert.equal(registered.status,'registration_pending');
  assert.equal(registered.chatId,chatId);
  assert.equal(registered.inboxId,undefined);
  const pending=await provision(actor,args);
  assert.deepEqual(pending,{status:'registration_pending',chatId,kind:'chatgpt',inboxId,operationId:args.operationId});
  f.ready();
  provision=createOrdinaryChatProvisioner(f.app);
  const complete=await provision(actor,args);
  assert.deepEqual(complete,{...pending,status:'complete'});
  assert.deepEqual(await provision(actor,args),complete);
  assert.deepEqual(f.counts(),{creates:1,registrations:2});
  assert.equal((await provision(actor,{...args,title:'Other name'})).status,'operation_conflict');
 }finally{db.close()}
});

test('unavailable provider, wrong account and mismatched route do not create or duplicate enrollment',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const f=assembly(db,{chatReadback:{id:chatId,kind:'codex',ownerRef,title:args.title}});
  const unavailable=createOrdinaryChatProvisioner({...f.app,native:null});
  assert.equal((await unavailable(actor,args)).status,'native_create_unavailable');
  const provision=createOrdinaryChatProvisioner(f.app);
  assert.equal((await provision({...actor,subject:'different-member'},args)).status,'not_authorised');
  assert.equal((await provision({...actor,runner:true},args)).status,'not_authorised');
  assert.deepEqual(f.counts(),{creates:0,registrations:0});
  assert.equal((await provision(actor,args)).status,'chat_readback_pending');
  assert.equal((await provision(actor,args)).status,'chat_readback_pending');
  assert.deepEqual(f.counts(),{creates:1,registrations:0});
 }finally{db.close()}
});

test('the native subscription must read back as the exact same owner and ordinary chat',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const f=assembly(db,{routeReadback:{issuer:actor.issuer,subject:'other-owner',inbox_id:inboxId,
   chat_id:chatId,delivery_kind:'native_chatgpt',label:args.inbox,state:'active'}});
  f.ready();
  const provision=createOrdinaryChatProvisioner(f.app);
  const first=await provision(actor,args);
  assert.equal(first.status,'registration_binding_mismatch');
  assert.equal(first.inboxId,inboxId);
  assert.equal((await provision(actor,args)).status,'registration_binding_mismatch');
  assert.deepEqual(f.counts(),{creates:1,registrations:1});
 }finally{db.close()}
});


test('an interrupted reservation survives process reopen and requires authoritative owner-bound absence before retry',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'ordinary-chat-receipt-'));
 const path=join(directory,'receipt.sqlite');
 let db=new DatabaseSync(path);
 try{
   const options={interruptBeforeCreate:true,absentReceipt:{state:'absent',operationId:args.operationId,ownerRef:'other'}};
   const f=assembly(db,options);
   assert.equal((await createOrdinaryChatProvisioner(f.app)(actor,args)).status,'create_outcome_unknown');
   db.close();
   db=new DatabaseSync(path);
   const provision=createOrdinaryChatProvisioner({...f.app,db});
   assert.equal((await provision(actor,args)).status,'create_outcome_unknown');
   assert.deepEqual(f.counts(),{creates:1,registrations:0});
   options.absentReceipt={...options.absentReceipt,ownerRef};
   f.ready();
   assert.deepEqual(await provision(actor,args),{status:'complete',operationId:args.operationId,chatId,kind:'chatgpt',inboxId});
   assert.deepEqual(f.counts(),{creates:2,registrations:1});
 }finally{db.close();rmSync(directory,{recursive:true})}
});

test('an unverified create receipt and a disconnected title read never attempt registration',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const invalid=assembly(db,{invalidReceipt:{operationId:args.operationId,ownerRef:'other',kind:'chatgpt',chatId}});
  const provision=createOrdinaryChatProvisioner(invalid.app);
  assert.deepEqual(await provision(actor,args),{status:'create_outcome_unknown',operationId:args.operationId});
  assert.equal((await provision(actor,args)).status,'create_outcome_unknown');
  assert.deepEqual(invalid.counts(),{creates:1,registrations:0});
  assert.deepEqual(await provision(actor,{...args,operationId:{private:'untrusted input'}}),{status:'invalid_request'});
 }finally{db.close()}
 const readDb=new DatabaseSync(':memory:');
 try{
  const f=assembly(readDb,{readUnavailable:true});
  const provision=createOrdinaryChatProvisioner(f.app);
  assert.equal((await provision(actor,args)).status,'chat_readback_pending');
  assert.deepEqual(f.counts(),{creates:1,registrations:0});
 }finally{readDb.close()}
});
