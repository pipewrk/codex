import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createCommissioner} from './commission.mjs';
import {createWorkerTools} from './tools.mjs';
import {createWorkerMcpHttp} from './http.mjs';
import {WebSocketServer} from 'ws';
const issuer='https://identity.fixture.invalid',resource='https://codex.fixture.invalid/mcp';
const caller={issuer,subject:'fixture-user'},assignmentId='project/task',requestId='00000000-0000-4000-8000-000000000001',threadId='00000000-0000-4000-8000-000000000002';
const policyRevision='a'.repeat(64),nextPolicyRevision='b'.repeat(64);
const args={assignmentId,requestId}, fp=createHash('sha256').update('fixture-account').digest('hex').slice(0,16);
async function fixture({allowed=true,spend=false,withdraw=false,loseReply=false,changePolicy=false,changeRuntime=false}={},fn){
 const dir=await mkdtemp(join(tmpdir(),'codex-commission-')),socket=join(dir,'native.sock');
 const native=createServer(),wss=new WebSocketServer({server:native});
 let receipt,grantActive=true,usageReads=0,turns=0,claims=0,effectivePolicyRevision=policyRevision;
 const calls=[];
 const grant={...caller,...args,permission:'workers:commission',operation:'engineering:read',
   nativeBinding:'fixture',revision:'revision-a',policyRevision,cwd:dir,brief:'Audit the assigned fixture.',accountFingerprint:fp,expiresAt:2000};
 wss.on('connection',ws=>ws.on('message',raw=>{
    const m=JSON.parse(raw);calls.push(m.method);if(m.id===undefined)return;
    let result;
    if(m.method==='initialize')result={};
    else if(m.method==='account/rateLimits/read'){
        usageReads++;result={accountId:'fixture-account',ordinaryUsageAllowed:allowed,rateLimits:{spendControlReached:spend}};
        if(withdraw&&usageReads===2)grantActive=false;
        if(changePolicy&&usageReads===2)grant.policyRevision=nextPolicyRevision;
        if(changeRuntime&&usageReads===2)effectivePolicyRevision=nextPolicyRevision;
    }else if(m.method==='thread/start'){
        assert.equal(m.params.cwd,dir);assert.equal(m.params.sandbox,'read-only');
        assert.equal(m.params.model,undefined);assert.equal(m.params.config,undefined);
        result={thread:{id:threadId},cwd:dir,model:'fixture-native-model',reasoningEffort:'medium',approvalPolicy:'on-request',approvalsReviewer:'auto_review',sandbox:{type:'readOnly',networkAccess:false}};
    }else if(m.method==='turn/start'){
        turns++;assert.equal(m.params.threadId,threadId);assert.equal(m.params.clientUserMessageId,requestId);assert.equal(m.params.effort,undefined);
        assert.equal(m.params.input[0].text,grant.brief);
        assert.equal(receipt.status,'submitting');
        if(loseReply)return ws.terminate();
        result={turn:{id:'native-turn'}};
    }else throw Error('unexpected RPC');
    ws.send(JSON.stringify({id:m.id,result}));
 }));
 native.listen(socket);await once(native,'listening');
 const commission=createCommissioner({now:()=>1000,timeoutMs:2000,
   claimAttempt:async(c,a)=>{
     if(c.subject!==caller.subject||!grantActive||a.assignmentId!==assignmentId||a.requestId!==requestId)return null;
     if(receipt)return {kind:'existing',receipt};
     claims++;receipt={...args,status:'claiming',threadId:null,turnId:null};return {kind:'claimed',grant};
   },
   revalidate:async()=>grantActive?grant:null,
   recordReceipt:async(_c,_g,r)=>{receipt=r},
   resolveRuntime:async()=>({nativeBinding:'fixture',socket,ordinaryUsageOnly:true,assignmentScoped:true,effectivePolicyRevision})});
 const tools=createWorkerTools({now:()=>1000,
   resolveGrant:async()=>({...caller,assignmentId,nativeBinding:'fixture',expiresAt:2000,permissions:['workers:read'],workers:[]}),
   readNative:async()=>{throw Error('unexpected read')},mayCommission:async c=>c.subject===caller.subject,commission});
 const http=createWorkerMcpHttp({resource,issuer,scopes:['fixture:workers'],
   authenticate:async token=>token==='fixture-token'?caller:null,tools});
 http.listen(0,'127.0.0.1');await once(http,'listening');
 const origin='http://127.0.0.1:'+http.address().port;
 const call=async(method,params={},token='fixture-token')=>{
   const r=await fetch(origin+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token,accept:'application/json, text/event-stream','content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
   return {status:r.status,body:await r.json()};
 };
 try{await fn({origin,call,calls,stats:()=>({claims,turns,receipt})})}finally{
   http.closeAllConnections();await new Promise(r=>http.close(r));
   for(const c of wss.clients)c.terminate();
   await new Promise(r=>wss.close(r));await new Promise(r=>native.close(r));await rm(dir,{recursive:true,force:true});
 }
}
test('official MCP transport discovers protected resource, rejects anonymous callers and commissions a native turn once',()=>fixture({},async f=>{
 const metadata=await (await fetch(f.origin+'/.well-known/oauth-protected-resource/mcp')).json();
 assert.equal(metadata.resource,resource);
 assert.equal((await f.call('tools/list',{},'wrong-token')).status,401);
 const anonymous=await fetch(f.origin+'/mcp',{method:'POST'});
 assert.equal(anonymous.status,401);assert.ok(anonymous.headers.get('www-authenticate').includes('resource_metadata'));

 const init=await f.call('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fixture',version:'1'}});
 assert.equal(init.status,200);assert.equal(init.body.result.serverInfo.name,'codex-estate-workers');assert.equal(init.body.result.serverInfo.title,'Codex');assert.ok(init.body.result.serverInfo.icons[0].src.startsWith('data:image/png;base64,'));assert.match(init.body.result.instructions,/Commission a complete outcome/);assert.match(init.body.result.instructions,/completed native turn is not delivery acceptance/);
 const catalogue=await f.call('tools/list');
 assert.equal(catalogue.status,200);assert.ok(catalogue.body.result.tools.every(t=>t.title&&t.icons?.length));assert.ok(catalogue.body.result.tools.some(t=>t.name==='worker_commission'));
 const run=()=>f.call('tools/call',{name:'worker_commission',arguments:args});
 let r=await run();assert.equal(r.body.result.structuredContent.status,'accepted');assert.equal(r.body.result.isError,false);
 assert.equal(r.body.result.structuredContent.threadId,threadId);
 assert.equal(r.body.result.structuredContent.policyRevision,policyRevision);
 assert.equal(r.body.result.structuredContent.assignmentRevision,'revision-a');
 r=await run();assert.equal(r.body.result.structuredContent.status,'accepted');assert.equal(r.body.result.isError,false);
 assert.equal(f.stats().turns,1);assert.equal(f.stats().claims,1);
 assert.equal(r.body.result.structuredContent.policyRevision,policyRevision);
}));
test('exhausted assigned identity cannot start a thread or turn',()=>fixture({allowed:false},async f=>{
 for(let i=0;i<2;i++){
   const r=await f.call('tools/call',{name:'worker_commission',arguments:args});
   assert.equal(r.body.result.structuredContent.status,'ordinary_blocked');
   assert.equal(r.body.result.isError,true);
 }
 assert.ok(!f.calls.includes('thread/start'));assert.equal(f.stats().turns,0);assert.equal(f.stats().claims,1);
}));
test('withdrawn grant prevents submission',()=>fixture({withdraw:true},async f=>{
 const r=await f.call('tools/call',{name:'worker_commission',arguments:args});
 assert.equal(r.body.result.structuredContent.status,'reconciliation_required');assert.equal(r.body.result.structuredContent.threadId,threadId);assert.equal(f.stats().turns,0);
}));
test('lost native response is reconciled rather than resubmitted',()=>fixture({loseReply:true},async f=>{
 const run=()=>f.call('tools/call',{name:'worker_commission',arguments:args});
 for(let i=0;i<2;i++){const r=(await run()).body.result;assert.equal(r.structuredContent.status,'reconciliation_required');assert.equal(r.isError,true);}
 assert.equal(f.stats().turns,1);assert.equal(f.stats().claims,1);
}));

