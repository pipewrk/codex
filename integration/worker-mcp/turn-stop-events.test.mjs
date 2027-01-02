import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStopTurnReports,stopTurnEvent} from './turn-stop-events.mjs';
import {appendNativeHookHint} from './native-hook-hint.mjs';
import {createMemberHookObserver} from './member-hook-observer.mjs';

const scope={issuer:'issuer-fixture',subject:'jason-fixture',hostId:'atlas',inboxId:'sub_trix',ownerFingerprint:'a'.repeat(64)};
const threadId='11111111-1111-4111-8111-111111111111';
const turnId='22222222-2222-4222-8222-222222222222';
const requestId='33333333-3333-4333-8333-333333333333';
const receipt={issuer:scope.issuer,subject:scope.subject,threadId,turnId,requestId,
 projectId:'fixture-project',status:'accepted',binding:{id:'member-own',revision:'1'},workerEvidence:{ownerFingerprint:'a'.repeat(64),projectFingerprint:'b'.repeat(64)}};
const hint={threadId,turnId,boundary:'Stop'};
const fact={threadId,turnId,turnStatus:'completed',readback:'native_history_verified',
 lastAssistantMessage:'The owner fixture completed.',output:'Unrelated turn output',reasoning:'Private reasoning'};
const checkAuthority=()=>{};
const capabilities={contract:'federation/1',durable:true};
const stored={state:'stored',sequence:3,stream:'EVENTS',duplicate:false};

test('projects only the last native assistant message and withholds recognizable credentials',()=>{
 const event=stopTurnEvent(scope,receipt,hint,fact);
 assert.deepEqual(event.data,{
  issuer:scope.issuer,subject:scope.subject,hostId:scope.hostId,inboxId:scope.inboxId,
  threadId,turnId,status:'completed',messageState:'visible',lastAssistantMessage:fact.lastAssistantMessage
 });
 assert.equal(stopTurnEvent(scope,receipt,{...hint,boundary:'Completion'},fact).id,event.id);
 assert.equal(stopTurnEvent(scope,receipt,{...hint,boundary:'History'},fact).id,event.id);
 assert.equal(stopTurnEvent({...scope,subject:'chris-fixture'},receipt,hint,fact),null);
 assert.equal(stopTurnEvent(scope,receipt,hint,{...fact,turnStatus:'inProgress'}),null);
 const secret=stopTurnEvent(scope,receipt,hint,{...fact,lastAssistantMessage:'password: fixture-sensitive'});
 assert.equal(secret.data.messageState,'withheld');
 assert.equal(Object.hasOwn(secret.data,'lastAssistantMessage'),false);
});

test('retains exact broker custody and rechecks the originally enrolled webhook route',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  let allowed=false;
  const sent=[];
  const options={db,scope,verifyRoute:async s=>{assert.equal(s.inboxId,scope.inboxId);return allowed;},
   events:{capabilities,publish:async event=>{
    sent.push(event);
    if(sent.length===1)throw Error('lost response');
    return stored;
   }}};
  let reports=createStopTurnReports(options);
  assert.equal(await reports.accept({receipt,hint,fact,checkAuthority}),'recorded');
  assert.equal(await reports.accept({receipt,hint:{...hint,boundary:'Completion'},fact,checkAuthority}),'duplicate');
  await reports.flush(()=>true);
  assert.equal(sent.length,0);
  allowed=true;
  await assert.rejects(reports.flush(()=>true),/lost response/);
  reports=createStopTurnReports(options);
  await reports.flush(()=>true);
  await reports.flush(()=>true);
  assert.deepEqual(sent,[sent[0],sent[0]]);
  assert.equal(db.prepare('SELECT event FROM stop_turn_outbox').get().event,null);
 }finally{db.close()}
});

const firstTurn={receipt,hint,fact,checkAuthority};
const followupTurnId='44444444-4444-4444-8444-444444444444';
const secondTurn={
 receipt:{...receipt,turnId:followupTurnId,requestId:'55555555-5555-4555-8555-555555555555'},
 hint:{...hint,turnId:followupTurnId},
 fact:{...fact,turnId:followupTurnId,lastAssistantMessage:'The second turn completed.'},
 checkAuthority
};

const eventsWireLimit=65536;
const wireBytes=event=>Buffer.byteLength(JSON.stringify(event),'utf8');

