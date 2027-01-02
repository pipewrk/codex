import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnCommunications} from './communications.mjs';
import {NativeChatError} from './rpc.mjs';

function routeTool(namespace, meta = {}) {
 const name=namespace+'.assistant_route';
 return [name,{name,_meta:{connector_id:'connected-'+namespace,...meta}}];
}
function page(names=['telegram_chatgpt'],extra={}) {
 return {data:[{name:'codex_apps',tools:Object.fromEntries(names.map(name=>routeTool(name)))}],nextCursor:null,...extra};
}
function fixture({catalogue=()=>page(),invoke,result:provided,initialize,thread}={}) {
 const calls=[],result=provided??{issuer:'https://id.realtasia.sg',subject:'owner',inbox_id:'inbox'};
 let connections=0;
 const client=createOwnCommunications({home:'/home/fixture',cwd:'/srv/codex/current',
  connectControl:async path=>{
   connections++;const connection=connections;
   assert.equal(path,'/home/fixture/.codex/app-server-control/app-server-control.sock');
   return {
    async request(method,args){
     calls.push({method,args,connection});
     if(method==='initialize')return initialize??{codexHome:'/home/fixture/.codex'};
     if(method==='thread/start')return thread??{thread:{id:'empty-'+connection,ephemeral:true,turns:[]}};
     if(method==='mcpServerStatus/list')return catalogue(args,connection);
     if(method==='mcpServer/tool/call')return invoke?invoke(args,connection):{structuredContent:result,_meta:{private:'not returned'}};
     if(method==='thread/unsubscribe')return {status:'unsubscribed'};
     throw Error('Unexpected method: '+method);
    },
    notify(method,args){calls.push({method,args,connection})},
    close(){calls.push({method:'close',connection})}
   };
  }
 });
 return {client,calls,result,get connections(){return connections}};
}
for(const namespace of ['telegram_chatgpt','realtasia_telegram']){
 test('owner catalogue resolves '+namespace+' and concurrent reads reuse one empty context',async()=>{
  const f=fixture({catalogue:()=>page([namespace])});
  const replies=await Promise.all([f.client.route({inbox_id:'one'}),f.client.route({inbox_id:'two',message_id:'m'})]);
  assert.deepEqual(replies,[f.result,f.result]);assert.equal(f.connections,1);
  assert.equal(f.calls.filter(c=>c.method==='mcpServerStatus/list').length,1);
  assert.deepEqual(f.calls.find(c=>c.method==='mcpServerStatus/list').args,{
   threadId:'empty-1',serverName:'codex_apps',detail:'toolsAndAuthOnly'
  });
  assert.deepEqual(f.calls.filter(c=>c.method==='mcpServer/tool/call').map(c=>c.args),[
   {threadId:'empty-1',server:'codex_apps',tool:namespace+'.assistant_route',arguments:{inbox_id:'one'}},
   {threadId:'empty-1',server:'codex_apps',tool:namespace+'.assistant_route',arguments:{inbox_id:'two',message_id:'m'}}
  ]);
  assert.equal(f.calls.some(c=>c.method==='turn/start'),false);
  await f.client.close();
  assert.equal(f.calls.at(-2).method,'thread/unsubscribe');assert.equal(f.calls.at(-1).method,'close');
 });
}
test('discovery uses the current native context and completes advertised pagination',async()=>{
 const f=fixture({catalogue:args=>args.cursor?page(['owner_connection']):page([],{nextCursor:'next'})});
 await f.client.route({inbox_id:'one'});
 assert.deepEqual(f.calls.filter(c=>c.method==='mcpServerStatus/list').map(c=>c.args.cursor),[undefined,'next']);
 assert.equal(f.calls.find(c=>c.method==='mcpServer/tool/call').args.tool,'owner_connection.assistant_route');
 await f.client.close();
});
test('two connected route operations are ambiguous even when found on separate pages',async()=>{
 const f=fixture({catalogue:args=>args.cursor?page(['second']):page(['first'],{nextCursor:'next'})});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'communications_connection_ambiguous'});
 assert.equal(f.calls.some(c=>c.method==='mcpServer/tool/call'),false);
 assert.equal(f.calls.at(-2).method,'thread/unsubscribe');assert.equal(f.calls.at(-1).method,'close');
});
test('missing route does not fall back to a guessed namespace',async()=>{
 const f=fixture({catalogue:()=>page([])});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'communications_connection_unavailable'});
 assert.equal(f.calls.some(c=>c.method==='mcpServer/tool/call'),false);
});
test('other servers, synthetic links and unrelated operation names are not route candidates',async()=>{
 const f=fixture({catalogue:()=>({
  data:[
   {name:'unrelated',tools:Object.fromEntries([routeTool('unrelated')])},
   {name:'codex_apps',tools:{
    ...Object.fromEntries([routeTool('synthetic',{_codex_apps:{synthetic_link:true}})]),
    'lookalike.assistant_route_extra':{name:'lookalike.assistant_route_extra',_meta:{connector_id:'lookalike'}},
    'unbound.assistant_route':{name:'unbound.assistant_route'}
   }}
  ],nextCursor:null
 })});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'communications_connection_unavailable'});
 assert.equal(f.calls.some(c=>c.method==='mcpServer/tool/call'),false);
});
test('native camel-case connector metadata remains supported',async()=>{
 const name='owner_app.assistant_route';
 const f=fixture({catalogue:()=>({data:[{name:'codex_apps',tools:{[name]:{name,_meta:{connectorId:'native-connector'}}}}],nextCursor:null})});
 await f.client.route({inbox_id:'one'});
 assert.equal(f.calls.find(c=>c.method==='mcpServer/tool/call').args.tool,name);
 await f.client.close();
});
for(const kind of ['repeated cursor','tool discovery error']){
 test('incomplete catalogue fails without dispatch: '+kind,async()=>{
  const f=fixture({catalogue:()=>kind==='repeated cursor'?page(['owner'],{nextCursor:'repeat'}):
   {data:[{name:'codex_apps',toolsError:{message:'private'},tools:Object.fromEntries([routeTool('owner')])}],nextCursor:null}});
  await assert.rejects(f.client.route({inbox_id:'one'}),{code:'communications_discovery_unavailable'});
  assert.equal(f.calls.some(c=>c.method==='mcpServer/tool/call'),false);
  assert.ok(f.calls.filter(c=>c.method==='mcpServerStatus/list').length<=2);
 });
}
test('failed native call is not replayed and next use discovers the refreshed owner alias',async()=>{
 const f=fixture({
  catalogue:(_args,connection)=>page([connection===1?'old_alias':'new_alias']),
  invoke:(_args,connection)=>{
   if(connection===1)throw new NativeChatError('native_rpc_error','Unknown tool');
   return {structuredContent:{subject:'owner'}};
  }
 });
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'native_rpc_error'});
 assert.equal(f.calls.filter(c=>c.method==='mcpServer/tool/call').length,1);
 assert.deepEqual(await f.client.route({inbox_id:'one'}),{subject:'owner'});
 assert.equal(f.connections,2);
 assert.deepEqual(f.calls.filter(c=>c.method==='mcpServer/tool/call').map(c=>c.args.tool),['old_alias.assistant_route','new_alias.assistant_route']);
 await f.client.close();
});
test('wrong native home is rejected before discovery or MCP access',async()=>{
 const f=fixture({initialize:{codexHome:'/home/other/.codex'}});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'wrong_native_home'});
 assert.equal(f.calls.some(c=>['mcpServerStatus/list','mcpServer/tool/call'].includes(c.method)),false);
 assert.equal(f.calls.at(-1).method,'close');
});
test('native authorisation failure closes connection and hides private diagnostics',async()=>{
 const f=fixture({invoke:()=>({isError:true,content:[{type:'text',text:'private diagnostic'}]})});
 await assert.rejects(f.client.route({inbox_id:'one'}),error=>
  error.code==='communications_authorisation_unavailable'&&!error.message.includes('private diagnostic'));
 assert.equal(f.calls.filter(c=>c.method==='mcpServer/tool/call').length,1);
 assert.equal(f.calls.at(-1).method,'close');
});
test('a context containing model turns is rejected before discovery',async()=>{
 const f=fixture({thread:{thread:{id:'nonempty',ephemeral:true,turns:[{}]}}});
 await assert.rejects(f.client.route({inbox_id:'one'}),{code:'invalid_native_context'});
 assert.equal(f.calls.some(c=>c.method==='mcpServerStatus/list'),false);
});

