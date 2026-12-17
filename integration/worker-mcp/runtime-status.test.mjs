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
