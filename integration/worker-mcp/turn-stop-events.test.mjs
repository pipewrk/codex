import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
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
