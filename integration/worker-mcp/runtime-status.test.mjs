import {DatabaseSync} from 'node:sqlite';
import {createCodexUsageBridge,runCodexUsageFeed} from './usage-events.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {summariseUsage,summariseRuntime,createRuntimeTools} from './runtime-status.mjs';
import {parseRuntimeInventory} from './runtime-inventory.mjs';
test('native usage has distinct nullable entitlement and account observation fields',()=>{
  const v=summariseUsage({accountId:'private',ordinaryUsageAllowed:true,rateLimits:{credits:{balance:42},primary:{usedPercent:1}}});
  assert.equal(v.accountIdentified,true);assert.equal(v.ordinaryUsageAllowed,true);assert.equal(v.status,'unknown');assert.equal(v.primary.usedPercent,1);
  assert.equal(JSON.stringify(v).includes('private'),false);assert.equal('credits' in v,false);
  assert.equal(summariseUsage({ordinaryUsageAllowed:true}).ordinaryUsageAllowed,null);
  assert.equal(summariseUsage({accountId:'x'}).accountIdentified,true);
});
test('runtime status projects health only, never paths or account usage',()=>{
  const v=summariseRuntime({userAgent:'codex/0.178.0 (Linux)',platformOs:'linux',codexHome:'/private'},123);
  assert.equal(v.version,'0.178.0');assert.equal(v.uptimeSeconds,123);
  assert.equal('ordinaryUsageAllowed' in v,false);assert.equal(JSON.stringify(v).includes('/private'),false);
});
test('distinct tools with own subject, explicit inventory authority and no selectors',async()=>{
  let health=0,usage=0,inventory=0,admin=true;
  const tools=createRuntimeTools({subject:'a',read:async()=>{health++;return {online:true}},
      readUsage:async()=>{usage++;return {available:true}},readInventory:async()=>{inventory++;return {runtimes:[]}},
      mayReadInventory:()=>admin});
  assert.equal((await tools.listTools({subject:'b'})).tools.length,0);
  assert.deepEqual((await tools.listTools({subject:'a'})).tools.map(t=>t.name),['runtime_status','account_usage','estate_runtimes']);
  for(const [subject,name,args] of [['b','runtime_status',{}],['b','account_usage',{}],['a','account_usage',{account:'foreign'}],['a','runtime_status',{socket:'/tmp/foreign'}],['a','worker_commission',{}],['a','estate_usage',{}]])
    assert.equal((await tools.callTool({subject},{name,arguments:args})).isError,true);
  assert.equal(health+usage+inventory,0);
  assert.equal((await tools.callTool({subject:'a'},{name:'runtime_status'})).structuredContent.online,true);
  assert.equal(health,1);assert.equal(usage,0);
  assert.equal((await tools.callTool({subject:'a'},{name:'account_usage'})).structuredContent.available,true);
  assert.equal(usage,1);
  assert.equal((await tools.callTool({subject:'a'},{name:'estate_runtimes'})).isError,false);
  admin=false;assert.equal((await tools.callTool({subject:'a'},{name:'estate_runtimes'})).isError,true);
  assert.equal(inventory,1);
});
test('inventory distinguishes last verified release from current desired and stale observations',()=>{
  const now=Date.now(),desired='0.178.0-'+'a'.repeat(16)+'-'+'b'.repeat(12);
  const data={schemaVersion:1,observedAt:new Date(now-31*60*1000).toISOString(),desiredRelease:desired,
    runtimes:[{runtimeId:'atlas-primary',host:'atlas',appliedRelease:desired,verification:'verified',accountId:'private'},
      {runtimeId:'atlas-chris',host:'atlas',appliedRelease:desired,verification:'deferred'}]};
  const v=parseRuntimeInventory(JSON.stringify(data),now);
  assert.equal(v.stale,true);assert.equal(v.runtimes[0].converged,true);assert.equal(v.runtimes[1].converged,false);
  assert.equal(JSON.stringify(v).includes('private'),false);
  assert.throws(()=>parseRuntimeInventory(JSON.stringify({...data,runtimes:[data.runtimes[0],data.runtimes[0]]}),now));
});

const jasonUsage={issuer:'https://id.fixture.invalid',subject:'jason-fixture',ownerFingerprint:'a'.repeat(64)};
const chrisUsage={issuer:jasonUsage.issuer,subject:'chris-fixture',ownerFingerprint:'b'.repeat(64)};
const usageCapabilities={contract:'federation/1',durable:true};
const quota=(usedPercent,windowDurationMins,resetsAt)=>({usedPercent,windowDurationMins,resetsAt});
const baseline=window=>({rateLimitsByLimitId:{codex:{primary:window,secondary:null}}});
const update=(primary,secondary=null,limitId='codex')=>({
 method:'account/rateLimits/updated',params:{rateLimits:{limitId,primary,secondary}}
});
const stored={state:'stored',sequence:1,stream:'EVENTS',duplicate:false};

