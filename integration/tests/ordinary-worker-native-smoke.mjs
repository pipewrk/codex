// Exercise the installed native admission mode with a disposable loopback
// backend and synthetic credentials only. No real provider or account switch.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {once} from 'node:events';

assert.ok(process.argv[2], 'Usage: node ordinary-worker-native-smoke.mjs /path/to/bin/codex');
const binary=resolve(process.argv[2]);
const root=await mkdtemp(join(tmpdir(),'codex-ordinary-worker-'));
const home=join(root,'home'),cwd=join(root,'workspace');
await mkdir(home,{mode:0o700});await mkdir(cwd,{mode:0o700});
const account='fixture-worker-workspace',user='fixture-worker-user';
const jwt=(claims)=>[Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify(claims)).toString('base64url'),'c2lnbmF0dXJl'].join('.');
const token=jwt({'https://api.openai.com/auth':{chatgpt_user_id:user,chatgpt_account_id:account,chatgpt_plan_type:'team'}});
let allowed=true,usageReads=0,modelRequests=0;
const seen=[],violations=[];
const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.endsWith('/usage')&&req.method==='GET'){
        usageReads++;
        if(req.headers.authorization!=='Bearer '+token||req.headers['chatgpt-account-id']!==account)violations.push('usage identity mismatch');
        res.writeHead(200,{'Content-Type':'application/json'});
        return res.end(JSON.stringify({account_id:account,user_id:user,plan_type:'team',
            rate_limit:{allowed,limit_reached:!allowed,primary_window:{used_percent:allowed?1:100,limit_window_seconds:3600,reset_after_seconds:120,reset_at:2000000000}},
            credits:{has_credits:true,unlimited:false,balance:'142.75'}}));
    }
    if(path.endsWith('/accounts/check')&&req.method==='GET'){
        res.writeHead(200,{'Content-Type':'application/json'});
        return res.end(JSON.stringify({accounts:[{id:account,workspace_backend_origin:'https://workspace-fixture.invalid',account_routing_override:'NO_CONSTRAINT'}]}));
    }
    if(path.endsWith('/responses')&&req.method==='POST'){
        modelRequests++;
        if(!allowed)violations.push('model request after exhaustion');
        if(req.headers.authorization!=='Bearer '+token||req.headers['chatgpt-account-id']!==account)violations.push('model identity mismatch');
        for await(const _ of req){}
        const id='fixture-response-'+modelRequests;
        const events=[
            {type:'response.created',response:{id}},
            {type:'response.output_item.done',item:{type:'message',role:'assistant',id:'msg-'+id,content:[{type:'output_text',text:'OK'}]}},
            {type:'response.completed',response:{id,usage:{input_tokens:0,input_tokens_details:null,output_tokens:0,output_tokens_details:null,total_tokens:0}}}
        ];
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
        return res.end(events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''));
    }
    seen.push(req.method+' '+path);
    res.writeHead(404);res.end();
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
await writeFile(join(home,'auth.json'),JSON.stringify({auth_mode:'chatgpt',OPENAI_API_KEY:null,
    tokens:{id_token:token,access_token:token,refresh_token:'fixture-only',account_id:account},last_refresh:new Date().toISOString()}),{mode:0o600});
