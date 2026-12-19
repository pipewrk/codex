// Run only inside the documented isolated, no-egress systemd test unit.
// Does not authenticate a model account or send a model request.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {createExecutionDelegation} from './lease.mjs';

const home=await mkdtemp(join(tmpdir(),'atlas-delegation-'));
const children=new Set();
const codex='/usr/local/bin/codex';
const appHome=join(home,'app'), execHome=join(home,'exec'), cwd=join(home,'fixture');
const envFor=dir=>({PATH:'/usr/local/bin:/usr/bin:/bin',HOME:dir,CODEX_HOME:dir,
  XDG_CONFIG_HOME:join(dir,'config'),XDG_DATA_HOME:join(dir,'data'),LANG:'C.UTF-8',
  CODEX_EXEC_SERVER_URL:'none',CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(dir,'managed_config.toml'),RUST_LOG:'warn'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function run(args,env,cwd=home){
  const child=spawn(codex,args,{env,cwd,stdio:['pipe','pipe','pipe']});children.add(child);
  child.stderr.on('data',chunk=>process.stderr.write(chunk));child.once('exit',()=>children.delete(child));return child;
}
async function stop(child){
  if(!child || child.exitCode!==null || child.signalCode!==null)return;
  const done=once(child,'exit');child.kill('SIGTERM');
  const timer=setTimeout(()=>child.kill('SIGKILL'),2000);
  try{await done;}finally{clearTimeout(timer);}
}
async function freePort(){
  const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');
  const port=s.address().port;await new Promise(r=>s.close(r));return port;
}
let app;
try{
  for(const dir of [appHome,execHome,cwd])await mkdir(dir,{mode:0o700});
  await writeFile(join(cwd,'marker.txt'),'synthetic estate fixture\n',{mode:0o600});
  await writeFile(join(appHome,'config.toml'),[
    'model = "mock-model"','model_provider = "fixture"','approval_policy = "never"','sandbox_mode = "read-only"',
    '[model_providers.fixture]','name = "Offline fixture"','base_url = "http://127.0.0.1:1/v1"',
    'wire_api = "responses"','request_max_retries = 0','stream_max_retries = 0','requires_openai_auth = false',''
  ].join('\n'),{mode:0o600});
  app=run(['app-server','--listen','stdio://'],envFor(appHome),cwd);
  let seq=0;const pending=new Map();
  const lines=createInterface({input:app.stdout});
  lines.on('line',line=>{
    let msg;try{msg=JSON.parse(line);}catch{return;}
    const p=pending.get(msg.id);if(!p)return;pending.delete(msg.id);clearTimeout(p.timer);
    msg.error?p.reject(new Error(msg.error.message)):p.resolve(msg.result);
  });
  app.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('app-server exited'));}pending.clear();});
  const rpc=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('RPC timeout: '+method));},18000);
    pending.set(id,{resolve,reject,timer});app.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  });
  await rpc('initialize',{clientInfo:{name:'atlas-delegation-fixture',version:'0.1'},capabilities:{experimentalApi:true}});
  app.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'initialized',params:{}})+'\n');
  console.log('PASS isolated App Server initialized');
  const started=await rpc('thread/start',{cwd,model:'mock-model',modelProvider:'fixture',environments:[],ephemeral:true});
  assert.ok(started.thread?.id);
  console.log('PASS native synthetic thread created without inference');
  const binding={leaseId:'fixture-lease',assignmentId:'fixture-task',threadId:started.thread.id,actor:'operator-b',project:'fixture',operation:'fixture.read'};
  let grant={...binding,approvedBy:'owner-a',status:'approved',expiresAt:Date.now()+60000};
  const adapter=createExecutionDelegation({
    resolveApprovedLease:async id=>id===grant.leaseId?grant:null,
    provision:async({environmentId})=>{
      const port=await freePort(), token=randomBytes(32).toString('hex'), file=join(execHome,'token');
      await writeFile(file,token,{mode:0o600});
      const child=run(['exec-server','--listen','ws://127.0.0.1:'+port,'--ws-auth','capability-token','--ws-token-file',file],envFor(execHome),cwd);
      child.stdout.resume();await pause(300);
      if(child.exitCode!==null)throw new Error('executor exited during startup');
      return {environmentId,url:'ws://127.0.0.1:'+port,token,cwd,child,port};
    },
    stop:async executor=>{await stop(executor.child);},
    rpc,
  });
  await assert.rejects(adapter.acquire({...binding,actor:'unapproved'}));
  console.log('PASS mismatched actor denied before provisioning');
  const selected=await adapter.acquire(binding);
  assert.equal(Object.hasOwn(selected,'token'),false);
  console.log('PASS approved fixture executor registered through native environment/add');
  let status;
  for(let i=0;i<10;i++){
    status=await rpc('environment/status',{environmentId:selected.environmentId});
    if(status.status==='ready')break;
    await pause(250);
  }
  assert.equal(status.status,'ready');
  const info=await rpc('environment/info',{environmentId:selected.environmentId});
  assert.ok(info.shell?.name);
  console.log('PASS native executor ready; environment info returned');
  const selection=await adapter.select(binding);
  await rpc('thread/settings/update',{threadId:binding.threadId,environments:[selection]});
  console.log('PASS approved environment selected on actual thread for subsequent turns');
  grant={...grant,status:'revoked'};
  await adapter.sweep();
  await assert.rejects(adapter.select(binding));
  await rpc('thread/settings/update',{threadId:binding.threadId,environments:[]});
  let after;
  for(let i=0;i<10;i++){
    after=await rpc('environment/status',{environmentId:selected.environmentId});
    if(after.status!=='ready')break;
    await pause(250);
  }
  assert.notEqual(after.status,'ready');
  console.log('PASS revoked grant stopped native executor; subsequent selection denied; native status '+after.status);
  console.log('PASS no real account, model request, RTA checkout or production daemon used');
}finally{
  await Promise.allSettled([...children].map(stop));await rm(home,{recursive:true,force:true});
}
