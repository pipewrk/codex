import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHostPins,hostAwareBroker,parseHostRoutes} from './host-dispatch.mjs';
const caller={issuer:'fixture',subject:'member'},member={username:'owner',subject:'member'};
const routes=parseHostRoutes(JSON.stringify({schemaVersion:1,routes:[{subject:caller.subject,hostId:'fedora',connectionRef:5,address:'100.99.59.98',port:18847}]}),{members:[member]});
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
 const rename={requestId,threadId:randomUUID(),operationId:'rename-fixture',title:'Native title'};
 const renamed=await tools.callTool(caller,{name:'member_thread_rename',arguments:rename});
 assert.equal(renamed.structuredContent.hostId,'fedora');
 assert.deepEqual(requests.at(-1),{name:'member_thread_rename',arguments:rename});
 assert.equal((await tools.callTool(caller,{name:'member_thread_rename',arguments:{...rename,hostId:'atlas'}})).structuredContent.status,'host_conflict');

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

test('host-local ingress defaults to itself and can select Atlas without changing the member',async t=>{
 const pins=createHostPins(':memory:');t.after(()=>pins.close());
 const atlasRoutes=parseHostRoutes(JSON.stringify({schemaVersion:1,routes:[{subject:caller.subject,hostId:'atlas',connectionRef:1,address:'100.98.11.88',port:18847}]}),{members:[member]},{localHostId:'fedora'});
 const localCalls=[],remoteCalls=[];
 const local={listTools:async()=>({tools:[{name:'member_projects',inputSchema:{type:'object',properties:{}}}]}),callTool:async(_c,p)=>{localCalls.push(p);return {structuredContent:{status:'accepted'}}}};
 const tools=hostAwareBroker({caller,token:'original',member,atlas:local,routes:atlasRoutes,pins,localHostId:'fedora',sendFactory:target=>async({request})=>{
   remoteCalls.push(target.hostId);
   const rpc=JSON.parse(request.body);
   return {statusCode:200,body:JSON.stringify({jsonrpc:'2.0',id:rpc.id,result:{structuredContent:{status:'accepted'}}})};
 }});
 const first=await tools.callTool(caller,{name:'member_projects',arguments:{}});
 assert.equal(first.structuredContent.hostId,'fedora');
 assert.equal(localCalls.length,1);
 const second=await tools.callTool(caller,{name:'member_projects',arguments:{hostId:'atlas'}});
 assert.equal(second.structuredContent.hostId,'atlas');
  assert.deepEqual(remoteCalls,['atlas']);
 assert.match((await tools.listTools(caller)).tools[0].inputSchema.properties.hostId.description,/Defaults to this ingress host \(fedora\)/);
});

test('explicit route references must be numeric native Termix connection IDs',()=>{
 assert.throws(()=>parseHostRoutes(JSON.stringify({schemaVersion:1,routes:[{subject:caller.subject,hostId:'fedora',connectionRef:'jasonjn-profile',address:'100.99.59.98',port:18847}]}),{members:[member]}),/invalid remote host route/);
});

test('fixed peer registration enables remote dispatch and withdrawal preserves the original request pin',async t=>{
 const pins=createHostPins(':memory:');t.after(()=>pins.close());
 const requestId=randomUUID(),forwarded=[],local=[];
 const atlas={callTool:async(_c,p)=>{
  local.push(p.name);
  return {structuredContent:{status:p.name==='member_result'?'not_found':'available'}};
 }};
 const peer={subject:caller.subject,hostId:'fedora',address:'100.99.59.98',port:18847};
 const parse=(record=peer)=>parseHostRoutes(JSON.stringify({schemaVersion:1,routes:[record]}),{members:[member]});
 for(const patch of [{subject:'other'},{address:'100.128.0.1'},{port:22},{connectionRef:'tailnet:100.99.59.98:18847'}]) {
  assert.throws(()=>parse({...peer,...patch}),/invalid remote host route/);
 }
 const make=routes=>hostAwareBroker({caller,token:'original',member,atlas,routes,pins,sendFactory:target=>async({request})=>{
  assert.equal(target.address,peer.address);
  assert.equal(request.headers.authorization,'Bearer original');
  const rpc=JSON.parse(request.body);
  forwarded.push(rpc.params.name);
  return {statusCode:200,body:JSON.stringify({jsonrpc:'2.0',id:rpc.id,result:{structuredContent:{status:'accepted'}}})};
 }});
 const invoke=(routes,name,args={})=>make(routes).callTool(caller,{name,arguments:args});
 assert.equal((await invoke([], 'member_hosts')).structuredContent.hosts.length,1);
 assert.equal((await invoke(null,'member_hosts')).structuredContent.reason,'host_registry_unavailable');
 assert.equal((await invoke(null,'member_projects')).structuredContent.hostId,'atlas');
 const active=parse();
 assert.equal((await invoke(active,'member_hosts')).structuredContent.hosts.length,2);
 assert.equal((await invoke(active,'member_commission',{requestId,hostId:'fedora'})).structuredContent.status,'accepted');
 assert.deepEqual(pins.read(caller,requestId),{hostId:'fedora',connectionRef:'tailnet:100.99.59.98:18847'});
 assert.equal((await invoke(null,'member_result',{requestId})).structuredContent.reason,'host_registry_unavailable');
 assert.equal((await invoke([],'member_result',{requestId})).structuredContent.reason,'unknown_host');
 assert.equal((await invoke(parse({...peer,port:18848}),'member_result',{requestId})).structuredContent.status,'host_conflict');
 assert.equal((await invoke(active,'member_result',{requestId})).structuredContent.status,'accepted');
 assert.deepEqual(forwarded,['member_commission','member_result']);
 assert.deepEqual(local,['member_projects','member_result']);
});

test('local receipt pins keep the deployed Atlas connection binding across dispatcher revisions',async t=>{
 const pins=createHostPins(':memory:');t.after(()=>pins.close());
 const retainedId=randomUUID(),newId=randomUUID(),local=[];
 const atlasMember={username:'jasonnathan',subject:caller.subject};
 assert.equal(pins.claim(caller,retainedId,{hostId:'atlas',connectionRef:'atlas-local:jasonnathan'}),true);
 const atlas={
  listTools:async()=>({tools:[]}),
  callTool:async(_c,p)=>{local.push(p);return {structuredContent:{status:p.name==='member_result'?'completed':'accepted'}}},
 };
 const tools=hostAwareBroker({caller,token:'original',member:atlasMember,atlas,routes,pins});
 const retained=await tools.callTool(caller,{name:'member_result',arguments:{requestId:retainedId}});
 assert.equal(retained.structuredContent.status,'completed');
 assert.equal(retained.structuredContent.hostId,'atlas');
 const created=await tools.callTool(caller,{name:'member_commission',arguments:{requestId:newId}});
 assert.equal(created.structuredContent.status,'accepted');
 assert.deepEqual(pins.read(caller,newId),{hostId:'atlas',connectionRef:'atlas-local:jasonnathan'});
 assert.deepEqual(local.map(p=>p.name),['member_result','member_commission']);
});
