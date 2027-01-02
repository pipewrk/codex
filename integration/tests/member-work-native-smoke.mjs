// Exercise the installed native admission mode with a disposable loopback
// backend and synthetic credentials only. No real provider or account switch.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {watch} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {mkdtemp,mkdir,writeFile,readFile,rm,access,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {zstdDecompressSync,gunzipSync} from 'node:zlib';
import {randomUUID,createHash} from 'node:crypto';
import {createWorkforceBindingResolver} from '../worker-mcp/workforce-binding.mjs';
import {createNativeWorker} from '../worker-mcp/native-worker.mjs';
import {readNativeGoalTrace} from '../worker-mcp/native-goal.mjs';
import {createMemberWork,createDirectMemberWork,createMemberReceiptStore} from '../worker-mcp/member-work.mjs';
import {createMemberSessionRunner} from '../worker-mcp/member-session-runner.mjs';
import {createMemberActivity} from '../worker-mcp/member-activity.mjs';
import {createWorkforceRequests} from '../worker-mcp/workforce-requests.mjs';
import {nativeHookHint} from '../worker-mcp/native-hook-hint.mjs';
import {createMemberHookObserver} from '../worker-mcp/member-hook-observer.mjs';
import {createStopTurnReports} from '../worker-mcp/turn-stop-events.mjs';
import {DatabaseSync} from 'node:sqlite';
import {composeIngressTools} from '../worker-mcp/ingress-tools.mjs';
import {exportPulsePage} from '../worker-mcp/taskgraph-pulse-export.mjs';
import {publishPage,publishWork} from '../worker-mcp/taskgraph-pulse-import.mjs';

assert.ok(process.argv[2], 'Usage: node member-work-native-smoke.mjs /path/to/bin/codex');
const binary=resolve(process.argv[2]);
const root=await mkdtemp(join(tmpdir(),'codex-member-worker-'));
const home=join(root,'home'),cwd=join(root,'workspace'),receipts=join(root,'receipts');
await mkdir(receipts,{mode:0o700});
const hints=join(root,'hook-hints'),trackedHints=join(root,'tracked-hook-hints');await mkdir(hints,{mode:0o700});await mkdir(trackedHints,{mode:0o700});
const hookCommand=process.execPath+' '+fileURLToPath(new URL('../worker-mcp/native-hook-hint.mjs',import.meta.url))+' '+hints;
const trackedCommand=process.execPath+' '+fileURLToPath(new URL('../worker-mcp/native-hook-hint.mjs',import.meta.url))+' '+trackedHints+' --tracked-only';
await mkdir(home,{mode:0o700});
await writeFile(join(home,'hooks.json'),JSON.stringify({hooks:{Stop:[{hooks:[{type:'command',command:hookCommand,timeout:3,onFailure:'continue'},{type:'command',command:trackedCommand,timeout:3,onFailure:'continue'}]}]}}),{mode:0o600});

