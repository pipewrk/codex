import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {parseIdentityPolicy} from './identity-policy.mjs';
import {createWorkNotificationPublisher,publishWorkNotifications,workforceNotificationEvent} from './workforce-notifications.mjs';
import {createWorkerMcpHttp} from './http.mjs';
import {brokerTools,composeIngressTools} from './ingress-tools.mjs';
const issuer='https://id.fixture.invalid',resource='https://codex.fixture.invalid/mcp',scopes=['fixture:workers'];
const members=['a','b','c'].map((username,i)=>({username,subject:'subject-'+i,uid:1001+i}));
const policy={issuer,members}, [a,b,c]=members.map(m=>({issuer,subject:m.subject}));
const invoke=(w,c,name,args={})=>w.callTool(c,{name,arguments:args});
const availableBroker={callTool:async(_c,req)=>{assert.equal(req.name,'account_usage');return {structuredContent:{available:true,accountIdentified:true,status:'ordinary_allowed'}};}};
const admit=(w,c,sessionId,broker=availableBroker)=>w.callTool(c,{name:'workforce_session_admission',arguments:{sessionId}},broker);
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

test('browser confirmation is bound to the recipient and exact brief, and survives restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-browser-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true};
 let w=createWorkforceRequests(opts);
 const {createWorkforceBrowser}=await import('./workforce-browser.mjs');
 let clock=1000;
 const server=createWorkforceBrowser({requests:w,authenticate:async token=>({a,b,c}[token]??null),now:()=>clock});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const post=async(actor,path,body={})=>{
  const res=await fetch('http://127.0.0.1:'+server.address().port+path,{method:'POST',headers:{authorization:'Bearer '+actor,'content-type':'application/json'},body:JSON.stringify(body)});
  return {status:res.status,data:await res.json()};
 };
 try{
  const requestId=randomUUID();
  await invoke(w,a,'workforce_request',{requestId,recipient:'b',projectRef:'fixture/docs',brief:'Review and report independently.'});
  assert.equal((await post('bad','/inbox')).status,403);
  assert.equal((await post('c','/read',{requestId})).status,404);
  assert.equal((await post('a','/read',{requestId})).data.challenge,undefined);
  const offer=(await post('b','/read',{requestId})).data;
  assert.ok(offer.challenge);assert.ok(offer.briefDigest);
  const confirm={requestId,challenge:offer.challenge,briefDigest:offer.briefDigest,decision:'accept'};
  assert.equal((await post('a','/decide',confirm)).status,403);
  assert.equal((await post('b','/decide',{...confirm,briefDigest:'changed'})).status,403);
  clock+=300001;
  assert.equal((await post('b','/decide',confirm)).status,403);
  const fresh=(await post('b','/read',{requestId})).data;
  const accepted=await post('b','/decide',{...confirm,challenge:fresh.challenge});
  assert.equal(accepted.status,200);
  assert.deepEqual(accepted.data.decisionReceipt,{requestId,issuer,subject:b.subject,briefDigest:offer.briefDigest,decision:'accept',method:'browser',decidedAt:accepted.data.updatedAt});
  assert.equal((await post('b','/decide',{...confirm,challenge:fresh.challenge})).status,403);
  const result=await invoke(w,a,'workforce_read',{requestId});assert.deepEqual(result.structuredContent.decisionReceipt,accepted.data.decisionReceipt);
  await invoke(w,b,'workforce_report',{requestId,outcome:'completed',report:'Review report'});
  assert.equal((await post('a','/read',{requestId})).data.status,'completed');
  const receipt=accepted.data.decisionReceipt;
  server.closeAllConnections();await new Promise(r=>server.close(r));w.close();w=createWorkforceRequests(opts);
  assert.deepEqual((await invoke(w,a,'workforce_read',{requestId})).structuredContent.decisionReceipt,receipt);
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}w.close();}
});