await writeFile(join(home,'config.toml'),[
    'model = "gpt-6-luna"','model_reasoning_effort = "high"','approval_policy = "on-request"',
    'approvals_reviewer = "auto_review"','sandbox_mode = "read-only"','cli_auth_credentials_store = "file"',
    // Distinct loopback origins exercise the native independent destination
    // check after successful workspace discovery, without real backend traffic.
    'chatgpt_base_url = "'+url+'"','openai_base_url = "'+url.replace('127.0.0.1','localhost')+'/backend-api/codex"',
    '[features]','runtime_agent_instances = false',''
].join('\n'),{mode:0o600});
const app=spawn(binary,['app-server','--listen','stdio://'],{cwd,env:{
    PATH:'/usr/local/bin:/usr/bin:/bin',HOME:home,CODEX_HOME:home,LANG:'C.UTF-8',
    XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
    CODEX_EXEC_SERVER_URL:'none',CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(home,'managed_config.toml'),
    CODEX_ORDINARY_WORKER_USAGE_ONLY:'1',RUST_LOG:'warn'
},stdio:['pipe','pipe','pipe']});
let diagnostic='';
app.stderr.on('data',b=>{diagnostic=(diagnostic+b).slice(-3000)});
let seq=0;
const pending=new Map(),events=[];
createInterface({input:app.stdout}).on('line',line=>{
    let m;try{m=JSON.parse(line)}catch{return}
    if(m.method&&m.id!==undefined){violations.push('unexpected server approval request');return}
    const p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}
    else if(m.method)events.push(m);
});
app.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('native server exited'))}pending.clear()});
const rpc=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('RPC timeout: '+method))},18000);
    pending.set(id,{resolve,reject,timer});
    app.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
});
const wait=async pred=>{
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){const m=events.find(pred);if(m)return m;await new Promise(r=>setTimeout(r,50))}
    throw Error('Native notification timeout');
};
try{
    await rpc('initialize',{clientInfo:{name:'ordinary-worker-native-fixture',version:'1.0'},capabilities:{experimentalApi:true}});
    app.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'initialized'})+'\n');
    const start=await rpc('thread/start',{cwd,ephemeral:true,environments:[],model:'gpt-6-luna',
        approvalPolicy:'on-request',approvalsReviewer:'auto_review',sandbox:'read-only'});
    assert.equal(start.approvalsReviewer,'auto_review');
    assert.equal(start.reasoningEffort,'high');
    const threadId=start.thread.id;
    const usage=await rpc('account/rateLimits/read',{threadId,excludeResetCreditDetails:true});
    assert.equal(usage.accountId,account);
    assert.equal(usage.ordinaryUsageAllowed,true);
    const before=usageReads;
    const turn=await rpc('turn/start',{threadId,input:[{type:'text',text:'Reply with exactly OK.'}]});
    const end=await wait(m=>m.method==='turn/completed'&&m.params.threadId===threadId&&m.params.turn.id===turn.turn.id);
    assert.equal(end.params.turn.status,'completed',JSON.stringify(end.params.turn.error));
    assert.ok(events.some(m=>m.method==='item/completed'&&m.params.threadId===threadId&&m.params.item.type==='agentMessage'&&m.params.item.text==='OK'));
    assert.ok(usageReads>before,'turn admission must read fresh usage');
    assert.equal(modelRequests,1);
    assert.deepEqual(violations,[]);
    console.log('PASS eligible native account completed OK using the same synthetic identity');
    allowed=false;
    const exhausted=await rpc('account/rateLimits/read',{threadId,excludeResetCreditDetails:true});
    assert.equal(exhausted.accountId,account);
    assert.equal(exhausted.ordinaryUsageAllowed,false);
    await assert.rejects(rpc('turn/start',{threadId,input:[{type:'text',text:'Must not run'}]}),/ordinary worker usage blocked/);
    await assert.rejects(rpc('thread/start',{cwd,ephemeral:true,environments:[]}),/ordinary worker usage blocked/);
    assert.equal(modelRequests,1);
    assert.deepEqual(violations,[]);
    console.log('PASS exhaustion denied both existing turn and new thread despite remaining credits');
}catch(error){
    console.error(JSON.stringify({usageReads,modelRequests,seen,violations,diagnostic}));
    throw error;
}finally{
    if(app.exitCode===null&&app.signalCode===null){const done=once(app,'exit');app.kill('SIGTERM');const timer=setTimeout(()=>app.kill('SIGKILL'),2000);try{await done}finally{clearTimeout(timer)}}
    server.closeAllConnections();await new Promise(r=>server.close(r));
    await rm(root,{recursive:true,force:true});
}
