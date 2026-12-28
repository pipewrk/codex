import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {eventFor,outbox} from './progress-outbox.mjs';

const route={issuer:'i',subject:'s',owner:'o',project:'repo',request:'req',thread:'t',anchor:'a',
  from:'worker',to:'coordinator',conversation:'c',host:'atlas',epoch:'1'};
const receipt={issuer:'i',subject:'s',binding:{id:'member-own',revision:'1'},workerEvidence:{ownerFingerprint:'o'},
  projectId:'repo',requestId:'req',threadId:'t',turnId:'a',status:'accepted'};
const result={turnId:'a',requestId:'req',threadId:'t',readback:'native_history_verified',turnStatus:'completed',
  origin:'worker',output:'private transcript'};
const summary={criterion:'Repository review',evidence:'PR 4',gap:'Review pending',decision:'Review the proposed change'};
const event=eventFor(route,receipt,result,summary);
const yes=async()=>true;
const no=async()=>false;

test('only bound terminal observations can create messages',()=>{
 assert.ok(!event.message.text.includes(result.output));
 for(const delta of [{origin:undefined},{trigger:'communications-inbox'},{threadId:'another'},
  {requestId:'other'},{turnId:'other'},{readback:'pending'},{turnStatus:'active'}])
  assert.equal(eventFor(route,receipt,{...result,...delta},summary),null);
 for(const delta of [{nextRequestId:'newer'},{status:'pending'},{subject:'foreign'},{nativeGoal:true}])
  assert.equal(eventFor(route,{...receipt,...delta},result,summary),null);
 const goal={...receipt,nativeGoal:true};
 const done={...result,assignmentStatus:'complete',goalStatus:'complete',completionTurnId:'end'};
 assert.equal(eventFor(route,goal,{...done,goalStatus:'active'},summary),null);
 assert.match(eventFor(route,goal,done,summary).message.text,/at end/);
});

test('a lost send response and restart cannot replay the wake',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'outbox-'));
 const path=join(dir,'test.sqlite');
 let db=new DatabaseSync(path);
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
 let box=outbox(db), sends=0;
 const send=async()=>{sends++;throw Error('lost reply')};
 assert.equal(await box.enqueue(event,yes),'queued');
 await assert.rejects(box.dispatch(event,yes,send),/lost reply/);
 db.close();
 db=new DatabaseSync(path);
 box=outbox(db);
 assert.equal(await box.enqueue(event,yes),'reserved');
 assert.equal(await box.dispatch(event,yes,send),'reserved');
 assert.equal(sends,1);
 const original={id:event.message.message_id,conversation_id:'c',sender:'worker',recipient:'coordinator',
  state:'replied',delivery:{state:'delivered'},text:event.message.text};
 const reply={id:'ack',parent:original.id,conversation_id:'c',sender:'coordinator',recipient:'worker',
  final:true,state:'completed',delivery:{state:'delivered'}};
 const history=(...messages)=>async()=>({messages});
 assert.equal(await box.reconcile(event,yes,history(reply)),'reserved');
 assert.equal(await box.reconcile(event,yes,history(original,{...reply,parent:'other'})),'delivered');
 assert.equal(await box.reconcile(event,no,history(original,reply)),'delivered');
 assert.equal(await box.reconcile(event,yes,history(reply,original)),'acknowledged');
 assert.equal(await box.dispatch(event,yes,send),'acknowledged');
 assert.equal(sends,1);
});

test('concurrent deliveries, changed binding and revocation',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const box=outbox(db);
 let sends=0;
 const send=async()=>sends++;
 assert.equal(await box.enqueue(event,no),'ignored');
 await box.enqueue(event,yes);
 assert.equal(await box.enqueue(eventFor({...route,epoch:'2'},receipt,result,summary),yes),'conflict');
 await Promise.all([box.dispatch(event,yes,send),box.dispatch(event,yes,send)]);
 assert.equal(sends,1);
 const other=eventFor({...route,request:'2'},{...receipt,requestId:'2'},{...result,requestId:'2'},summary);
 await box.enqueue(other,yes);
 assert.equal(await box.dispatch(other,no,send),'revoked');
 assert.equal(await box.dispatch(other,yes,send),'revoked');
 assert.equal(sends,1);
});

test('observation callback uses original Communications route and skips receiver wake',async t=>{
 const {onObservation}=await import('./progress-outbox.mjs');
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const box=outbox(db);
 let trigger='communications-inbox', sent;
 const source={readCurrent:async()=>({receipt,observation:result,trigger,summary}),authorized:yes};
 const communications={
  assistant_send:async args=>{assert.equal(sent,undefined);sent=args},
  assistant_history:async args=>{
   assert.equal(args.conversation_id,route.conversation);
   return {messages:[{id:sent.message_id,conversation_id:route.conversation,sender:route.from,
     recipient:route.to,text:sent.text,delivery:{state:'delivered'}}]};
  }
 };
 assert.equal(await onObservation(box,route,source,communications),'ignored');
 assert.equal(sent,undefined);
 trigger='user';
 assert.equal(await onObservation(box,route,source,communications),'delivered');
 assert.equal(await onObservation(box,route,source,communications),'delivered');
 assert.deepEqual(sent,event.message);
});