test('Hub identity is accepted only by the limited browser authority, not the worker resource',async()=>{
 const {generateKeyPair,SignJWT}=await import('jose');
 const {createWorkforceHubAuthenticator}=await import('./workforce-browser.mjs');
 const {createPocketIdAuthenticator}=await import('./pocket-id-auth.mjs');
 const {privateKey,publicKey}=await generateKeyPair('RS256');
 const client='0d82b482-20fd-4e11-a893-c35c556c4baf';
 const pol={...policy,resource,scopes,requiredGroup:'estate-members',clients:['https://client.fixture.invalid/']};
 let current=true;
 const fetcher=async()=>new Response(JSON.stringify({sub:b.subject,groups:['estate-members']}),{status:200});
 const hub=createWorkforceHubAuthenticator({policy:pol,isCurrent:()=>current,keys:publicKey,fetcher});
 const codex=createPocketIdAuthenticator({policy:pol,isCurrent:()=>current,keys:publicKey,fetcher});
 const token=async(extra={},typ='at+jwt')=>new SignJWT({sub:b.subject,client_id:client,scope:'openid profile email groups',...extra}).setProtectedHeader({alg:'RS256',typ}).setIssuer(issuer).setAudience(extra.aud??[issuer,client]).setIssuedAt().setExpirationTime('5m').sign(privateKey);
 const valid=await token();
 assert.deepEqual(await hub(valid),b);
 assert.equal(await codex(valid,{issuer,resource,scopes}),null);
 assert.equal(await hub(await token({aud:[issuer,resource]})),null);
 assert.equal(await hub(await token({sub:'unregistered'})),null);
 assert.equal(await hub(await token({scope:'openid groups'})),null);
 assert.equal(await hub(await token({},'JWT')),null);
 current=false;assert.equal(await hub(valid),null);
});

test('accepted recipient commissions exact native project and brief using only own authenticated broker',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-own-execution-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true};
 let w=createWorkforceRequests(opts);
 const requestId=randomUUID(),projectRef='native-project-id',brief='Independently review this authorised project.';
 const calls=[];
 const broker={
  listTools:async()=>({tools:[]}),
  callTool:async(c,req)=>{
   assert.equal(c.subject,b.subject);
   calls.push(req);
   const status=req.name==='member_commission'?'pending':'accepted';
   return {structuredContent:{requestId,projectId:projectRef,status,threadId:status==='pending'?null:'thread-1',turnId:status==='pending'?null:'turn-1',...(req.name==='member_result'?{turnStatus:'completed',output:'Private native output'}:{})}};
  }
 };
 const call=(c,n,args={requestId})=>composeIngressTools(w,broker).callTool(c,{name:n,arguments:args});
 try{
  const sessionId=randomUUID();
  await call(a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef,brief:'Read-only review session'});
  assert.equal((await call(b,'workforce_execute',{requestId:sessionId})).isError,true);
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  assert.equal((await call(b,'workforce_execute',{requestId:sessionId})).isError,true);
  await admit(w,b,sessionId);
  await call(a,'workforce_session_job',{requestId,sessionId,brief});
  assert.equal((await call(a,'workforce_execute')).isError,true);
  assert.equal((await call(c,'workforce_execute')).isError,true);
  assert.equal((await call(b,'workforce_execute',{requestId,brief:'changed'})).isError,true);
  assert.equal((await call(b,'workforce_resume')).isError,true);
  assert.equal(calls.length,0);
  assert.equal((await call(b,'workforce_execute')).structuredContent.status,'pending');
  assert.equal((await call(b,'workforce_execute')).structuredContent.status,'pending');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0],{name:'member_commission',arguments:{requestId,projectId:projectRef,brief}});
  w.close();w=createWorkforceRequests(opts);
  assert.equal((await call(a,'workforce_read')).structuredContent.executionReceipt.status,'pending');
  assert.equal((await call(a,'workforce_execution')).isError,true);
  assert.equal((await call(b,'workforce_resume')).structuredContent.status,'accepted');
  assert.equal((await call(b,'workforce_execution')).structuredContent.output,'Private native output');
  const seen=(await call(a,'workforce_read')).structuredContent;
  assert.equal(seen.executionReceipt.turnStatus,'completed');
  assert.equal(seen.executionReceipt.output,undefined);
  assert.equal(seen.status,'accepted','native receipt is distinct from voluntary report');
  assert.equal(calls.length,3);
 }finally{w.close();}
});