await mkdir(cwd,{mode:0o700});
await mkdir(join(cwd,'.taskgraph'));await writeFile(join(cwd,'.taskgraph/project.json'),JSON.stringify({project:{id:'native-fixture'}}));
const account='fixture-worker-workspace',user='fixture-worker-user';
const jwt=(claims)=>[Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify(claims)).toString('base64url'),'c2lnbmF0dXJl'].join('.');
const token=jwt({'https://api.openai.com/auth':{chatgpt_user_id:user,chatgpt_account_id:account,chatgpt_plan_type:'team'}});
let allowed=true,usageReads=0,modelRequests=0,writeIssued=false,followIssued=false,collaborationIssued=false,collaborationWaitIssued=false;
const seen=[],violations=[];
let goalFixtureActive=false,goalModelRequests=0,goalGate=null;
const goalTriggers=[];
const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.endsWith('/usage')&&req.method==='GET'){
        usageReads++;
        if(req.headers.authorization!=='Bearer '+token||req.headers['chatgpt-account-id']!==account)violations.push('usage identity mismatch');
        res.writeHead(200,{'Content-Type':'application/json'});
        return res.end(JSON.stringify({account_id:account,user_id:user,plan_type:'team',
            rate_limit:{allowed,limit_reached:!allowed,primary_window:{used_percent:allowed?1:100,limit_window_seconds:3600,reset_after_seconds:120,reset_at:2000000000}},
            spend_control:{reached:false},credits:{has_credits:true,unlimited:false,balance:'142.75'}}));
    }
    if(path.endsWith('/accounts/check')&&req.method==='GET'){
        res.writeHead(200,{'Content-Type':'application/json'});
        return res.end(JSON.stringify({accounts:[{id:account,workspace_backend_origin:'https://workspace-fixture.invalid',account_routing_override:'NO_CONSTRAINT'}]}));
    }
    if(path.endsWith('/responses')&&req.method==='POST'){
        modelRequests++;
        if(goalFixtureActive){
            goalModelRequests++;
            try{goalTriggers.push(JSON.parse(req.headers['x-codex-turn-metadata']??'{}').turn_trigger)}catch{}
            // This is the scripted synthetic provider, not an execution policy.
            // Any unexpected request after the scripted goal completion fails
            // the test; the native goal itself has no turn or token budget.
            if(goalModelRequests>3){violations.push('unexpected inference after scripted completion');res.writeHead(400);return res.end('unexpected synthetic request')}
        }
        if(goalFixtureActive&&goalModelRequests===2&&goalGate)await goalGate;
        if(!allowed)violations.push('model request after exhaustion');
        if(req.headers.authorization!=='Bearer '+token||req.headers['chatgpt-account-id']!==account)violations.push('model identity mismatch');
        const chunks=[];for await(const chunk of req)chunks.push(chunk);
        let body=Buffer.concat(chunks);
        if(req.headers['content-encoding']==='zstd')body=zstdDecompressSync(body);
        else if(req.headers['content-encoding']==='gzip')body=gunzipSync(body);
        const data=JSON.parse(body.toString('utf8'));
        const shouldWrite=!writeIssued&&JSON.stringify(data.input).includes('Deliver the fixture marker');
        const shouldFollow=!followIssued&&JSON.stringify(data.input).includes('Complete the existing fixture delivery');
        const shouldCollaborate=!collaborationIssued&&JSON.stringify(data.input).includes('Deliver the collaboration marker');
        const shouldCollaborateWait=collaborationIssued&&!collaborationWaitIssued&&JSON.stringify(data.input).includes('Deliver the collaboration marker');
        if(shouldCollaborateWait)collaborationWaitIssued=true;
        if(shouldCollaborate)collaborationIssued=true;
        if(shouldFollow)followIssued=true;
        if(shouldWrite)writeIssued=true;
        const id='fixture-response-'+modelRequests;
        const events=[
            {type:'response.created',response:{id}},
            {type:'response.output_item.done',item:goalFixtureActive&&goalModelRequests===2?{type:'function_call',namespace:'goals',name:'update_goal',call_id:'fixture-goal-complete',arguments:JSON.stringify({status:'complete'})}:shouldWrite||shouldFollow||shouldCollaborate||shouldCollaborateWait?{type:'function_call',name:'exec_command',call_id:shouldCollaborateWait?'fixture-collaboration-wait':shouldCollaborate?'fixture-collaboration':shouldFollow?'fixture-follow':'fixture-write',arguments:JSON.stringify({cmd:shouldCollaborateWait?'sleep 6; printf -- -verified >> collaboration.txt':shouldCollaborate?'printf collaboration > collaboration.txt':shouldFollow?'printf -- -continued >> delivered.txt':'printf delivery-verified > delivered.txt',workdir:cwd,login:false})}:{type:'message',role:'assistant',id:'msg-'+id,content:[{type:'output_text',text:'OK'}]}},
            {type:'response.completed',response:{id,usage:{input_tokens:goalFixtureActive?40:0,input_tokens_details:null,output_tokens:goalFixtureActive?20:0,output_tokens_details:null,total_tokens:goalFixtureActive?60:0}}}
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
    '[features]','runtime_agent_instances = false','hooks = true','goals = true',''
].join('\n'),{mode:0o600});
const app=spawn(binary,['app-server','--listen','stdio://'],{cwd,env:{
    PATH:'/usr/local/bin:/usr/bin:/bin',HOME:home,CODEX_HOME:home,LANG:'C.UTF-8',
    XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
    // Keep the local execution environment enabled: the native response
    // derives effective workspace roots from the selected environment.
    CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(home,'managed_config.toml'),
    CODEX_ORDINARY_WORKER_USAGE_ONLY:'1',RUST_LOG:'warn'
},stdio:['pipe','pipe','pipe']});
let diagnostic='';
app.stderr.on('data',b=>{diagnostic=(diagnostic+b).slice(-3000)});
let seq=0;
const pending=new Map(),events=[],listeners=new Set();
const notifications={listen:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},closed:()=>app.exitCode!==null||app.signalCode!==null};
createInterface({input:app.stdout}).on('line',line=>{
    let m;try{m=JSON.parse(line)}catch{return}
    if(m.method&&m.id!==undefined){violations.push('unexpected server approval request');return}
    const p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}
    else if(m.method){events.push(m);for(const listener of listeners)listener(m);}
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
const waitHookHint=async(threadId,turnId)=>{
 const expectedHint=nativeHookHint({hook_event_name:'Stop',session_id:threadId,turn_id:turnId});
    const hintPath=join(hints,expectedHint.id+'.json');
 return new Promise((resolve,reject)=>{
      let settled=false;
      const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);watcher.close();error?reject(error):resolve(value)};
      const read=()=>readFile(hintPath,'utf8').then(v=>finish(null,JSON.parse(v))).catch(e=>{if(e.code!=='ENOENT')finish(e)});
      const watcher=watch(hints,(_event,name)=>{if(name===expectedHint.id+'.json')read()});
      const timer=setTimeout(()=>finish(Error('native hook hint timeout')),15000);
      read();
    });
};
let hookObserver;
try{
    await rpc('initialize',{clientInfo:{name:'ordinary-worker-native-fixture',version:'1.0'},capabilities:{experimentalApi:true}});
    app.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'initialized'})+'\n');
    // Trust only the exact fixture declaration through the native config API.
    const listed=await rpc('hooks/list',{cwds:[cwd]});
    const fixtureHooks=listed.data.flatMap(d=>d.hooks).filter(h=>[hookCommand,trackedCommand].includes(h.command));
    assert.equal(fixtureHooks.length,2);
    const hook=fixtureHooks.find(h=>h.command===hookCommand);
    assert.ok(hook?.key&&hook?.currentHash,'fixture hook discovery');
    assert.equal(hook.sourcePath,join(home,'hooks.json'));
    await rpc('config/batchWrite',{edits:[{keyPath:'hooks.state',value:Object.fromEntries(fixtureHooks.map(h=>[h.key,{trusted_hash:h.currentHash}])),mergeStrategy:'upsert'}],reloadUserConfig:true});
    const trusted=(await rpc('hooks/list',{cwds:[cwd]})).data.flatMap(d=>d.hooks).find(h=>h.key===hook.key);
    assert.equal(trusted?.trustStatus,'trusted');
    const {project}=await rpc('project/create',{name:'Native commissioning fixture',roots:[{path:cwd}],idempotencyKey:randomUUID()});
    const caller={issuer:'fixture',subject:'fixture-member'};
    const publishedTurnReports=[];
    const fixtureScope={...caller,hostId:'atlas',inboxId:'sub_owner_fixture',ownerFingerprint:createHash('sha256').update(JSON.stringify([user,account])).digest('hex')};
    const turnReports=createStopTurnReports({db:new DatabaseSync(':memory:'),scope:fixtureScope,
      verifyRoute:async candidate=>candidate.subject===caller.subject&&candidate.inboxId===fixtureScope.inboxId,
      events:{capabilities:{contract:'federation/1',durable:true},publish:async event=>{
        publishedTurnReports.push(event);
        return {state:'stored',stream:'FIXTURE',sequence:publishedTurnReports.length,duplicate:false};
      }}});
    hookObserver=await createMemberHookObserver({directory:trackedHints,turnReports,store:createMemberReceiptStore(receipts),worker:createNativeWorker({withRpc:fn=>fn(rpc),readGoalTrace:args=>readNativeGoalTrace({...args,home})}),...caller,isCurrent:()=>true});
    const work=createDirectMemberWork({...caller,hookObserver,withRpc:fn=>fn(async(m,p)=>{const r=await rpc(m,p);if(m==='thread/start'){assert.equal(r.activePermissionProfile?.id,':workspace');assert.equal(r.approvalPolicy,'on-request');assert.equal(r.approvalsReviewer,'auto_review');console.log('effective',JSON.stringify({projectId:r.thread.projectId,cwd:r.cwd,provider:r.modelProvider,permission:r.activePermissionProfile,approval:r.approvalPolicy,reviewer:r.approvalsReviewer,sandbox:r.sandbox,roots:r.runtimeWorkspaceRoots}));}return r}),store:createMemberReceiptStore(receipts),isCurrent:()=>true});
    const requestId=randomUUID();
    const args={requestId,projectId:project.id,brief:'Reply with exactly OK.'};
    const submitted=await work.callTool(caller,{name:'member_commission',arguments:args});
    console.log('Commission receipt:',JSON.stringify(submitted.structuredContent));
    assert.equal(submitted.structuredContent.status,'accepted');
    const {threadId,turnId}=submitted.structuredContent;
    // A filesystem notification or already durable hint wakes this exact
    // readback. The stop hook itself does not establish native completion.
    const hint=await waitHookHint(threadId,turnId);
    assert.equal(hint.threadId,threadId);assert.equal(hint.turnId,turnId);
    assert.deepEqual(Object.keys(hint).sort(),['schemaVersion','id','source','boundary','threadId','turnId','observedAt'].sort());
    const end=await wait(m=>m.method==='turn/completed'&&m.params.threadId===threadId&&m.params.turn.id===turnId);
    assert.equal(end.params.turn.status,'completed',JSON.stringify(end.params.turn.error));
    const automatic=await new Promise((resolve,reject)=>{
      const dir=join(trackedHints,'observed'),name=requestId+'.json';
      let settled=false;
      const finish=(e,v)=>{if(settled)return;settled=true;clearTimeout(timer);watcher.close();e?reject(e):resolve(v)};
      const read=()=>hookObserver.read(requestId).then(v=>{if(v)finish(null,v)}).catch(finish);
      const watcher=watch(dir,(_event,file)=>{if(file===name)read()});
      const timer=setTimeout(()=>finish(Error('owner hook observer timeout')),15000);
      read();
    });
    const directReceipt=await createMemberReceiptStore(receipts).read(requestId);
    const nativeResult=await createNativeWorker({withRpc:fn=>fn(rpc)}).result({
      receipt:directReceipt,checkAuthority:async()=>assert.equal(directReceipt.subject,caller.subject)
    });
    assert.equal(nativeResult.commissionMatched,true,'original commission must match native initiating message');
    assert.equal(nativeResult.turnId,turnId);
    assert.equal(automatic.turnId,turnId);assert.equal(automatic.turnStatus,'completed');
    await turnReports.flush(()=>true);
    assert.equal(publishedTurnReports.length,1);
    assert.equal(publishedTurnReports[0].data.threadId,threadId);
    assert.equal(publishedTurnReports[0].data.turnId,turnId);
    assert.equal(publishedTurnReports[0].data.inboxId,fixtureScope.inboxId);
    assert.equal(publishedTurnReports[0].data.lastAssistantMessage,'OK');
    console.log('PASS actual native Stop reaches the exact owner-bound turn Events publisher fixture');

    console.log('PASS owner broker automatically verifies native terminal receipt from tracked hook before result call');

    const output=await work.callTool(caller,{name:'member_result',arguments:{requestId}});
    assert.equal(output.structuredContent.output,'OK');
    assert.equal(output.structuredContent.turnStatus,'completed');
    console.log('PASS actual trusted native Stop hook, durable exact-turn hint and verified original result');
    assert.equal((await work.callTool(caller,{name:'member_commission',arguments:args})).structuredContent.turnId,turnId);
    assert.equal(modelRequests,1);
    // The earlier proof exercises the Events bridge. Later cases retain the
    // installed receipt-only assembly used for the incumbent Goal contract.
    hookObserver.close();
    hookObserver=await createMemberHookObserver({directory:trackedHints,store:createMemberReceiptStore(receipts),worker:createNativeWorker({withRpc:fn=>fn(rpc),readGoalTrace:args=>readNativeGoalTrace({...args,home})}),...caller,isCurrent:()=>true});
    const fingerprint=createHash('sha256').update(JSON.stringify([user,account])).digest('hex');
    const placements=new Map();
    let placementCalls=0;
    const bindingResolver=createWorkforceBindingResolver({
      claimAssignment:async(c,r)=>{
        placementCalls++;
        const grant={...c,projectId:r.projectId,requestId:r.requestId,briefDigest:r.briefDigest,workerId:'fixture-native',ownerRef:'fixture-owner',revision:'fixture-grant',expiresAt:Date.now()+120000};
        placements.set(r.requestId,grant);return grant;
      },
      readAssignment:async(c,r)=>placements.get(r.requestId),
      resolveWorker:async g=>({workerId:g.workerId,ownerRef:g.ownerRef,assignmentScoped:true,worker:createNativeWorker({expectedOwner:fingerprint,withRpc:fn=>fn(async(m,p)=>{try{const r=await rpc(m,p);if(m==='thread/start')console.log('implementation effective',JSON.stringify({projectId:r.thread.projectId,permission:r.activePermissionProfile,sandbox:r.sandbox,roots:r.runtimeWorkspaceRoots}));return r}catch(e){console.log('native smoke RPC error',m,e.message);throw e}})})})
    });
    const shared=createMemberWork({...caller,resolveBinding:bindingResolver,store:createMemberReceiptStore(receipts),isCurrent:()=>true});
    const sharedArgs={...args,projectId:'taskgraph:native-fixture',brief:'Deliver the fixture marker in delivered.txt.',requestId:randomUUID(),executionMode:'implement'};
    const sharedReceipt=(await shared.callTool(caller,{name:'member_commission',arguments:sharedArgs})).structuredContent;
    assert.equal(sharedReceipt.status,'accepted');
    assert.equal(sharedReceipt.executionMode,'implement');assert.equal(sharedReceipt.nativeProjectId,project.id);
    const sharedEnd=await wait(m=>m.method==='turn/completed'&&m.params.threadId===sharedReceipt.threadId&&m.params.turn.id===sharedReceipt.turnId);
    assert.equal(sharedEnd.params.turn.status,'completed');
    assert.equal((await shared.callTool(caller,{name:'member_result',arguments:{requestId:sharedArgs.requestId}})).structuredContent.output,'OK');
    assert.equal((await shared.callTool(caller,{name:'member_commission',arguments:sharedArgs})).structuredContent.turnId,sharedReceipt.turnId);
    assert.equal(placementCalls,1);assert.equal(modelRequests,3);
    assert.equal(await readFile(join(cwd,'delivered.txt'),'utf8'),'delivery-verified');
    assert.ok(events.some(e=>e.method==='item/completed'&&e.params.threadId===sharedReceipt.threadId&&e.params.item?.type==='commandExecution'&&e.params.item.exitCode===0));
    console.log('PASS canonical project resolution and actual native workspace file write');
    const follow={...sharedArgs,requestId:randomUUID(),continueFrom:sharedArgs.requestId,brief:'Complete the existing fixture delivery.'};
    const continued=(await shared.callTool(caller,{name:'member_commission',arguments:follow})).structuredContent;
    console.log('Continuation receipt:',JSON.stringify(continued));
    assert.equal(continued.status,'accepted');assert.equal(continued.threadId,sharedReceipt.threadId);assert.notEqual(continued.turnId,sharedReceipt.turnId);
    assert.deepEqual(continued.executor,sharedReceipt.executor);
    const followEnd=await wait(m=>m.method==='turn/completed'&&m.params.threadId===continued.threadId&&m.params.turn.id===continued.turnId);
    assert.equal(followEnd.params.turn.status,'completed');
    assert.equal(await readFile(join(cwd,'delivered.txt'),'utf8'),'delivery-verified-continued');
    const followResult=(await shared.callTool(caller,{name:'member_result',arguments:{requestId:follow.requestId}})).structuredContent;
    assert.equal(followResult.deliveryStatus,'needs_review');assert.equal(followResult.executionEvidence.successfulCommands,1);
    assert.equal((await shared.callTool(caller,{name:'member_commission',arguments:follow})).structuredContent.turnId,continued.turnId);
    assert.equal((await shared.callTool(caller,{name:'member_result',arguments:{requestId:sharedArgs.requestId}})).structuredContent.turnId,sharedReceipt.turnId);
    assert.equal(placementCalls,2);assert.equal(modelRequests,5);
    console.log('PASS same native thread continuation, original owner, two verified file effects and no replay');

    allowed=false;
    const denied=await work.callTool(caller,{name:'member_commission',arguments:{...args,requestId:randomUUID()}});
    assert.equal(denied.structuredContent.status,'pending');
    assert.equal(denied.structuredContent.reason,'ordinary_blocked');
    assert.equal(modelRequests,5);
    const pendingId=denied.structuredContent.requestId;
    assert.equal((await work.callTool(caller,{name:'member_result',arguments:{requestId:pendingId}})).structuredContent.status,'pending');
    allowed=true;
    const resumed=(await work.callTool(caller,{name:'member_resume',arguments:{requestId:pendingId}})).structuredContent;
    assert.equal(resumed.status,'accepted');
    const resumedEnd=await wait(m=>m.method==='turn/completed'&&m.params.threadId===resumed.threadId&&m.params.turn.id===resumed.turnId);
    assert.equal(resumedEnd.params.turn.status,'completed');
    assert.equal((await work.callTool(caller,{name:'member_result',arguments:{requestId:pendingId}})).structuredContent.output,'OK');
    assert.equal((await work.callTool(caller,{name:'member_resume',arguments:{requestId:pendingId}})).structuredContent.turnId,resumed.turnId);
    assert.equal(modelRequests,6);assert.deepEqual(violations,[]);
    console.log('PASS native direct and bound commission, pending/resume, persisted results, replay and entitlement denial (synthetic provider and explicit assignment grant)');

    // Independently accepted session: the sponsor has no native RPC
    // connection. Only the recipient runner can execute, observe or steer.
    const sponsor={issuer:caller.issuer,subject:'fixture-sponsor'};
    const runner={...caller,runner:true},sessionId=randomUUID(),jobId=randomUUID();
    const policy={issuer:caller.issuer,members:[sponsor,caller].map(c=>({subject:c.subject,username:c.subject}))};
    const native=createMemberSessionRunner({...caller,memberName:caller.subject,directory:receipts,isCurrent:()=>true,workerFactory:opts=>createNativeWorker({...opts,withRpc:fn=>fn(rpc)}),activityFactory:opts=>createMemberActivity({...opts,withRpc:fn=>fn(rpc,notifications)})});
    const workforce=createWorkforceRequests({databasePath:join(root,'workforce.sqlite'),policy,isCurrent:()=>true});
    const invoke=(actor,name,args)=>workforce.callTool(actor,{name,arguments:args},actor.runner?native:null);
    const tick=()=>invoke(runner,'workforce_runner_tick',{sessionId});
    try{
      const offer=await invoke(sponsor,'workforce_request',{requestId:sessionId,recipient:caller.subject,projectRef:'taskgraph:native-fixture',brief:'Collaborative native delivery',executionMode:'implement',shareWorkerActivity:true});
      assert.equal(offer.structuredContent.status,'pending');
      await invoke(caller,'workforce_accept',{requestId:sessionId,decision:'accept'});
      const challenge=workforce.createRunnerChallenge(caller,sessionId).structuredContent.challenge;
      assert.equal((await invoke(runner,'workforce_runner_activate',{sessionId,challenge})).structuredContent.activated,true);
      await invoke(sponsor,'workforce_session_job',{sessionId,requestId:jobId,brief:'Deliver the collaboration marker in collaboration.txt.'});
      assert.equal((await tick()).structuredContent.status,'accepted');
      const receipt=(await invoke(sponsor,'workforce_read',{requestId:jobId})).structuredContent.executionReceipt;
      const nativeThread=receipt.threadId,nativeTurn=receipt.turnId;
      await wait(m=>m.method==='item/started'&&m.params.threadId===nativeThread&&m.params.item?.type==='commandExecution'&&m.params.item.command?.includes('sleep 6'));
      assert.equal((await tick()).structuredContent.status,'activity_observed');
      const activity=(await invoke(sponsor,'workforce_activity',{requestId:jobId})).structuredContent.activity;
      assert.equal(activity.turnId,nativeTurn);assert.equal(activity.executor.member,caller.subject);assert.equal(activity.executor.accountRef,'codex-'+fingerprint.slice(0,12));
      assert.ok(activity.items.some(i=>i.type==='commandExecution'));
      console.log('Native event window:',JSON.stringify({status:activity.eventWindow?.status,events:activity.nativeEvents?.map(e=>({type:e.type,itemType:e.item?.type,status:e.item?.status}))}));
      assert.ok(activity.nativeEvents?.some(e=>e.type==='item_started'&&e.item?.type==='commandExecution'));
      assert.ok(!activity.nativeEvents.some(e=>e.item?.command!==undefined||e.item?.output!==undefined||e.type==='command_output_delta'));assert.ok(!activity.items.some(i=>i.command!==undefined||i.output!==undefined||i.type==='userMessage'||i.type==='reasoning'));
      const messageId=randomUUID(),steer={requestId:jobId,expectedTurnId:nativeTurn,messageId,message:'Coordinator fixture context: preserve the marker.'};
      assert.equal((await invoke(sponsor,'workforce_steer',steer)).structuredContent.status,'queued');
      assert.equal((await tick()).structuredContent.status,'intervention_accepted');
      assert.equal((await invoke(sponsor,'workforce_steer',steer)).structuredContent.status,'accepted');
      // The isolated stdio fixture uses one RPC connection. The observer
      // unsubscribes that connection at the end of its window, so use
      // native history (not a notification on that closed subscription)
      // to establish terminal status independently.
      let completed;
      const completeDeadline=Date.now()+20000;
      do{
        completed=(await rpc('thread/turns/list',{threadId:nativeThread,limit:1,itemsView:'summary'})).data[0];
        if(completed?.status==='completed')break;
        await new Promise(r=>setTimeout(r,150));
      }while(Date.now()<completeDeadline);
      assert.equal(completed?.id,nativeTurn);
      assert.equal(completed?.status,'completed');
      assert.equal(await readFile(join(cwd,'collaboration.txt'),'utf8'),'collaboration-verified');
      const actual=await rpc('thread/turns/list',{threadId:nativeThread,limit:10,itemsView:'full'});
      assert.equal(actual.data.length,1);
      assert.equal(actual.data[0].id,nativeTurn);
      assert.ok(actual.data[0].items.some(i=>i.type==='userMessage'&&(i.clientId===messageId||JSON.stringify(i.content??[]).includes(steer.message))));
      for(let i=0;i<3;i++){await tick();if((await invoke(sponsor,'workforce_read',{requestId:jobId})).structuredContent.status==='completed')break}
      assert.equal((await invoke(sponsor,'workforce_read',{requestId:jobId})).structuredContent.status,'completed');
      assert.deepEqual(violations,[]);
      console.log('PASS native recipient session activity and exact-turn sponsor intervention, actual workspace effect, no replacement turn');
    }finally{workforce.close();native.close()}

    // Actual native hook -> original receipt -> existing TaskGraph and Pulse
    // projection. Use a disposable graph and an in-memory CAS receiver, never
    // publish a synthetic attempt to the production dashboard.
    const tgInstalled=await Promise.all(['/usr/local/bin/tg','/opt/taskgraph/current/dist/src/empirical-work/public.js'].map(p=>access(p).then(()=>true,()=>false))).then(v=>v.every(Boolean));
    if(tgInstalled){
      const pulseRoot=join(root,'pulse-workspace');
      await mkdir(join(pulseRoot,'.taskgraph/tasks'),{recursive:true});
      await mkdir(join(pulseRoot,'.taskgraph/decisions'));
      await writeFile(join(pulseRoot,'.taskgraph/project.json'),JSON.stringify({schemaVersion:1,taskSchemaVersion:2,outputContractVersion:2,project:{id:'codex',label:'Disposable fixture'},planning:{root:'.taskgraph',tracking:'tracked'},localState:{root:'.taskgraph/local',tracking:'ignored'},graphs:[{id:'codex',label:'Fixture',tasksRoot:'tasks',decisionsRoot:'decisions',governingReading:[]}],commands:[],externalReadingSources:[]}));
      const task='---\nid: fixture\ntitle: Fixture native evidence\nstage: engineering\nstatus: proposed\npriority: normal\ndepends_on: []\ndecision_dependencies: []\nconflicts_with: []\nupdated_at: "2026-12-20"\n---\n\n# Fixture native evidence\n\nObserve the existing native result.\n';
      await writeFile(join(pulseRoot,'.taskgraph/tasks/fixture.md'),task);
      const git=(...args)=>execFileSync('/usr/bin/git',args,{cwd:pulseRoot,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
      git('init','-q');git('add','.taskgraph');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm','Fixture');
      const binding={projectId:'codex',taskId:'codex/fixture',taskRevision:createHash('sha256').update(task).digest('hex'),repositoryRevision:git('rev-parse','HEAD')};
      const {project:boundProject}=await rpc('project/create',{name:'Pulse evidence fixture',roots:[{path:pulseRoot}],idempotencyKey:randomUUID()});
      const databasePath=join(root,'hook-publication.sqlite');
      const local=createWorkforceRequests({databasePath,policy,isCurrent:()=>true});
      try{
        const ingress=composeIngressTools(local,work),id=randomUUID();
        const call=(name,args)=>ingress.callTool(caller,{name,arguments:args});
        const accepted=(await call('member_commission',{projectId:boundProject.id,requestId:id,brief:'Reply with exactly OK for hook publication.',taskgraph:binding,shareTaskGraphEvidence:true})).structuredContent;
        assert.equal(accepted.status,'accepted',JSON.stringify({status:accepted.status,reason:accepted.reason}));
        assert.equal(accepted.pulsePublication.status,'recorded');
        const before=await exportPulsePage({databasePath});
        assert.equal(before.records.length,1);assert.equal(before.records[0].state,'in_progress');
        const wake=await waitHookHint(accepted.threadId,accepted.turnId);
        assert.equal(wake.boundary,'Stop');
        // A Stop hook may precede the actual completed notification; the
        // native notification is independent evidence, not an inferred result.
        await wait(m=>m.method==='turn/completed'&&m.params.threadId===wake.threadId&&m.params.turn.id===wake.turnId);
        const observed=(await call('member_result',{requestId:id})).structuredContent;
        assert.equal(observed.turnId,wake.turnId);assert.equal(observed.turnStatus,'completed');assert.equal(observed.pulsePublication.status,'recorded');
        const after=await exportPulsePage({databasePath,cursor:before.nextCursor});
        assert.equal(after.records.length,1);assert.equal(after.records[0].state,'needs_review');
        assert.equal(after.records[0].runReference.runId,wake.threadId+'/'+wake.turnId);
        let saved=null,revision=0;
        const publish=r=>publishWork(r,{get:async()=>saved,put:async(_url,opts)=>{
          const body=JSON.parse(opts.body);assert.equal(body.expectedRevision,saved?.revision);
          saved={work:body.work,revision:String(++revision)};return {workId:saved.work.id,revision:saved.revision};
        }});
        await publishPage(before,{cursor:0,publish});await publishPage(after,{cursor:before.nextCursor,publish});
        assert.equal(saved.work.state,'needs_review');assert.equal(saved.work.taskReference.taskId,binding.taskId);
        assert.ok(!JSON.stringify(saved).includes('Reply with exactly OK'));
        assert.ok(!JSON.stringify(saved).includes('acceptance.recorded'));
        console.log('PASS actual native hook and verified TaskGraph binding -> original result -> existing Pulse CAS projection (disposable receiver)');
      }finally{local.close()}
    }else console.log('SKIP native hook Pulse projection: installed TaskGraph contract unavailable');

    // Deliberately invalidate ONLY the disposable capture directory.
    // Native execution must succeed even when the capture sink refuses.
    await chmod(hints,0o755);
    const failedCaptureRequest=randomUUID();
    const failure=(await work.callTool(caller,{name:'member_commission',arguments:{...args,requestId:failedCaptureRequest}})).structuredContent;
    assert.equal(failure.status,'accepted');
    await wait(m=>m.method==='turn/completed'&&m.params.threadId===failure.threadId&&m.params.turn.id===failure.turnId);
    const outcome=(await work.callTool(caller,{name:'member_result',arguments:{requestId:failedCaptureRequest}})).structuredContent;
    assert.equal(outcome.turnStatus,'completed');
    const missing=nativeHookHint({hook_event_name:'Stop',session_id:failure.threadId,turn_id:failure.turnId});
    await assert.rejects(access(join(hints,missing.id+'.json')),{code:'ENOENT'});
    await chmod(hints,0o700);
    assert.deepEqual(violations,[]);
    console.log('PASS native execution completes when the capture sink is unavailable');

    // Exercise the actual member broker Goal lifecycle with the installed
    // native binary, including an intermediate Stop before completion.
    const goalStore=createMemberReceiptStore(receipts);
    let wrappedGoalCompletion=false;
    const goalWorker=createNativeWorker({withRpc:fn=>fn(rpc),readGoalTrace:async args=>{
      const trace=await readNativeGoalTrace({...args,home});
      return wrappedGoalCompletion&&trace?{...trace,completion:null}:trace;
    }});
    const goalWork=createDirectMemberWork({...caller,store:goalStore,worker:goalWorker,hookObserver,isCurrent:()=>true});
    const goalRequestId=randomUUID(),goalArgs={requestId:goalRequestId,projectId:project.id,brief:'Demonstrate native Goal continuation through the original member request until completion is verified.',nativeGoal:true};
    let releaseGoal;
    goalGate=new Promise(resolve=>{releaseGoal=resolve});
    goalFixtureActive=true;
    const goalReceipt=(await goalWork.callTool(caller,{name:'member_commission',arguments:goalArgs})).structuredContent;
    console.log('Goal commission receipt:',JSON.stringify(goalReceipt));
    assert.equal(goalReceipt.status,'accepted');
    const goalThread=goalReceipt.threadId;
    try{
      await wait(m=>m.method==='turn/completed'&&m.params.threadId===goalThread&&m.params.turn.id===goalReceipt.turnId);
      await wait(m=>m.method==='turn/started'&&m.params.threadId===goalThread&&m.params.turn.id!==goalReceipt.turnId);
      const interim=(await goalWork.callTool(caller,{name:'member_result',arguments:{requestId:goalRequestId}})).structuredContent;
      console.log('Goal intermediate observation:',JSON.stringify({goalStatus:interim.goalStatus,assignmentStatus:interim.assignmentStatus,goalReason:interim.goalReason,turnStatus:interim.turnStatus,latestTurnId:interim.latestTurnId}));
      assert.equal(interim.assignmentStatus,'running');assert.notEqual(interim.deliveryStatus,'needs_review');
      assert.equal(interim.turnId,goalReceipt.turnId);
      assert.equal(await hookObserver.read(goalRequestId),null);
      const prematureId=randomUUID();
      const premature=(await goalWork.callTool(caller,{name:'member_commission',arguments:{
        requestId:prematureId,continueFrom:goalRequestId,projectId:project.id,brief:'Review the completed Goal.',nativeGoal:false
      }})).structuredContent;
      assert.equal(premature.reason,'native_goal_not_complete');
      assert.equal(await goalStore.read(prematureId),null);
    }finally{releaseGoal()}
    await wait(m=>m.method==='thread/goal/updated'&&m.params.goal?.threadId===goalThread&&m.params.goal?.status==='complete');
    const goalTurns=events.filter(m=>m.method==='turn/started'&&m.params.threadId===goalThread);
    assert.equal(new Set(goalTurns.map(m=>m.params.turn.id)).size,2);
    await wait(m=>m.method==='turn/completed'&&m.params.threadId===goalThread&&m.params.turn.id===goalTurns.at(-1).params.turn.id);
    const finalGoal=(await rpc('thread/goal/get',{threadId:goalThread})).goal;
    assert.equal(finalGoal.status,'complete');assert.equal(finalGoal.tokenBudget,null);
    const observed=(await goalWork.callTool(caller,{name:'member_result',arguments:{requestId:goalRequestId}})).structuredContent;
    const goalRollout=(await rpc('thread/read',{threadId:goalThread,includeTurns:false})).thread.path;
    const trace=await readNativeGoalTrace({path:goalRollout,threadId:goalThread,turnId:goalReceipt.turnId,requestId:goalRequestId,ownerFingerprint:fingerprint,binding:(await goalStore.read(goalRequestId)).goalBinding,home});
    console.log('Goal final readback:',JSON.stringify({assignmentStatus:observed.assignmentStatus,goalStatus:observed.goalStatus,goalReason:observed.goalReason,completionTurnId:observed.completionTurnId,trace}));
    assert.equal(observed.assignmentStatus,'complete');assert.equal(observed.deliveryStatus,'needs_review');
    assert.equal(observed.turnId,goalReceipt.turnId);assert.equal(observed.completionTurnId,goalTurns.at(-1).params.turn.id);
    const verifiedHook=await new Promise((resolve,reject)=>{
      const dir=join(trackedHints,'observed'),name=goalRequestId+'.json';
      let settled=false;
      const finish=(e,v)=>{if(settled)return;settled=true;clearTimeout(timer);watcher.close();e?reject(e):resolve(v)};
      const read=()=>hookObserver.read(goalRequestId).then(v=>{if(v)finish(null,v)}).catch(finish);
      const watcher=watch(dir,(_event,file)=>{if(file===name)read()});
      const timer=setTimeout(()=>finish(Error('Goal hook observer timeout')),15000);
      read();
    });
    assert.equal(verifiedHook.completionTurnId,observed.completionTurnId);
    assert.equal(verifiedHook.turnId,goalReceipt.turnId);
    assert.equal((await goalWork.callTool(caller,{name:'member_commission',arguments:goalArgs})).structuredContent.turnId,goalReceipt.turnId);
    assert.equal((await goalWork.callTool(caller,{name:'member_resume',arguments:{requestId:goalRequestId}})).structuredContent.goalStatus,'complete');
    console.log('Native goal accounting readback:',JSON.stringify({tokensUsed:finalGoal.tokensUsed,timeUsedSeconds:finalGoal.timeUsedSeconds,tokenBudget:finalGoal.tokenBudget,goalModelRequests,goalTriggers}));
    // Native Goal accounting and provider response usage are distinct.
    const turnIds=new Set(goalTurns.map(m=>m.params.turn.id));
    const usageRecords=(await readFile(goalRollout,'utf8')).split('\n').filter(line=>line.includes('"token_usage_record"')).flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}}).filter(record=>record.type==='token_usage_record'&&record.payload?.thread_id===goalThread&&turnIds.has(record.payload.turn_id));
    const usageByResponse=new Map(usageRecords.map(record=>[record.payload.response_id,record.payload.usage.total_tokens]));
    console.log('Native goal response accounting:',JSON.stringify({responses:usageByResponse.size,tokens:[...usageByResponse.values()].reduce((a,b)=>a+b,0)}));
    assert.equal(usageByResponse.size,3);
    assert.equal([...usageByResponse.values()].reduce((a,b)=>a+b,0),180);
    assert.ok(Number.isSafeInteger(finalGoal.tokensUsed)&&finalGoal.tokensUsed>=0);
    assert.equal(goalModelRequests,3);
    assert.deepEqual(goalTriggers.slice(1),['goal','goal']);
    assert.deepEqual(violations,[]);
    console.log('PASS native goal without a budget: automatic continuation, native completion tool, usage observed; accounted tokens '+finalGoal.tokensUsed);

    goalFixtureActive=false;
    // Keep the real native Goal and turn timestamps. Model the Code Mode
    // history projection, which omits the direct Goal tool result.
    wrappedGoalCompletion=true;
    const reviewArgs={requestId:randomUUID(),continueFrom:goalRequestId,projectId:project.id,
      brief:'Review the completed synthetic Goal and return a read-only result.',nativeGoal:false};
    const review=(await goalWork.callTool(caller,{name:'member_commission',arguments:reviewArgs})).structuredContent;
    assert.equal(review.status,'accepted',JSON.stringify(review));
    assert.equal(review.threadId,goalThread);
    assert.notEqual(review.turnId,goalReceipt.turnId);
    await wait(m=>m.method==='turn/completed'&&m.params.threadId===goalThread&&m.params.turn.id===review.turnId);
    const reviewReceipt=await goalStore.read(reviewArgs.requestId);
    assert.equal(reviewReceipt.continuation.turnId,observed.completionTurnId);
    assert.equal(reviewReceipt.workerEvidence.ownerFingerprint,fingerprint);
    assert.equal(reviewReceipt.workerEvidence.nativeProjectId,project.id);
    assert.equal((await rpc('thread/goal/get',{threadId:goalThread})).goal.createdAt,finalGoal.createdAt);
    assert.equal((await goalWork.callTool(caller,{name:'member_commission',arguments:reviewArgs})).structuredContent.turnId,review.turnId);
    console.log('PASS managed continuation of wrapped Goal completion reuses the original owner, project and thread');




}catch(error){
    console.error(JSON.stringify({usageReads,modelRequests,seen,violations,diagnostic}));
    throw error;
}finally{
    hookObserver?.close();
    if(app.exitCode===null&&app.signalCode===null){const done=once(app,'exit');app.kill('SIGTERM');const timer=setTimeout(()=>app.kill('SIGKILL'),2000);try{await done}finally{clearTimeout(timer)}}
    server.closeAllConnections();await new Promise(r=>server.close(r));
    await rm(root,{recursive:true,force:true});
}