test('unknown or blocked spend-control cannot commission work',async()=>{
 for(const [spend,status] of [[null,'usage_unknown'],[true,'spend_control_blocked']]){
   await fixture({spend},async f=>{
     for(let i=0;i<2;i++){
       const r=(await f.call('tools/call',{name:'worker_commission',arguments:args})).body.result;
       assert.equal(r.structuredContent.status,status);assert.equal(r.isError,true);
     }
     assert.ok(!f.calls.includes('thread/start'));assert.equal(f.stats().turns,0);assert.equal(f.stats().claims,1);
   });
 }
});
test('invalid or unfinished replay cannot report successful commissioning',async()=>{
 for(const [receipt,status] of [
   [{status:'accepted',threadId:null,turnId:null},'reconciliation_required'],
   [{status:'unexpected'},'reconciliation_required'],
   [{status:'submitting'},'submitting']
 ]){
   const commission=createCommissioner({claimAttempt:async()=>({kind:'existing',receipt:{...args,...receipt}})});
   const r=await commission(caller,args);
   assert.equal(r.structuredContent.status,status);assert.equal(r.isError,true);
 }
});

test('policy revision changes after thread creation prohibit turn submission',async()=>{
  for(const change of [{changePolicy:true},{changeRuntime:true}]){
    await fixture(change,async f=>{
      const r=(await f.call('tools/call',{name:'worker_commission',arguments:args})).body.result;
      assert.equal(r.structuredContent.status,'reconciliation_required');
      assert.equal(r.structuredContent.policyRevision,policyRevision);
      assert.equal(r.structuredContent.threadId,threadId);
      assert.equal(f.stats().turns,0);
      assert.equal(r.isError,true);
    });
  }
});
test('legacy accepted receipt without policy evidence requires reconciliation',async()=>{
  const commission=createCommissioner({claimAttempt:async()=>({kind:'existing',receipt:{...args,status:'accepted',threadId,turnId:'native-turn'}})});
  const r=await commission(caller,args);
  assert.equal(r.structuredContent.status,'reconciliation_required');
  assert.equal(r.structuredContent.policyRevision,null);
});