test('notification outbox follows durable assignment transitions and retries unacknowledged delivery',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-notify-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true};
 let w=createWorkforceRequests(opts);
 const requestId=randomUUID(),args={requestId,recipient:'b',projectRef:'native-project-id',brief:'Private project review'};
 try{
  await invoke(w,a,'workforce_request',args);
  await invoke(w,a,'workforce_request',args);
  assert.deepEqual(w.pendingNotifications(),[{requestId,subject:b.subject,stage:'offered'}]);
  await publishWorkNotifications(w,async()=>false);
  w.close();w=createWorkforceRequests(opts);
  assert.equal(w.pendingNotifications().length,1);
  await publishWorkNotifications(w,async e=>{assert.equal(e.subject,b.subject);assert.equal(e.brief,undefined);return true;});
  assert.deepEqual(w.pendingNotifications(),[]);
  await invoke(w,b,'workforce_accept',{requestId,decision:'accept'});
  assert.deepEqual(w.pendingNotifications(),[{requestId,subject:a.subject,stage:'accepted'}]);
 }finally{w.close();}
});

test('only Events storage custody clears the workforce outbox after restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-events-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true};
 let w=createWorkforceRequests(opts);
 const requestId=randomUUID();
 const attempts=[];
 const capabilities={contract:'federation/1',durable:true};
 const publish=createWorkNotificationPublisher({capabilities,publish:async event=>{
  attempts.push(event);
  if(attempts.length===1)throw Error('lost publish response');
  if(attempts.length===2)return {state:'stored',sequence:0,stream:'WORKFORCE',duplicate:false};
  return {state:'stored',sequence:9,stream:'WORKFORCE',duplicate:true};
 }});
 try{
  await invoke(w,a,'workforce_request',{requestId,recipient:'b',projectRef:'native-project-id',brief:'Private project review'});
  const expected=[{requestId,subject:b.subject,stage:'offered'}];
  await assert.rejects(publishWorkNotifications(w,publish),/lost publish response/);
  w.close();
  w=createWorkforceRequests(opts);
  assert.deepEqual(w.pendingNotifications(),expected);
  await publishWorkNotifications(w,publish);
  assert.deepEqual(w.pendingNotifications(),expected);
  await publishWorkNotifications(w,publish);
  assert.deepEqual(w.pendingNotifications(),[]);
  assert.deepEqual(attempts,[attempts[0],attempts[0],attempts[0]]);
  assert.deepEqual(attempts[0].data,expected[0]);
 }finally{w.close();}
});

test('Events drains policy-supported 201- and 255-unit subjects before later outbound rows',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-subjects-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const recipients=[
  {...members[1],subject:'b'.repeat(201)},
  {...members[2],subject:'c'.repeat(255)},
  {username:'last',uid:1004,subject:'last-subject'}
 ];
 const identity=parseIdentityPolicy(JSON.stringify({
  schemaVersion:1,issuer,resource,permission:'urn:fixture:codex:workers',requiredGroup:'fixture',
  clients:['https://client.fixture.invalid/client.json'],members:[members[0],...recipients]
 }));
 const w=createWorkforceRequests({databasePath:join(dir,'requests.sqlite'),policy:identity,isCurrent:()=>true});
 const subjects=[];
 const publish=createWorkNotificationPublisher({capabilities:{contract:'federation/1',durable:true},publish:async event=>{
  subjects.push(event.data.subject);
  return {state:'stored',sequence:subjects.length,stream:'WORKFORCE',duplicate:false};
 }});
 try{
  for(const m of recipients){
   await invoke(w,a,'workforce_request',{requestId:randomUUID(),recipient:m.username,projectRef:'native-project-id',brief:'Review fixture'});
  }
  const expected=recipients.map(m=>m.subject);
  assert.deepEqual(w.pendingNotifications().map(row=>row.subject),expected);
  await publishWorkNotifications(w,publish);
  assert.deepEqual(subjects,expected);
  assert.deepEqual(w.pendingNotifications(),[]);
 }finally{w.close();}
});