test('the complete CloudEvent preserves the exact Events UTF-8 boundary',()=>{
 const project=message=>stopTurnEvent(scope,receipt,hint,{...fact,lastAssistantMessage:message});
 const envelopeBytes=wireBytes(project('x'))-1;
 const escaped=eventsWireLimit-envelopeBytes-Buffer.byteLength('é','utf8');
 const atLimit='é'+'\0'.repeat(Math.floor(escaped/6))+'x'.repeat(escaped%6);
 const accepted=project(atLimit);
 assert.equal(wireBytes(accepted),eventsWireLimit);
 assert.equal(accepted.data.lastAssistantMessage,atLimit);
 const over=project(atLimit+'x');
 assert.equal(over.id,accepted.id);
 assert.equal(over.data.messageState,'withheld');
 assert.equal(Object.hasOwn(over.data,'lastAssistantMessage'),false);
 assert.ok(wireBytes(over)<=eventsWireLimit);
});

test('an oversized escaped summary retains its ID and a following valid turn drains',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const publications=[];
  const reports=createStopTurnReports({db,scope,verifyRoute:async()=>true,
   events:{capabilities,publish:async event=>{
    if(wireBytes(event)>eventsWireLimit)throw Object.assign(Error('BODY_TOO_LARGE'),{status:413});
    publications.push(event);
    return {...stored,sequence:publications.length};
   }}});
  const oversized='\0'.repeat(16000);
  const normal=stopTurnEvent(scope,receipt,hint,fact);
  assert.ok(wireBytes({...normal,data:{...normal.data,lastAssistantMessage:oversized}})>eventsWireLimit);
  assert.equal(await reports.accept({...firstTurn,fact:{...fact,lastAssistantMessage:oversized}}),'recorded');
  assert.equal(await reports.accept(secondTurn),'recorded');
  await reports.flush(()=>true);
  assert.deepEqual(publications.map(event=>event.data.turnId),[turnId,followupTurnId]);
  assert.equal(publications[0].id,normal.id);
  assert.equal(publications[0].data.messageState,'withheld');
  assert.equal(Object.hasOwn(publications[0].data,'lastAssistantMessage'),false);
  assert.equal(publications[1].data.lastAssistantMessage,secondTurn.fact.lastAssistantMessage);
  assert.equal(db.prepare('SELECT count(*) AS pending FROM stop_turn_outbox WHERE sequence IS NULL').get().pending,0);
 }finally{db.close()}
});

test('a second turn accepted during publication drains without another wake',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const entered=Promise.withResolvers(),release=Promise.withResolvers(),sent=[];
  const reports=createStopTurnReports({db,scope,verifyRoute:async()=>true,
   events:{capabilities,publish:async event=>{
    sent.push(event);
    if(sent.length===1){entered.resolve();await release.promise;}
    return {...stored,sequence:sent.length};
   }}});
  assert.equal(await reports.accept(firstTurn),'recorded');
  const active=reports.flush(()=>true);
  await entered.promise;
  assert.equal(await reports.accept(secondTurn),'recorded');
  const overlapping=reports.flush(()=>true);
  release.resolve();
  await Promise.all([active,overlapping]);
  assert.deepEqual(sent.map(event=>event.data.turnId),[turnId,followupTurnId]);
  assert.deepEqual(db.prepare('SELECT sequence,event FROM stop_turn_outbox ORDER BY rowid').all().map(r=>[r.sequence,r.event]),
   [[1,null],[2,null]]);
 }finally{db.close()}
});

test('two turns retain custody after a lost response and replay in order on restart',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'atlas-stop-replay-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const path=join(directory,'outbox.sqlite');
 const entered=Promise.withResolvers(),release=Promise.withResolvers(),committed=new Map(),requests=[];
 const events={capabilities,publish:async event=>{
  requests.push(event);
  const key=event.source+' '+event.id;
  const previous=committed.get(key);
  if(previous){assert.deepEqual(event,previous.event);return {...previous.receipt,duplicate:true};}
  const response={...stored,sequence:committed.size+1};
  committed.set(key,{event,receipt:response});
  if(requests.length===1){entered.resolve();await release.promise;throw Error('lost storage response');}
  return response;
 }};
 let db=new DatabaseSync(path);
 try{
  const openReports=()=>createStopTurnReports({db,scope,events,verifyRoute:async()=>true});
  let reports=openReports();
  assert.equal(await reports.accept(firstTurn),'recorded');
  const active=assert.rejects(reports.flush(()=>true),/lost storage response/);
  await entered.promise;
  assert.equal(await reports.accept(secondTurn),'recorded');
  const overlapping=reports.flush(()=>true);
  release.resolve();
  await Promise.all([active,overlapping]);
  assert.equal(requests.length,1);
  assert.equal(db.prepare('SELECT count(*) AS pending FROM stop_turn_outbox WHERE sequence IS NULL').get().pending,2);
  db.close();
  db=new DatabaseSync(path);
  reports=openReports();
  await reports.flush(()=>true);
  await reports.flush(()=>true);
  assert.deepEqual(requests.map(event=>event.data.turnId),[turnId,turnId,followupTurnId]);
  assert.equal(committed.size,2);
  assert.deepEqual(db.prepare('SELECT sequence,event FROM stop_turn_outbox ORDER BY rowid').all().map(r=>[r.sequence,r.event]),
   [[1,null],[2,null]]);
 }finally{db.close()}
});