test('quota notifications classify documented durations and preserve sparse or unavailable windows',async()=>{
 const db=new DatabaseSync(':memory:');
 const events=[];
 const bridge=createCodexUsageBridge({db,member:jasonUsage,thresholds:[80,100],
  events:{capabilities:usageCapabilities,publish:async e=>{events.push(e);return stored}}
 });
 try{
  assert.equal(bridge.update(update(quota(85,10080,101)),jasonUsage),null);
  assert.deepEqual(bridge.read(baseline(quota(64,10080,101)),jasonUsage),{
   five_hour:{state:'unavailable'},weekly:{state:'available',usedPercent:64,resetsAt:101}
  });
  assert.equal(bridge.update(update(quota(99,10080,101),null,'other-model'),jasonUsage),null);
  assert.deepEqual(bridge.update(update(quota(89,10080,null),quota(81,300,102)),jasonUsage),{
   five_hour:{state:'available',usedPercent:81,resetsAt:102},weekly:{state:'available',usedPercent:89,resetsAt:101}
  });
  bridge.update(update(null,quota(105,10080,101)),jasonUsage);
  bridge.update(update(quota(91,10080,101)),jasonUsage);
  bridge.read(baseline(quota(100,10080,101)),jasonUsage);
  await bridge.flush(()=>true);
  assert.deepEqual(events.map(e=>[e.data.window,e.data.threshold,e.data.resetsAt]),[
   ['five_hour',80,102],['weekly',80,101],['weekly',100,101]
  ]);
  assert.equal(new Set(events.map(e=>e.id)).size,3);
  assert.ok(events.every(e=>e.data.subject===jasonUsage.subject&&!('accountId' in e.data)));
 }finally{db.close()}
});

test('Codex usage bridge keeps Jason and Chris independent and retries exact custody after reconnect',async()=>{
 const db=new DatabaseSync(':memory:');
 const attempts=[];
 const adapter={
  capabilities:usageCapabilities,
  publish:async e=>{
   attempts.push(e);
   if(attempts.length===1)throw Error('lost response');
   if(attempts.length===2)return {state:'unconfirmed'};
   return {...stored,duplicate:true};
  }
 };
 const make=member=>createCodexUsageBridge({db,member,thresholds:[80],events:adapter});
 try{
  let jason=make(jasonUsage);const chris=make(chrisUsage);
  assert.equal(jason.read(baseline(quota(90,10080,300)),chrisUsage),null);
  assert.equal(chris.read(baseline(quota(90,10080,300)),jasonUsage),null);
  jason.read(baseline(quota(90,10080,300)),jasonUsage);
  chris.read(baseline(quota(90,10080,300)),chrisUsage);
  assert.equal(chris.update(update(quota(100,300,301)),jasonUsage),null);
  await assert.rejects(jason.flush(()=>true),/lost response/);
  jason=make(jasonUsage);
  jason.read(baseline(quota(96,10080,300)),jasonUsage);
  await jason.flush(()=>false);
  await jason.flush(()=>true);
  await jason.flush(()=>true);
  await jason.flush(()=>true);
  await chris.flush(()=>true);
  assert.equal(attempts.length,4);
  assert.deepEqual(attempts.slice(0,3),Array(3).fill(attempts[0]));
  assert.equal(attempts[0].data.subject,jasonUsage.subject);
  assert.equal(attempts[3].data.subject,chrisUsage.subject);
  assert.notEqual(attempts[3].id,attempts[0].id);
 }finally{db.close()}
});

test('one native baseline read per connection with event-driven quota publication',async()=>{
 const db=new DatabaseSync(':memory:');
 const requests=[],events=[];
 const bridge=createCodexUsageBridge({db,member:jasonUsage,thresholds:[80],
  events:{capabilities:usageCapabilities,publish:async event=>{events.push(event);return stored}}
 });
 const connect=(notifications,usage)=>({
  request:async (method,params)=>{
   requests.push([method,params]);
   return baseline(quota(usage,10080,501));
  },
  notifications
 });
 try{
  await runCodexUsageFeed({connection:connect([update(quota(90,10080,501)),{method:'thread/status/changed'}],65),
   bridge,proof:jasonUsage,isCurrent:()=>true});
  await runCodexUsageFeed({connection:connect([],92),bridge,proof:jasonUsage,isCurrent:()=>true});
  assert.deepEqual(requests,Array(2).fill(['account/rateLimits/read',{excludeResetCreditDetails:true}]));
  assert.equal(events.length,1);
  assert.equal(events[0].data.threshold,80);
 }finally{db.close()}
});
