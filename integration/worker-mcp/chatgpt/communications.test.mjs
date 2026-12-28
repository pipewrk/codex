import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnCommunications} from './communications.mjs';

function fixture(overrides={}) {
 const calls=[];
 const result={issuer:'https://id.realtasia.sg',subject:'owner',inbox_id:'inbox'};
 const control={
  async request(method,args){
   calls.push({method,args});
   if(method==='initialize')return {codexHome:'/home/fixture/.codex'};
   if(method==='thread/start')return {thread:{id:'empty-context',ephemeral:true,turns:[]}};
   if(method==='mcpServer/tool/call')return {structuredContent:result,_meta:{private:'never returned'}};
   if(method==='thread/unsubscribe')return {status:'unsubscribed'};
   throw Error('Unexpected method');
  },
  notify(method,args){calls.push({method,args})},
  close(){calls.push({method:'close'})},
  ...overrides
 };
 let connections=0;
 const client=createOwnCommunications({home:'/home/fixture',cwd:'/srv/codex/current',
  connectControl:async path=>{connections++;assert.equal(path,'/home/fixture/.codex/app-server-control/app-server-control.sock');return control}
 });
 return {client,calls,result,get connections(){return connections}};
}
test('native owner connection reuses one empty context with no model turn or credential copy',async()=>{
 const f=fixture();
 const replies=await Promise.all([f.client.route({inbox_id:'one'}),f.client.route({inbox_id:'two',message_id:'m'})]);
 assert.deepEqual(replies,[f.result,f.result]);assert.equal(f.connections,1);
 const methods=f.calls.map(x=>x.method);
 assert.equal(methods.filter(m=>m==='thread/start').length,1);
 assert.equal(methods.includes('turn/start'),false);
 assert.deepEqual(f.calls.filter(c=>c.method==='mcpServer/tool/call').map(c=>c.args),[
  {threadId:'empty-context',server:'codex_apps',tool:'telegram_chatgpt.assistant_route',arguments:{inbox_id:'one'}},
  {threadId:'empty-context',server:'codex_apps',tool:'telegram_chatgpt.assistant_route',arguments:{inbox_id:'two',message_id:'m'}}
 ]);
 await f.client.close();
 assert.equal(f.calls.at(-2).method,'thread/unsubscribe');assert.equal(f.calls.at(-1).method,'close');
});
test('wrong native home is rejected before any MCP call',async()=>{
 const f=fixture({request:async()=>({codexHome:'/home/other/.codex'})});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'wrong_native_home'});
 assert.equal(f.calls.some(c=>c.method==='mcpServer/tool/call'),false);
 assert.equal(f.calls.at(-1).method,'close');
});
test('native MCP authorisation failure closes context and next use rediscovers it without replay',async()=>{
 let toolCalls=0;
 const f=fixture({request:async(method)=>{
  if(method==='initialize')return {codexHome:'/home/fixture/.codex'};
  if(method==='thread/start')return {thread:{id:'empty',ephemeral:true,turns:[]}};
  if(method==='mcpServer/tool/call'){toolCalls++;return toolCalls===1?{isError:true,content:[{type:'text',text:'private diagnostic'}]}:{structuredContent:{subject:'owner'}}}
  return {};
 }});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'communications_authorisation_unavailable'});
 assert.equal(toolCalls,1);
 assert.deepEqual(await f.client.route({inbox_id:'one'}),{subject:'owner'});
 assert.equal(f.connections,2);assert.equal(toolCalls,2);
 await f.client.close();
});
test('a context containing model turns is rejected',async()=>{
 const f=fixture({request:async method=>method==='initialize'?{codexHome:'/home/fixture/.codex'}:{thread:{id:'nonempty',ephemeral:true,turns:[{}]}}});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'invalid_native_context'});
});
