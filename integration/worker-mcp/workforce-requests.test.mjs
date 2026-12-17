import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {createWorkerMcpHttp} from './http.mjs';
import {brokerTools,composeIngressTools} from './ingress-tools.mjs';
const issuer='https://id.fixture.invalid',resource='https://codex.fixture.invalid/mcp',scopes=['fixture:workers'];
const members=['a','b','c'].map((username,i)=>({username,subject:'subject-'+i,uid:1001+i}));
const policy={issuer,members}, [a,b,c]=members.map(m=>({issuer,subject:m.subject}));
const invoke=(w,c,name,args={})=>w.callTool(c,{name,arguments:args});
test('durable independently accepted requests, exact replay and terminal outcome',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-requests-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true};
 let w=createWorkforceRequests(opts);
 try{
  const args={requestId:randomUUID(),recipient:'b',projectRef:'project/task',brief:'Independently review the documentation.'};
  const call=(c,n,x)=>invoke(w,c,n,x);
  assert.equal((await call(a,'workforce_request',args)).structuredContent.status,'pending');
  assert.equal((await call(a,'workforce_request',args)).structuredContent.status,'pending');
  assert.equal((await call(a,'workforce_request',{...args,brief:'changed'})).isError,true);
  assert.equal((await call(a,'workforce_request',{...args,recipient:'c'})).isError,true);
  assert.equal((await call(c,'workforce_read',{requestId:args.requestId})).isError,true);
  assert.deepEqual((await call(c,'workforce_inbox')).structuredContent.requests,[]);
  assert.equal((await call(a,'workforce_accept',{requestId:args.requestId,decision:'accept'})).isError,true);
  assert.equal((await call(b,'workforce_report',{requestId:args.requestId,outcome:'completed',report:'premature'})).isError,true);
  const accept=await Promise.all([call(b,'workforce_accept',{requestId:args.requestId,decision:'accept'}),call(b,'workforce_accept',{requestId:args.requestId,decision:'accept'})]);
  assert.ok(accept.every(x=>x.structuredContent.status==='accepted'));
  assert.equal((await call(a,'workforce_cancel',{requestId:args.requestId})).isError,true);
  assert.equal((await call(b,'workforce_accept',{requestId:args.requestId,decision:'decline'})).isError,true);
  w.close();w=createWorkforceRequests(opts);
  assert.equal((await call(a,'workforce_read',{requestId:args.requestId})).structuredContent.status,'accepted');
  assert.equal((await call(a,'workforce_report',{requestId:args.requestId,outcome:'completed',report:'forged'})).isError,true);
  const failed={requestId:args.requestId,outcome:'failed',report:'Unable to finish'};
  assert.equal((await call(b,'workforce_report',failed)).structuredContent.status,'failed');
  assert.equal((await call(b,'workforce_report',failed)).structuredContent.status,'failed');
  assert.equal((await call(a,'workforce_read',{requestId:args.requestId})).structuredContent.report,'Unable to finish');
  assert.equal((await call(b,'workforce_accept',{requestId:args.requestId,decision:'accept'})).isError,true);
  assert.equal((await call(a,'workforce_request',args)).structuredContent.status,'failed');
  const next={...args,requestId:randomUUID()};
  assert.equal((await call(a,'workforce_request',next)).structuredContent.status,'pending');
  assert.equal((await call(a,'workforce_cancel',{requestId:next.requestId})).structuredContent.status,'cancelled');
  assert.equal((await call(b,'workforce_accept',{requestId:next.requestId,decision:'accept'})).isError,true);
 }finally{w.close()}
});
test('SDK ingress merges voluntary requests with the original caller-bound broker',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-http-')),socketPath=join(dir,'member.sock');
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const w=createWorkforceRequests({databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true});
 let nativeCalls=0,valid=true;
 const own=createWorkerMcpHttp({resource,issuer,scopes,authenticate:async token=>token==='token-a'?a:null,
 tools:{listTools:async()=>({tools:[{name:'runtime_status',description:'Own runtime',inputSchema:{type:'object'}}]}),
 callTool:async caller=>{nativeCalls++;assert.equal(caller.subject,a.subject);return {content:[{type:'text',text:'ok'}],structuredContent:{online:true}}}}});
 own.listen(socketPath);await once(own,'listening');
 const ingress=createWorkerMcpHttp({resource,issuer,scopes,maxRequestBytes:1024*1024,
   authenticate:async token=>valid?({'token-a':a,'token-b':b,'token-c':c}[token]??null):null,
   prepareTools:(caller,token)=>composeIngressTools(w,brokerTools({socketPath,token,timeoutMs:2000}))});
 ingress.listen(0,'127.0.0.1');await once(ingress,'listening');
 const url='http://127.0.0.1:'+ingress.address().port+'/mcp';
 const call=async(token,method,params={})=>{const r=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});return {status:r.status,body:await r.json()}};
 const run=async(token,name,args={})=>(await call(token,'tools/call',{name,arguments:args})).body.result;
 try{
  const catalogue=(await call('token-a','tools/list')).body.result.tools;
  assert.ok(catalogue.some(t=>t.name==='runtime_status'));
  assert.ok(catalogue.some(t=>t.name==='workforce_request'));
  assert.equal((await run('token-a','runtime_status')).structuredContent.online,true);
  const requestId=randomUUID(),args={requestId,recipient:'b',projectRef:'fixture/task',brief:'Check this project.'};
  assert.equal((await run('token-a','workforce_request',args)).structuredContent.status,'pending');
  assert.equal((await run('token-a','workforce_accept',{requestId,decision:'accept'})).isError,true);
  assert.equal((await run('token-c','workforce_read',{requestId})).isError,true);
  assert.equal((await run('token-b','workforce_accept',{requestId,decision:'accept'})).structuredContent.status,'accepted');
  assert.equal((await run('token-b','workforce_report',{requestId,outcome:'completed',report:'Verified'})).structuredContent.status,'completed');
  assert.equal((await run('token-a','workforce_read',{requestId})).structuredContent.report,'Verified');
  assert.equal(nativeCalls,1,'work request operations never invoke a native broker');
  assert.equal((await call('bad','tools/list')).status,401);
  valid=false;assert.equal((await call('token-a','tools/list')).status,401);
 }finally{ingress.closeAllConnections();own.closeAllConnections();await Promise.all([new Promise(r=>ingress.close(r)),new Promise(r=>own.close(r))]);w.close()}
});
