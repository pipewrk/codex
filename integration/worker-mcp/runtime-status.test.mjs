import test from 'node:test';
import assert from 'node:assert/strict';
import {summariseUsage,createRuntimeTools} from './runtime-status.mjs';
test('native usage is returned without account ID or credits',()=>{
  const v=summariseUsage({accountId:'private',ordinaryUsageAllowed:true,rateLimits:{credits:{balance:42},primary:{usedPercent:1}}});
  assert.equal(v.identityVerified,true);assert.equal(v.ordinaryUsageAllowed,true);assert.equal(v.primary.usedPercent,1);
  assert.equal(JSON.stringify(v).includes('private'),false);assert.equal('credits' in v,false);
  assert.equal(summariseUsage({ordinaryUsageAllowed:true}).ordinaryUsageAllowed,null);
});
test('own subject only, no native socket, account selector or mutation',async()=>{
  let calls=0;const tools=createRuntimeTools({subject:'a',read:async()=>{calls++;return {online:true}}});
  assert.equal((await tools.listTools({subject:'b'})).tools.length,0);
  assert.equal((await tools.listTools({subject:'a'})).tools.length,1);
  for(const [subject,name,args] of [['b','runtime_status',{}],['a','runtime_status',{socket:'/tmp/foreign'}],['a','worker_commission',{}]])
    assert.equal((await tools.callTool({subject},{name,arguments:args})).isError,true);
  assert.equal(calls,0);
  assert.equal((await tools.callTool({subject:'a'},{name:'runtime_status'})).structuredContent.online,true);assert.equal(calls,1);
});