test('workforce event projection rejects subjects excluded by the identity policy',()=>{
 const requestId=randomUUID();
 for(const subject of [undefined,42,'','a'.repeat(256),'embedded space','newline\n','null\0','delete\x7f']){
  assert.throws(()=>workforceNotificationEvent({requestId,subject,stage:'offered'}),/Invalid workforce notification/);
 }
});

test('workforce event identity matches the existing delivery key and isolates recovery incidents',()=>{
 const requestId='01a2c000-0000-7000-8000-000000000001';
 const offered=workforceNotificationEvent({requestId,subject:'subject-fixture',stage:'offered',brief:'private'});
 assert.equal(offered.id,'3858b0780004d196603450f881fcc729e7a7436298f819fefa800c73fef6b45d');
 assert.equal(offered.source,'urn:realtasia:codex:atlas:workforce');
 assert.equal(offered.type,'sg.realtasia.codex.workforce.notification.v1');
 assert.deepEqual(offered.data,{requestId,subject:'subject-fixture',stage:'offered'});
 const recovery={requestId,subject:'subject-fixture',stage:'reauthorise'};
 assert.throws(()=>workforceNotificationEvent(recovery),/Invalid workforce notification/);
 const first='01a2c000-0000-7000-8000-000000000002';
 const second='01a2c000-0000-7000-8000-000000000003';
 const event=workforceNotificationEvent({...recovery,incident:first});
 assert.equal(event.data.incident,first);
 assert.notEqual(event.id,workforceNotificationEvent({...recovery,incident:second}).id);
 assert.notEqual(event.id,workforceNotificationEvent({...recovery,incident:first,subject:'other'}).id);
 assert.throws(()=>workforceNotificationEvent({...recovery,stage:'offered',incident:first}),/Invalid workforce notification/);
 assert.throws(()=>createWorkNotificationPublisher({capabilities:{contract:'federation/1'},publish(){}}),/Durable Federated Events/);
});

