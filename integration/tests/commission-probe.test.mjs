import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {commissionProbe} from '../commission-probe.mjs';
const {WebSocketServer}=createRequire(import.meta.url)('ws');
const expectedFingerprint=createHash('sha256').update('fixture-assigned').digest('hex').slice(0,16);
async function fixture(reads,assertResult){
    const dir=mkdtempSync(join(tmpdir(),'commission-probe-')),socket=join(dir,'rpc');
    const server=createServer(),ws=new WebSocketServer({server});
    const calls=[];let read=0;
    ws.on('connection',conn=>conn.on('message',raw=>{
        const m=JSON.parse(raw);calls.push(m.method);if(m.id===undefined)return;
        let result;
        switch(m.method){
            case 'initialize': result={};break;
            case 'account/rateLimits/read': result={rateLimits:{credits:{hasCredits:true,balance:'142.75'}},...reads[read++]};break;
            case 'thread/start':
                assert.equal(m.params.ephemeral,true);
                assert.equal(m.params.sandbox,'read-only');
                assert.equal(m.params.approvalsReviewer,'auto_review');
                result={thread:{id:'fixture-thread'},cwd:dir,model:'gpt-6-luna',reasoningEffort:'high',
                    approvalsReviewer:'auto_review',approvalPolicy:'on-request',sandbox:{type:'readOnly',networkAccess:false}};break;
            case 'turn/start':
                assert.equal(m.params.threadId,'fixture-thread');
                assert.match(m.params.input[0].text,/exactly OK/);
                result={turn:{id:'fixture-turn'}};break;
            default:throw Error('Unexpected call '+m.method);
        }
        conn.send(JSON.stringify({id:m.id,result}));
        if(m.method==='turn/start'){
            conn.send(JSON.stringify({method:'item/completed',params:{threadId:'fixture-thread',item:{type:'agentMessage',text:'OK'}}}));
            conn.send(JSON.stringify({method:'turn/completed',params:{threadId:'fixture-thread',turn:{id:'fixture-turn',status:'completed'}}}));
        }
    }));
    await new Promise(resolve=>server.listen(socket,resolve));
    try{
        const r=await commissionProbe({socket,cwd:dir,expectedFingerprint,timeoutMs:3000});
        assertResult(r,calls);
    }finally{
        for(const c of ws.clients)c.terminate();
        await new Promise(r=>ws.close(r));await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});
    }
}
const allowed={accountId:'fixture-assigned',ordinaryUsageAllowed:true};
const denied={accountId:'fixture-assigned',ordinaryUsageAllowed:false};
test('exhausted assigned account is denied before thread creation even with credits',()=>fixture([denied],(r,c)=>{
    assert.equal(r.status,'ordinary_blocked');assert.equal(r.threadId,null);
    assert.deepEqual(c,['initialize','initialized','account/rateLimits/read']);
}));
test('missing entitlement or changed account cannot launch a worker',async()=>{
    for(const [response,status] of [[{accountId:'fixture-assigned'},'usage_unknown'],[{accountId:'different',ordinaryUsageAllowed:true},'account_mismatch']]){
        await fixture([response],(r,c)=>{assert.equal(r.status,status);assert.ok(!c.includes('thread/start'));});
    }
});
test('account or allowance change before turn prevents inference',async()=>{
    for(const [response,status] of [[denied,'ordinary_blocked'],[{accountId:'different',ordinaryUsageAllowed:true},'account_mismatch']]){
        await fixture([allowed,response],(r,c)=>{assert.equal(r.status,status);assert.ok(c.includes('thread/start'));assert.ok(!c.includes('turn/start'));});
    }
});
test('explicitly assigned eligible fixture completes on the same connection',()=>fixture([allowed,allowed],(r,c)=>{
    assert.equal(r.status,'completed');assert.equal(r.reply,'OK');
    assert.deepEqual(c,['initialize','initialized','account/rateLimits/read','thread/start','account/rateLimits/read','turn/start']);
}));
