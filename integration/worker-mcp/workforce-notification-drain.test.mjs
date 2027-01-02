import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createWorkNotificationDrain} from './workforce-notification-drain.mjs';
import {createWorkforceRequests} from './workforce-requests.mjs';

const credential='workforce-events-publisher.json';
const config={url:'https://events.realtasia.sg',user:'codex-workforce-comms.publisher',pass:'synthetic-fixture'};
const issuer='https://id.fixture.invalid';
const members=[
 {username:'sender',uid:1001,subject:'sender-fixture'},
 {username:'recipient',uid:1002,subject:'r'.repeat(255)}
];
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'workforce-drain-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}
const store=directory=>createWorkforceRequests({
 databasePath:join(directory,'workforce.sqlite'),policy:{issuer,members},isCurrent:()=>true
});
async function queue(ledger){
 const requestId=randomUUID();
 await ledger.callTool({issuer,subject:members[0].subject},{name:'workforce_request',arguments:{
  requestId,recipient:members[1].username,projectRef:'fixture-project',brief:'Private fixture brief'
 }});
 return {requestId,subject:members[1].subject,stage:'offered'};
}
const put=(dir,value)=>writeFile(join(dir,credential),JSON.stringify(value),{mode:0o600});

test('ingress composition uses Unix with no opt-in and packages an explicit systemd binding',async t=>{
 const dir=await fixture(t);
 const ledger=store(dir);
 try{
  const event=await queue(ledger);
  const seen=[];
  const status=[];
  await writeFile(join(dir,'other-credential'),'irrelevant');
  const drain=createWorkNotificationDrain(ledger,{directory:dir,required:false,
   legacySender:async row=>{seen.push(row);return true},onStatus:value=>status.push(value)
  });
  await drain();
  assert.deepEqual(seen,[event]);
  assert.deepEqual(status,[]);
  assert.deepEqual(ledger.pendingNotifications(),[]);
 }finally{ledger.close();}
 const dropIn=await readFile(new URL('./systemd/opt-in/65-workforce-events.conf',import.meta.url),'utf8');
 assert.match(dropIn,/^Environment=CODEX_WORKFORCE_EVENTS_REQUIRED=1$/m);
 assert.match(dropIn,/^LoadCredential=workforce-events-publisher\.json:\/srv\/events\.realtasia\.sg\/private\/credentials\/codex-workforce-comms\/publisher\.json$/m);
});

test('configured missing credentials, wrong endpoint, wrong role and foreign host all hold the outbox',async t=>{
 const dir=await fixture(t);
 const ledger=store(dir);
 const status=[];
 const options={directory:dir,required:true,onStatus:value=>status.push(value),
  legacySender(){assert.fail('configured ingress selected the Unix transport')}
 };
 t.mock.method(globalThis,'fetch',()=>assert.fail('invalid binding contacted Events'));
 try{
  const event=await queue(ledger);
  assert.equal(createWorkNotificationDrain(ledger,options),null);
  for(const invalid of [
   {...config,url:'http://127.0.0.1:18842'},
   {...config,url:'https://events.realtasia.sg/alternate'},
   {...config,user:'codex-workforce-comms.subscriber'},
   {...config,user:'atlas-integration.publisher'},
   {...config,pass:''}
  ]){
   await put(dir,invalid);
   assert.equal(createWorkNotificationDrain(ledger,{...options,required:false}),null);
  }
  await writeFile(join(dir,credential),'{malformed');
  assert.equal(createWorkNotificationDrain(ledger,options),null);
  await put(dir,config);
  assert.equal(createWorkNotificationDrain(ledger,{...options,hostId:'fedora'}),null);
  assert.deepEqual(status,Array(8).fill('configuration_blocked'));
  assert.deepEqual(ledger.pendingNotifications(),[event]);
 }finally{ledger.close();}
});

test('locked SDK retains uncertain custody and retries the same occurrence after ingress restart',async t=>{
 const dir=await fixture(t);
 await put(dir,config);
 let ledger=store(dir);
 const sent=[];
 const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
 t.mock.method(globalThis,'fetch',async (url,request)=>{
  assert.equal(url.href,'https://events.realtasia.sg/v1/events');
  assert.equal(request.method,'POST');
  assert.equal(request.redirect,'error');
  assert.ok(request.headers.authorization==='Basic '+Buffer.from(config.user+':'+config.pass).toString('base64'),
   'SDK uses the fixture publisher credential');
  sent.push(JSON.parse(request.body));
  if(sent.length===1)throw Error('lost response after storage');
  if(sent.length===2)return response({error:'BROKER_UNAVAILABLE'},503);
  if(sent.length===3)return response({state:'stored',sequence:0,stream:'EVENTS',duplicate:false});
  return response({state:'stored',sequence:8,stream:'EVENTS',duplicate:true});
 });
 const status=[];
 const options={directory:dir,required:true,onStatus:value=>status.push(value),
  legacySender(){assert.fail('uncertain custody fell back to the Unix transport')}
 };
 try{
  const event=await queue(ledger);
  await createWorkNotificationDrain(ledger,options)();
  assert.deepEqual(ledger.pendingNotifications(),[event]);
  ledger.close();
  ledger=store(dir);
  const drain=createWorkNotificationDrain(ledger,options);
  for(let i=0;i<2;i++){
   await drain();
   assert.deepEqual(ledger.pendingNotifications(),[event]);
  }
  await drain();
  assert.deepEqual(ledger.pendingNotifications(),[]);
  assert.equal(sent[0].source,'urn:realtasia:codex:atlas:workforce');
  assert.equal(sent[0].type,'sg.realtasia.codex.workforce.notification.v1');
  assert.deepEqual(sent[0].data,event);
  assert.deepEqual(sent,Array(4).fill(sent[0]));
  assert.deepEqual(status,['custody_unconfirmed','custody_unconfirmed','custody_recovered']);
 }finally{ledger.close();}
});