test('one durable session decision, silent repeated jobs, scoped revocation and consolidated close',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-session-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true};
 let w=createWorkforceRequests(opts);
 const call=(c,n,x)=>invoke(w,c,n,x);
 const sessionId=randomUUID(),projectRef='native-project',requestId=randomUUID();
 try{
  const open={requestId:sessionId,recipient:'b',projectRef,brief:'Review project documentation'};
  assert.equal((await call(a,'workforce_request',open)).structuredContent.kind,'session');
  const reused=(await call(a,'workforce_request',{...open,requestId:randomUUID()})).structuredContent;
  assert.equal(reused.reused,true);assert.equal(reused.requestId,sessionId);
  const distinctId=randomUUID();
  assert.equal((await call(a,'workforce_request',{...open,requestId:distinctId,brief:'Different objective'})).structuredContent.status,'pending');
  assert.equal((await call(a,'workforce_request',{...open,requestId:randomUUID(),brief:'Different objective'})).structuredContent.requestId,distinctId);
  assert.equal((await call(a,'workforce_session_job',{requestId,sessionId,brief:'Review A'})).structuredContent.status,'session_not_active');
  assert.equal((await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'})).structuredContent.status,'accepted');
  await admit(w,b,sessionId);
  for(const e of w.pendingNotifications())w.acknowledgeNotification(e);
  w.close();w=createWorkforceRequests(opts);
  const job={requestId,sessionId,brief:'Review A'};
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.status,'accepted');
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.kind,'job');
  assert.equal((await call(a,'workforce_session_job',{...job,brief:'Changed'})).isError,true);
  assert.equal((await call(a,'workforce_session_job',{...job,projectRef:'other'})).isError,true);
  assert.equal((await call(c,'workforce_session_job',{...job,requestId:randomUUID()})).isError,true);
  assert.equal((await call(b,'workforce_accept',{requestId,decision:'accept'})).isError,true);
  assert.equal((await call(b,'workforce_report',{requestId:sessionId,outcome:'completed',report:'premature'})).structuredContent.status,'session_has_open_jobs');
  await call(b,'workforce_report',{requestId,outcome:'completed',report:'Reviewed A'});
  const next={requestId:randomUUID(),sessionId,brief:'Review B'};
  await call(a,'workforce_session_job',next);
  assert.deepEqual(w.pendingNotifications(),[]);
  assert.equal((await call(c,'workforce_session_read',{sessionId})).isError,true);
  assert.equal((await call(b,'workforce_session_read',{sessionId})).structuredContent.jobs.length,2);
  assert.equal((await call(b,'workforce_session_revoke',{sessionId})).structuredContent.status,'cancelled');
  assert.equal((await call(a,'workforce_session_job',{...next,requestId:randomUUID()})).structuredContent.status,'session_not_active');
  const own={callTool:async()=>{throw Error('must not dispatch');}};
  assert.equal((await w.callTool(b,{name:'workforce_execute',arguments:{requestId:next.requestId}},own)).structuredContent.status,'session_not_active');
  assert.ok(w.pendingNotifications().every(e=>e.requestId===sessionId&&e.stage==='cancelled'));
  assert.equal(w.pendingNotifications().length,2);
 }finally{w.close();}
});

test('100 routine child jobs emit no notifications; only consolidated session completion',async()=>{
 const w=createWorkforceRequests({databasePath:':memory:',policy,isCurrent:()=>true});
 const call=(c,n,x)=>invoke(w,c,n,x);
 try{
  const sessionId=randomUUID();
  await call(a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef:'project',brief:'Review documentation'});
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  await admit(w,b,sessionId);
  for(const e of w.pendingNotifications())w.acknowledgeNotification(e);
  for(let i=0;i<105;i++){
    const requestId=randomUUID();
    assert.equal((await call(a,'workforce_session_job',{requestId,sessionId,brief:'Review file '+i})).structuredContent.status,'accepted');
    assert.equal((await call(b,'workforce_report',{requestId,outcome:'completed',report:'Reviewed'})).structuredContent.status,'completed');
  }
  assert.deepEqual(w.pendingNotifications(),[]);
  assert.equal((await call(b,'workforce_inbox',{})).structuredContent.requests.length,1);
  const first=(await call(b,'workforce_session_read',{sessionId})).structuredContent;
  assert.equal(first.jobs.length,100);assert.equal(first.nextOffset,100);
  assert.equal((await call(b,'workforce_session_read',{sessionId,offset:100})).structuredContent.jobs.length,5);
  assert.equal((await call(b,'workforce_report',{requestId:sessionId,outcome:'completed',report:'Reviewed all 105 files'})).structuredContent.status,'completed');
  assert.deepEqual(w.pendingNotifications(),[{requestId:sessionId,subject:a.subject,stage:'completed'}]);
 }finally{w.close();}
});

