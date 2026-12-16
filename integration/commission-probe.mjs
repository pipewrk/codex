// A bounded native commissioning probe for the existing primary daemon.
// Never searches other accounts, switches credentials, spends reset credits,
// or falls back after a denial. Not a server-wide admission mechanism.
import {createRequire} from 'node:module';
import {createConnection} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const WS=createRequire(import.meta.url)('ws');

export async function commissionProbe({socket,cwd,expectedFingerprint,timeoutMs=20000}) {
    if(!/^[a-f0-9]{16}$/.test(expectedFingerprint ?? ''))throw Error('Explicit expected account fingerprint required');
    const receipt={status:'checking',accountFingerprint:expectedFingerprint,threadId:null,turnId:null};
    const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket)});
    const pending=new Map();
    let seq=0;
    const rpc=(method,params)=>new Promise((resolve,reject)=>{
        const id=++seq;
        const timer=setTimeout(()=>{pending.delete(id);reject(Error('RPC timeout: '+method))},timeoutMs);
        pending.set(id,{resolve,reject,timer});
        ws.send(JSON.stringify({id,method,params}));
    });
    let finish;
    const completion=new Promise(resolve=>{finish=resolve});
    let finalText=null;
    const failPending=error=>{
        for(const p of pending.values()){clearTimeout(p.timer);p.reject(error)}
        pending.clear();
        finish({status:'observation_interrupted'});
    };
    ws.on('error',()=>failPending(Error('Native connection failed')));
    ws.on('close',()=>failPending(Error('Native connection closed')));
    ws.on('message',raw=>{
        let m;try{m=JSON.parse(raw)}catch{return}
        if(m.method&&m.id!==undefined){
            // No manual grant, even if an unexpected approval is requested.
            ws.send(JSON.stringify({id:m.id,error:{code:-32000,message:'No manual approval granted for this bounded probe'}}));
            return;
        }
        if(pending.has(m.id)){
            const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);
            m.error?p.reject(Error('Native RPC rejected')):p.resolve(m.result);return;
        }
        if(m.params?.threadId!==receipt.threadId)return;
        if(m.method==='item/completed'&&m.params.item?.type==='agentMessage')finalText=m.params.item.text;
        if(m.method==='turn/completed'&&(!receipt.turnId||m.params.turn?.id===receipt.turnId))finish(m.params.turn);
    });
    async function check(){
        const r=await rpc('account/rateLimits/read',{excludeResetCreditDetails:true});
        const fingerprint=typeof r.accountId==='string'&&r.accountId.length
            ?createHash('sha256').update(r.accountId).digest('hex').slice(0,16):null;
        if(fingerprint!==expectedFingerprint)return 'account_mismatch';
        if(r.ordinaryUsageAllowed!==true)return r.ordinaryUsageAllowed===false?'ordinary_blocked':'usage_unknown';
        if(r.rateLimits?.spendControlReached===true)return 'spend_control_blocked';
        return null;
    }
    let phase='checking';
    try{
        await new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>{reject(Error('Socket open timeout'));ws.terminate()},timeoutMs);
            ws.once('open',()=>{clearTimeout(timer);resolve()});
            ws.once('error',()=>{clearTimeout(timer);reject(Error('Socket unavailable'))});
        });
        await rpc('initialize',{clientInfo:{name:'atlas-commission-probe',version:'1.0.0'},capabilities:{experimentalApi:true}});
        ws.send(JSON.stringify({method:'initialized'}));
        let denial=await check();
        if(denial)return {...receipt,status:denial};
        phase='creating';
        const r=await rpc('thread/start',{cwd,model:'gpt-6-luna',config:{model_reasoning_effort:'high'},
            approvalPolicy:'on-request',approvalsReviewer:'auto_review',sandbox:'read-only',ephemeral:true});
        receipt.threadId=r.thread.id;
        if(r.model!=='gpt-6-luna'||r.reasoningEffort!=='high'||r.approvalsReviewer!=='auto_review'
            ||r.approvalPolicy!=='on-request'||r.sandbox?.type!=='readOnly'||r.sandbox?.networkAccess===true||r.cwd!==cwd)
            return {...receipt,status:'effective_scope_mismatch'};
        // Re-observe on the same connection, immediately before submission.
        // Native server-side retained admission is still needed for atomicity.
        phase='checking_before_turn';
        denial=await check();
        if(denial)return {...receipt,status:denial};
        phase='submitting';
        const t=await rpc('turn/start',{threadId:receipt.threadId,clientUserMessageId:randomUUID(),
            input:[{type:'text',text:'Reply with exactly OK. Do not use tools or inspect files.'}],effort:'high'});
        receipt.turnId=t.turn.id;
        phase='observing';
        let timer;
        const done=await Promise.race([completion,new Promise(resolve=>{
            timer=setTimeout(()=>resolve({status:'observation_timeout'}),timeoutMs)
        })]);
        clearTimeout(timer);
        return {...receipt,status:done.status==='completed'&&finalText?.trim()==='OK'?'completed':done.status==='completed'?'unexpected_reply':done.status,
            reply:finalText?.trim()==='OK'?'OK':null};
    }catch(error){
        // Never replay an ambiguous turn submission.
        return {...receipt,status:phase==='submitting'?'submission_uncertain':phase==='observing'?'observation_interrupted':'blocked',error:error.message};
    }finally{ws.close();}
}

// CLI deliberately targets only the established primary daemon. No account
// path, alternative endpoint or quota-based routing selector is exposed.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    const [expectedFingerprint,cwd]=process.argv.slice(2);
    const result=await commissionProbe({socket:join(process.env.HOME,'.codex/app-server-control/app-server-control.sock'),
        cwd:realpathSync(cwd??process.cwd()),expectedFingerprint});
    console.log(JSON.stringify(result,null,2));
    process.exitCode=result.status==='completed'?0:result.status==='ordinary_blocked'?2:1;
}