test('a quiet owner broker recovers a consumed Stop hint after a lost Events reply',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'atlas-stop-retry-'));
 const db=new DatabaseSync(':memory:');
 const committed=new Map(),publications=[],errors=[];
 let nativeReads=0;
 const reports=createStopTurnReports({db,scope,verifyRoute:async()=>true,
  events:{capabilities,publish:async event=>{
   publications.push(event);
   const previous=committed.get(event.id);
   if(previous){assert.deepEqual(event,previous);return {...stored,duplicate:true};}
   committed.set(event.id,event);
   throw Object.assign(Error('lost Events reply'),{status:503});
  }}});
 const observer=await createMemberHookObserver({directory,store:{read:async()=>receipt},
  worker:{result:async()=>{nativeReads++;return fact;}},issuer:scope.issuer,subject:scope.subject,
  isCurrent:()=>true,turnReports:reports,delays:[0],onError:e=>errors.push(e)});
 t.after(async()=>{observer.close();db.close();await rm(directory,{recursive:true,force:true})});
 await observer.track({...receipt,status:'submitting'});
 const captured=await appendNativeHookHint(directory,{hook_event_name:'Stop',session_id:threadId,turn_id:turnId},{trackedOnly:true});
 assert.equal(captured.status,'recorded');
 const found=async(predicate,description)=>{
  const end=Date.now()+3500;
  while(Date.now()<end){if(await predicate())return;await delay(10);}
  assert.fail(description);
 };
 await found(async()=>publications.length===1&&await observer.read(requestId)&&
  !(await readdir(directory)).includes(captured.id+'.json'),'broker did not consume the native hint');
 const readsAfterStop=nativeReads;
 const query=db.prepare('SELECT sequence,event FROM stop_turn_outbox');
 assert.equal(query.get().sequence,null);
 await found(()=>query.get().sequence===stored.sequence,'quiet broker did not recover pending publication');
 assert.equal(nativeReads,readsAfterStop);
 assert.equal(publications.length,2);
 assert.deepEqual(publications,[publications[0],publications[0]]);
 assert.equal(publications[0].id,stopTurnEvent(scope,receipt,hint,fact).id);
 assert.equal(committed.size,1);
 assert.equal(query.get().event,null);
 assert.deepEqual(errors,['turn_report_custody_unconfirmed']);
});

test('tracked Stop and verified terminal recovery share one exact native turn effect',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'atlas-stop-events-'));
 const db=new DatabaseSync(':memory:');
 const sent=[];
 let status='interrupted';
 const reports=createStopTurnReports({db,scope,verifyRoute:async()=>true,
  events:{capabilities,publish:async event=>{sent.push(event);return stored}}
 });
 const errors=[];
 const observer=await createMemberHookObserver({directory,store:{read:async()=>receipt},
  worker:{result:async({receipt:r,reportTurnId})=>{
   assert.equal(r.requestId,requestId);
   if(reportTurnId)assert.equal(reportTurnId,turnId);
   return {...fact,turnStatus:status};
  }},issuer:scope.issuer,subject:scope.subject,isCurrent:()=>true,turnReports:reports,delays:[0],onError:e=>errors.push(e)});
 t.after(async()=>{observer.close();db.close();await rm(directory,{recursive:true,force:true})});
 await observer.track({...receipt,status:'submitting'});
 await observer.observeCompletion({method:'turn/completed',params:{threadId,turn:{id:turnId,status}}});
 for(let i=0;i<35&&!await observer.read(requestId);i++)await new Promise(resolve=>setTimeout(resolve,20));
 assert.equal((await observer.read(requestId))?.boundary,'Completion');
 await reports.flush(()=>true);
 assert.equal(sent.length,1);
 assert.equal(sent[0].data.status,'interrupted');
 await observer.track({...receipt,status:'submitting'});
 const spoof=await appendNativeHookHint(directory,{hook_event_name:'Completion',session_id:threadId,turn_id:turnId},{trackedOnly:true});
 assert.equal(spoof.status,'ignored');
 const captured=await appendNativeHookHint(directory,{hook_event_name:'Stop',session_id:threadId,turn_id:turnId,last_assistant_message:'RAW_HOOK_TEXT'},{trackedOnly:true});
 assert.equal(captured.status,'recorded');
 for(let i=0;i<35&&(await readdir(directory)).includes(captured.id+'.json');i++)await new Promise(resolve=>setTimeout(resolve,20));
 await reports.flush(()=>true);
 assert.equal(sent.length,1);
 assert.equal(sent[0].data.lastAssistantMessage,fact.lastAssistantMessage);
 assert.deepEqual(errors,[]);
});