test('accepted jobs queue without a separate admission gate, cache probes and preserve native capacity state across restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-admission-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let clock=1000000,probes=0,status='ordinary_blocked';
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true,now:()=>clock};
 let w=createWorkforceRequests(opts);
 const call=(c,n,x)=>invoke(w,c,n,x);
 const sessionId=randomUUID(),requestId=randomUUID(),projectRef='project';
 const job={sessionId,requestId,brief:'Review document'};
 const own={callTool:async(c,req)=>{assert.equal(c.subject,b.subject);assert.equal(req.name,'account_usage');probes++;return {structuredContent:{available:true,accountIdentified:true,status,primary:{usedPercent:99},accountId:'private'}};}};
 try{
  await call(a,'workforce_request',{requestId:sessionId,recipient:'b',projectRef,brief:'Read-only review'});
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  for(const e of w.pendingNotifications())w.acknowledgeNotification(e);
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.admission.status,'unknown');
  assert.equal((await admit(w,a,sessionId,own)).isError,true);
  assert.equal(probes,0);
  assert.equal((await call(a,'workforce_read',{requestId})).structuredContent.executionReceipt,null);
  const denied=await admit(w,b,sessionId,own);
  assert.equal(denied.isError,true);
  assert.equal(denied.structuredContent.admission.reason,'ordinary_blocked');
  assert.equal(JSON.stringify(denied).includes('private'),false);
  for(let i=0;i<50;i++){const queued=await call(a,'workforce_session_job',job);assert.equal(queued.isError,false);assert.equal(queued.structuredContent.dispatchState,'waiting');assert.equal(queued.structuredContent.requestId,requestId);}
  await admit(w,b,sessionId,own);
  assert.equal(probes,1);
  assert.equal((await call(a,'workforce_session_read',{sessionId})).structuredContent.jobs.length,1);
  assert.deepEqual(w.pendingNotifications(),[{requestId:sessionId,subject:a.subject,stage:'pending'}]);
  w.close();w=createWorkforceRequests(opts);
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.admission.status,'blocked');
  clock+=30001;status='ordinary_allowed';await admit(w,b,sessionId,own);
  assert.equal(probes,2);
  assert.equal((await call(a,'workforce_session_job',job)).structuredContent.status,'accepted');
  let dispatched;const native={callTool:async(_c,req)=>{dispatched=req;return {structuredContent:{requestId,projectId:projectRef,status:'accepted',threadId:'t',turnId:'u'}};}};
  const executed=await w.callTool(b,{name:'workforce_execute',arguments:{requestId}},native);assert.equal(executed.isError,false,JSON.stringify({result:executed.structuredContent,dispatched}));
  const failure={callTool:async()=>({structuredContent:{requestId,projectId:projectRef,status:'accepted',threadId:'t',turnId:'u',turnStatus:'failed',failureCode:'usageLimitExceeded'}})};
  assert.equal((await w.callTool(b,{name:'workforce_execution',arguments:{requestId}},failure)).isError,true);
  assert.equal((await call(a,'workforce_session_read',{sessionId})).structuredContent.admission.reason,'usageLimitExceeded');
  assert.equal((await call(a,'workforce_session_job',{...job,requestId:randomUUID()})).structuredContent.dispatchState,'waiting');
  assert.equal(w.pendingNotifications().length,1);
  clock+=30001;await admit(w,b,sessionId,own);
  clock+=300001;
  assert.equal((await call(a,'workforce_session_job',{...job,requestId:randomUUID()})).structuredContent.admission.status,'stale');
 }finally{w.close();}
});

test('implementation consent is session-bound and forwards native mode and original recipient identity',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-implement-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const w=createWorkforceRequests({databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true});
 try{
  const sessionId=randomUUID(),requestId=randomUUID(),offer={requestId:sessionId,recipient:'b',projectRef:'native-project',brief:'Implement a project fix',executionMode:'implement'};
  const opened=(await invoke(w,a,'workforce_request',offer)).structuredContent;
  assert.equal(opened.executionMode,'implement');assert.match(opened.brief,/Execution mode: implement/);
  assert.equal((await invoke(w,a,'workforce_request',{...offer,executionMode:'review'})).isError,true);
  await invoke(w,b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  const job=(await invoke(w,a,'workforce_session_job',{sessionId,requestId,brief:'Repair the function'})).structuredContent;
  assert.equal(job.executionMode,'implement');
  const own={callTool:async(c,req)=>{assert.equal(c.subject,b.subject);assert.equal(req.arguments.executionMode,'implement');return {structuredContent:{requestId,projectId:'native-project',status:'accepted',executionMode:'implement',executor:{member:'b',provider:'chatgpt',accountRef:'codex-123456789abc'},threadId:'thread',turnId:'turn'}}}};
  const accepted=(await w.callTool(b,{name:'workforce_execute',arguments:{requestId}},own)).structuredContent;
  assert.equal(accepted.executor.member,'b');assert.equal(accepted.executor.accountRef,'codex-123456789abc');
 }finally{w.close()}
});

