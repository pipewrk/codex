import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createWorkerTools} from '../worker-mcp/tools.mjs';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
const caller={issuer:'https://identity.fixture.invalid',subject:'fixture-worker'};
const fp=id=>createHash('sha256').update(id).digest('hex').slice(0,16);
function fixture(){
    let grant={...caller,assignmentId:'fixture-task',nativeBinding:'native-fixture',expiresAt:2000,permissions:['workers:read','workers:usage'],workers:[{threadId:a,accountFingerprint:fp('account-a')}]};
    let usage={accountId:'account-a',ordinaryUsageAllowed:false,rateLimits:{credits:{balance:'142.75'},secondary:{usedPercent:100}}};
    const calls=[];
    let during=()=>{};
    const tools=createWorkerTools({now:()=>1000,resolveGrant:async()=>grant,readNative:async(binding,method,params)=>{
        calls.push({binding,method,params});
        during();
        if(method==='thread/read')return {thread:{id:params.threadId,model:'fixture-model',status:{type:'idle'},cwd:'/private',preview:'private conversation',turns:[{secret:'private'}]}};
        return usage;
    }});
    return {tools,calls,change:g=>grant=g,grant:()=>grant,usage:r=>usage=r,during:f=>during=f};
}
test('catalogue and worker metadata are limited to the verified assignment',async()=>{
    const f=fixture();
    const list=await f.tools.listTools(caller);
    assert.deepEqual(list.tools.map(t=>t.name),['worker_list','worker_usage']);
    const r=await f.tools.callTool(caller,{name:'worker_list'});
    assert.equal(r.isError,false);
    assert.deepEqual(r.structuredContent.workers.map(w=>w.threadId),[a]);
    assert.ok(!JSON.stringify(r).includes('private'));
    assert.deepEqual(f.calls,[{binding:'native-fixture',method:'thread/read',params:{threadId:a,includeTurns:false}}]);
});
test('unknown caller, foreign thread, injected account selector and mutation denied',async()=>{
    const f=fixture();
    for(const [c,request] of [[{...caller,subject:'other'},{name:'worker_list'}],[caller,{name:'worker_usage',arguments:{threadId:b}}],[caller,{name:'worker_usage',arguments:{threadId:a,account:'other'}}],[caller,{name:'turn/start'}]]){
        assert.equal((await f.tools.callTool(c,request)).isError,true);
    }
    assert.equal(f.calls.length,0);
});
test('usage is attributed only to the assigned account; no credit balance or raw ID',async()=>{
    const f=fixture();
    const request={name:'worker_usage',arguments:{threadId:a}};
    const r=await f.tools.callTool(caller,request);
    assert.equal(r.structuredContent.status,'ordinary_blocked');
    assert.ok(!JSON.stringify(r).includes('142.75'));
    assert.ok(!JSON.stringify(r).includes('account-a'));
    f.usage({accountId:'different-account',ordinaryUsageAllowed:true});
    assert.equal((await f.tools.callTool(caller,request)).isError,true);
});
test('expired, withdrawn and changed grants fail closed',async()=>{
    const f=fixture(),request={name:'worker_usage',arguments:{threadId:a}};
    const g=f.grant();
    f.change({...g,expiresAt:1000});
    assert.equal((await f.tools.callTool(caller,request)).isError,true);
    f.change(g);f.during(()=>f.change({...g,workers:[]}));
    assert.equal((await f.tools.callTool(caller,request)).isError,true);
});
test('permission-specific discovery, unknown allowance and spend controls',async()=>{
    const f=fixture();
    f.change({...f.grant(),permissions:['workers:usage']});
    assert.deepEqual((await f.tools.listTools(caller)).tools.map(t=>t.name),['worker_usage']);
    const request={name:'worker_usage',arguments:{threadId:a}};
    f.usage({accountId:'account-a',rateLimits:{}});
    assert.equal((await f.tools.callTool(caller,request)).structuredContent.status,'unknown');
    f.usage({accountId:'account-a',ordinaryUsageAllowed:true,rateLimits:{spendControlReached:true}});
    assert.equal((await f.tools.callTool(caller,request)).structuredContent.status,'spend_control_blocked');
    for(const [spend,status] of [[null,'unknown'],[undefined,'unknown'],[false,'ordinary_allowed']]){
        f.usage({accountId:'account-a',ordinaryUsageAllowed:true,rateLimits:{spendControlReached:spend}});
        const result=(await f.tools.callTool(caller,request)).structuredContent;
        assert.equal(result.status,status);
        assert.equal(result.spendControlReached,spend??null);
        assert.equal(result.ordinaryUsageAllowed,true);
    }
});

test('native transport performs only the fixed scoped read on a trusted socket',async()=>{
    const {createNativeWorkerReader}=await import('../worker-mcp/native-read.mjs');
    const {createServer}=await import('node:http');
    const {mkdtempSync,rmSync}=await import('node:fs');
    const {tmpdir}=await import('node:os');
    const {join}=await import('node:path');
    const {createRequire}=await import('node:module');
    const {WebSocketServer}=createRequire(new URL('../worker-mcp/package.json',import.meta.url))('ws');
    const dir=mkdtempSync(join(tmpdir(),'worker-mcp-')),socket=join(dir,'fixture.sock');
    const server=createServer(),wss=new WebSocketServer({server});
    const calls=[];
    wss.on('connection',ws=>ws.on('message',raw=>{
        const m=JSON.parse(raw);calls.push(m.method);
        if(m.method==='initialize')ws.send(JSON.stringify({id:m.id,result:{}}));
        if(m.method==='thread/read')ws.send(JSON.stringify({id:m.id,result:{thread:{id:m.params.threadId}}}));
    }));
    await new Promise(r=>server.listen(socket,r));
    try{
        const reader=createNativeWorkerReader({resolveSocket:async binding=>binding==='fixture'?socket:null,timeoutMs:3000});
        await assert.rejects(reader('fixture','thread/list',{}),/not permitted/);
        await assert.rejects(reader('other','thread/read',{threadId:a,includeTurns:false}),/binding unavailable/);
        assert.deepEqual(await reader('fixture','thread/read',{threadId:a,includeTurns:false}),{thread:{id:a}});
        assert.deepEqual(calls,['initialize','initialized','thread/read']);
    }finally{
        for(const ws of wss.clients)ws.terminate();
        await new Promise(r=>wss.close(r));await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});
    }
});