test('progress can only call operations discovered on the original connected route',async()=>{
 const tools=Object.fromEntries(['assistant_route','assistant_send','assistant_history'].map(method=>{
  const name='office.'+method;
  return [name,{name,_meta:{connector_id:method==='assistant_history'?'other':'original'}}];
 }));
 const f=fixture({catalogue:()=>({data:[{name:'codex_apps',tools}]})});
 await f.client.assistant_send({message_id:'fixture'});
 await assert.rejects(f.client.assistant_history({conversation_id:'fixture'}),/Missing connected operation/);
 const called=f.calls.filter(x=>x.method==='mcpServer/tool/call');
 assert.deepEqual(called.map(x=>x.args.tool),['office.assistant_send']);
 assert.equal(f.calls.some(x=>x.method==='turn/start'),false);
 await f.client.close();
});

test('disconnected owner route reads rediscover once while sends never replay',async()=>{
 const tools=Object.fromEntries(['assistant_route','assistant_send','assistant_history'].map(method=>{
  const name='owner.'+method;
  return [name,{name,_meta:{connector_id:'owner'}}];
 }));
 const f=fixture({catalogue:()=>({data:[{name:'codex_apps',tools}]}),invoke:({tool},connection)=>{
  if(connection===1||tool.endsWith('assistant_send'))throw new NativeChatError('native_connection_lost','closed');
  return {structuredContent:{state:'active'}};
 }});
 assert.deepEqual(await f.client.route({inbox_id:'one'}),{state:'active'});
 assert.equal(f.connections,2);
 await assert.rejects(f.client.assistant_send({message_id:'one'}),{code:'native_connection_lost'});
 assert.equal(f.calls.filter(c=>c.args?.tool==='owner.assistant_send').length,1);
 await f.client.close();
});


test('registration uses only the discovered same-connector operation and never replays a disconnect',async()=>{
 const input={inbox:'work',chat_id:'exact-chat-id'};
 const catalogue=connector=>()=>({data:[{name:'codex_apps',tools:{
  'owner.assistant_route':{name:'owner.assistant_route',_meta:{connector_id:'owner'}},
  'owner.assistant_register':{name:'owner.assistant_register',_meta:{connector_id:connector}}
 }}]});
 const wrong=fixture({catalogue:catalogue('other')});
 await assert.rejects(wrong.client.assistant_register(input),{code:'communications_connection_unavailable'});
 assert.equal(wrong.calls.some(c=>c.method==='mcpServer/tool/call'),false);
 const connected=fixture({catalogue:catalogue('owner'),invoke:()=>{
  throw new NativeChatError('native_connection_lost','closed');
 }});
 await assert.rejects(connected.client.assistant_register(input),{code:'native_connection_lost'});
 const calls=connected.calls.filter(c=>c.method==='mcpServer/tool/call');
 assert.equal(connected.connections,1);
 assert.deepEqual(calls.map(c=>c.args),[{
  threadId:'empty-1',server:'codex_apps',tool:'owner.assistant_register',arguments:input
 }]);
});