test('accepted delegated Goal reaches only the recipient broker and retains completion lineage',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-native-goal-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const w=createWorkforceRequests({databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true});
 const requestId=randomUUID(),jobId=randomUUID(),threadId=randomUUID(),turnId=randomUUID(),completionTurnId=randomUUID();
 const calls=[];
 const own={callTool:async(_caller,request)=>{
  calls.push(request);const args=request.arguments;
  if(request.name==='member_commission')return {structuredContent:{requestId:jobId,projectId:'project/task',status:'accepted',nativeProjectId:'native-project',nativeGoal:true,goalStatus:'complete',assignmentStatus:'complete',completionTurnId,goalTurnIds:[turnId,completionTurnId],threadId,turnId}};
  if(request.name==='member_result')return {structuredContent:{requestId:jobId,projectId:'project/task',status:'accepted',nativeProjectId:'native-project',nativeGoal:true,goalStatus:'complete',assignmentStatus:'complete',completionTurnId,goalTurnIds:[turnId,completionTurnId],threadId,turnId}};
  throw Error('unexpected broker tool '+request.name);
 }};
 try{
  await w.callTool(a,{name:'workforce_request',arguments:{requestId,recipient:'b',projectRef:'project/task',brief:'Implement and verify the delegated change.'}});
  await w.callTool(b,{name:'workforce_accept',arguments:{requestId,decision:'accept'}});
  await w.callTool(a,{name:'workforce_session_job',arguments:{sessionId:requestId,requestId:jobId,brief:'Finish the exact accepted change.'}});
  const result=await w.callTool(b,{name:'workforce_execute',arguments:{requestId:jobId,nativeGoal:true}},own);
  assert.equal(result.structuredContent.status,'accepted');assert.equal(result.structuredContent.nativeGoal,true);
  assert.equal(result.structuredContent.assignmentStatus,'complete');assert.equal(result.structuredContent.completionTurnId,completionTurnId);
  assert.deepEqual(result.structuredContent.goalTurnIds,[turnId,completionTurnId]);
  assert.equal(calls[0].name,'member_commission');assert.equal(calls[0].arguments.nativeGoal,true);
  assert.equal(calls[0].arguments.projectId,'project/task');
 }finally{w.close()}
});

test('pending work survives elapsed time and restart without changing the assignment',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'workforce-durable-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 let clock=1000;
 const opts={databasePath:join(dir,'requests.sqlite'),policy,isCurrent:()=>true,now:()=>clock};
 let w=createWorkforceRequests(opts);
 try{
  const args={requestId:randomUUID(),recipient:'b',projectRef:'fixture/docs',brief:'Review the document.'};
  const original=(await invoke(w,a,'workforce_request',args)).structuredContent;
  w.close();clock+=365*24*60*60*1000;w=createWorkforceRequests(opts);
  const pending=(await invoke(w,b,'workforce_read',{requestId:args.requestId})).structuredContent;
  assert.deepEqual(pending,original);
  assert.equal(pending.status,'pending');
  assert.equal(w.decideInBrowser(b,{requestId:args.requestId,briefDigest:pending.briefDigest,decision:'accept'}).structuredContent.status,'accepted');
 }finally{w.close()}
});
