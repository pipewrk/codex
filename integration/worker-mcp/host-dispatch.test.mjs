import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHostPins,hostAwareBroker,parseHostRoutes} from './host-dispatch.mjs';
const caller={issuer:'fixture',subject:'member'},member={username:'owner',subject:'member'};
const routes=parseHostRoutes(JSON.stringify({schemaVersion:1,routes:[{subject:caller.subject,hostId:'fedora',connectionRef:'fedora-tailnet-owner',address:'100.99.59.98',port:18847}]}),{members:[member]});
test('single ingress exposes host selection, pins remote requests and never moves a continuation',async t=>{
 const pins=createHostPins(':memory:');t.after(()=>pins.close());
 const requests=[],local=[];
 const atlas={listTools:async()=>({tools:[{name:'member_projects',inputSchema:{type:'object',properties:{}}}]}),callTool:async(c,p)=>{local.push(p);return {structuredContent:{status:p.name==='member_result'?'not_found':'accepted'}}}};
 const tools=hostAwareBroker({caller,token:'original',member,atlas,routes,pins,sendFactory:target=>async({route,request})=>{
  assert.equal(target.hostId,'fedora');assert.equal(route.hostId,'fedora');
  assert.equal(request.headers.authorization,'Bearer original');
  const rpc=JSON.parse(request.body);requests.push(rpc.params);
  return {statusCode:200,body:JSON.stringify({jsonrpc:'2.0',id:rpc.id,result:{structuredContent:{status:'accepted'}}})};
 }});
 assert.ok((await tools.listTools(caller)).tools[0].inputSchema.properties.hostId);
 assert.equal((await tools.callTool(caller,{name:'member_hosts'})).structuredContent.hosts.length,2);
 const requestId=randomUUID();
 const out=await tools.callTool(caller,{name:'member_commission',arguments:{hostId:'fedora',requestId}});
 assert.equal(out.structuredContent.hostId,'fedora');assert.equal(local[0].name,'member_result');
 assert.equal(requests[0].arguments.hostId,undefined);
 assert.equal((await tools.callTool(caller,{name:'member_result',arguments:{requestId}})).structuredContent.hostId,'fedora');
 assert.equal((await tools.callTool(caller,{name:'member_resume',arguments:{requestId,hostId:'atlas'}})).structuredContent.status,'host_conflict');
 assert.equal((await tools.callTool(caller,{name:'member_commission',arguments:{requestId:randomUUID(),continueFrom:requestId}})).structuredContent.hostId,'fedora');
 assert.equal((await tools.callTool(caller,{name:'member_result',arguments:{requestId:randomUUID(),hostId:'fedora'}})).structuredContent.status,'host_conflict');
 assert.equal((await tools.callTool(caller,{name:'member_projects',arguments:{hostId:'oci'}})).structuredContent.status,'host_unavailable');
 assert.equal((await tools.callTool(caller,{name:'member_projects',arguments:{}})).structuredContent.hostId,'atlas');
});
test('legacy Atlas receipt prevents duplicate remote placement; other subjects cannot route',async t=>{
 const pins=createHostPins(':memory:');t.after(()=>pins.close());
 const atlas={callTool:async()=>({structuredContent:{status:'accepted'}})};
 const make=c=>hostAwareBroker({caller:c,token:'original',member,atlas,routes,pins,sendFactory:()=>async()=>{throw Error('unexpected dispatch')}});
 const result=await make(caller).callTool(caller,{name:'member_commission',arguments:{hostId:'fedora',requestId:randomUUID()}});
 assert.equal(result.structuredContent.status,'host_conflict');
 const other={...caller,subject:'other'};
 assert.equal((await make(other).callTool(other,{name:'member_projects',arguments:{hostId:'fedora'}})).structuredContent.status,'host_unavailable');
});
