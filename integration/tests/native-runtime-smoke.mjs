// Offline native single-App-Server proof. Two explicitly configured synthetic
// Responses providers; no ChatGPT credentials, account switching or metering.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {createServer as createTcpServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {createExecutionDelegation} from './fixtures/executor-lease.mjs';

assert.ok(process.argv[2], 'Usage: node integration/tests/native-runtime-smoke.mjs /path/to/native/bin/codex');
const binary=resolve(process.argv[2]);
const root=await mkdtemp(join(homedir(),'.codex-native-fixture-'));
const home=join(root,'home'), cwd=join(root,'workspace');
await mkdir(home,{mode:0o700});await mkdir(cwd,{mode:0o700});
const received=[];
const firstRequests=new Set();
let releaseOverlap;
const overlap=new Promise(resolve=>{releaseOverlap=resolve;});
let overlapTimer;
const children=[];
let selected;
const marker='ATLAS-DELEGATED-FIXTURE-READ';
await writeFile(join(cwd,'marker.txt'),marker+'\n',{mode:0o600});
const provider=async label=>{
  const server=createServer(async(req,res)=>{
    if(req.method!=='POST'||!req.url.endsWith('/responses')){
      res.writeHead(404);res.end();return;
    }
    try{
      let body='';
      for await(const chunk of req)body+=chunk;
      const data=JSON.parse(body);
      received.push({label,model:data.model,input:data.input});
      const id='response-'+label+'-'+received.length;
      const hasResult=JSON.stringify(data.input).includes(marker);
      const shouldRead=label==='b'&&!received.slice(0,-1).some(r=>r.label==='b');
      const item=shouldRead?{type:'function_call',name:'exec_command',call_id:'delegated-read',arguments:JSON.stringify({cmd:'cat marker.txt',workdir:cwd,environment_id:selected.environmentId,login:false})}:{type:'message',role:'assistant',id:'msg-'+id,content:[{type:'output_text',text:'fixture-provider-'+label+(hasResult?' read verified':'')}]};
      const events=[
        {type:'response.created',response:{id}},
        {type:'response.output_item.done',item},
        {type:'response.completed',response:{id,usage:{input_tokens:0,input_tokens_details:null,output_tokens:0,output_tokens_details:null,total_tokens:0}}}
      ];
      // Both distinct native turns must reach their providers before either
      // initial response can complete. This is an overlap barrier, not a sleep.
      if(!firstRequests.has(label)){
        if(firstRequests.size===0)overlapTimer=setTimeout(()=>releaseOverlap(false),10000);
        firstRequests.add(label);
        if(firstRequests.size===2){clearTimeout(overlapTimer);releaseOverlap(true);}
        assert.equal(await overlap,true,'both providers must receive concurrent requests');
      }
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
      res.end(events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''));
    }catch(error){console.error('fixture provider',label,'failed:',error.message);res.writeHead(400);res.end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {server,url:'http://127.0.0.1:'+server.address().port+'/v1'};
};
const a=await provider('a'),b=await provider('b');
const config=['model = "mock-model"','model_provider = "fixture_a"','approval_policy = "never"','sandbox_mode = "read-only"','[features]','unified_exec = true',
  ...[['fixture_a',a.url],['fixture_b',b.url]].flatMap(([name,url])=>['[model_providers.'+name+']','name = "'+name+'"','base_url = "'+url+'"','wire_api = "responses"','requires_openai_auth = false','request_max_retries = 0','stream_max_retries = 0']), ''].join('\n');
await writeFile(join(home,'config.toml'),config,{mode:0o600});
const app=spawn(binary,['app-server','--listen','stdio://'],{
  cwd,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:home,CODEX_HOME:home,LANG:'C.UTF-8',
    XDG_CONFIG_HOME:join(home,'config'),XDG_DATA_HOME:join(home,'data'),
    CODEX_EXEC_SERVER_URL:'none',CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(home,'managed_config.toml'),RUST_LOG:'warn'},
  stdio:['pipe','pipe','pipe']});
app.stderr.on('data',c=>process.stderr.write(c));
const pending=new Map(),events=[];
let seq=0;
createInterface({input:app.stdout}).on('line',line=>{
  let msg;try{msg=JSON.parse(line);}catch{return;}
  const p=pending.get(msg.id);
  if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(new Error(msg.error.message)):p.resolve(msg.result);}
  else if(msg.method)events.push(msg);
});
app.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('App Server exited'));}pending.clear();});
const rpc=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(new Error('RPC timeout: '+method));},20000);
  pending.set(id,{resolve,reject,timer});app.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
});
const wait=async pred=>{
  const end=Date.now()+35000;
  while(Date.now()<end){const e=events.find(pred);if(e)return e;await new Promise(r=>setTimeout(r,50));}
  throw new Error('notification timeout: '+JSON.stringify({requests:received.map(r=>r.label),events:events.filter(e=>['item/completed','turn/completed','error','warning'].includes(e.method))}).slice(-8000));
};
try{
  await rpc('initialize',{clientInfo:{name:'atlas-shared-runtime-fixture',version:'0.1'},capabilities:{experimentalApi:true}});
  app.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'initialized',params:{}})+'\n');
  const threads=await Promise.all(['fixture_a','fixture_b'].map(modelProvider=>rpc('thread/start',{cwd,model:'mock-model',modelProvider,environments:[],ephemeral:false})));
  const ids=threads.map(t=>t.thread.id);
  assert.notEqual(ids[0],ids[1]);
  assert.deepEqual(threads.map(t=>t.modelProvider),['fixture_a','fixture_b']);
  console.log('PASS one native App Server created two provider-scoped threads');
  const binding={leaseId:'fixture-b',assignmentId:'assignment-b',threadId:ids[1],actor:'operator-b',project:'fixture',operation:'fixture.read'};
  let grant={...binding,approvedBy:'owner-a',status:'approved',expiresAt:Date.now()+45000};
  const stop=async child=>{
    if(child.exitCode!==null||child.signalCode!==null)return;
    const done=once(child,'exit');child.kill('SIGTERM');
    const timer=setTimeout(()=>child.kill('SIGKILL'),2000);
    try{await done;}finally{clearTimeout(timer);}
  };
  const adapter=createExecutionDelegation({
    resolveApprovedLease:async id=>id===grant.leaseId?grant:null,
    provision:async({environmentId})=>{
      const socket=createTcpServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');
      const port=socket.address().port;await new Promise(r=>socket.close(r));
      const execHome=join(root,'executor');await mkdir(execHome,{mode:0o700});
      const token=randomBytes(32).toString('hex'), file=join(execHome,'token');
      await writeFile(file,token,{mode:0o600});
      const child=spawn(binary,['exec-server','--listen','ws://127.0.0.1:'+port,'--ws-auth','capability-token','--ws-token-file',file],{cwd,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:execHome,CODEX_HOME:execHome,LANG:'C.UTF-8',CODEX_EXEC_SERVER_URL:'none',CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(execHome,'managed_config.toml'),RUST_LOG:'warn'},stdio:['pipe','ignore','pipe']});
      children.push(child);child.stderr.on('data',c=>process.stderr.write(c));await new Promise(r=>setTimeout(r,350));
      assert.equal(child.exitCode,null);
      return {environmentId,url:'ws://127.0.0.1:'+port,token,cwd,child};
    },
    stop:async e=>stop(e.child),rpc
  });
  await assert.rejects(adapter.acquire({...binding,threadId:ids[0]}));
  selected=await adapter.acquire(binding);
  let status;
  for(let i=0;i<20;i++){
    status=await rpc('environment/status',{environmentId:selected.environmentId});
    if(status.status==='ready')break;
    await new Promise(r=>setTimeout(r,150));
  }
  assert.equal(status.status,'ready');
  const approved=await adapter.select(binding);
  await rpc('thread/settings/update',{threadId:ids[1],environments:[approved]});
  console.log('PASS only approved thread acquired native executor through the lease adapter');
  await Promise.all(ids.map((threadId,i)=>rpc('turn/start',{threadId,input:[{type:'text',text:'fixture-request-'+['a','b'][i]}]})));
  const completed=await Promise.all(ids.map(id=>wait(e=>e.method==='turn/completed'&&e.params.threadId===id)));
  assert.deepEqual(completed.map(e=>e.params.turn.status),['completed','completed'],JSON.stringify({turns:completed.map(e=>({status:e.params.turn.status,error:e.params.turn.error})),requests:received.map(r=>r.label),errors:events.filter(e=>e.method==='error').map(e=>e.params)}));
  for(const [i,label] of ['a','b'].entries()){
    const own=received.filter(r=>r.label===label);
    assert.ok(own.length>0,'no request for '+label);
    assert.ok(own.every(r=>JSON.stringify(r.input).includes('fixture-request-'+label)));
    assert.ok(own.every(r=>!JSON.stringify(r.input).includes('fixture-request-'+['b','a'][i])));
  }
  assert.equal(firstRequests.size,2);
  console.log('PASS overlapping turns completed; each provider saw only its assigned request');
  const read=await Promise.all(ids.map(threadId=>rpc('thread/read',{threadId,includeTurns:true})));
  assert.deepEqual(read.map(t=>t.thread.id),ids);
  console.log('PASS both threads readable from the same native RPC connection');
  assert.ok(received.filter(r=>r.label==='b').some(r=>JSON.stringify(r.input).includes(marker)),'delegated tool result not delivered');
  assert.ok(received.filter(r=>r.label==='a').every(r=>!JSON.stringify(r.input).includes(marker)));
  console.log('PASS actual delegated read returned to provider B, never provider A');
  grant={...grant,status:'revoked'};
  await adapter.sweep();await assert.rejects(adapter.select(binding));
  await rpc('thread/settings/update',{threadId:ids[1],environments:[]});
  assert.ok(children.every(c=>c.exitCode!==null||c.signalCode!==null));
  console.log('PASS synthetic assignment revoked and executor stopped');
}finally{
  clearTimeout(overlapTimer);releaseOverlap(false);
  if(app.exitCode===null&&app.signalCode===null){
    const done=once(app,'exit');app.kill('SIGTERM');const timer=setTimeout(()=>app.kill('SIGKILL'),2000);
    try{await done;}finally{clearTimeout(timer);}
  }
  for(const child of children){if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGKILL');await done;}}
  for(const p of [a,b]){p.server.closeAllConnections();await new Promise(r=>p.server.close(r));}
  await rm(root,{recursive:true,force:true});
}
