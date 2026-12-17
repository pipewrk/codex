// Synthetic, disposable native qualification. Never uses the live daemon or
// real provider credentials. Run under the isolated systemd fixture wrapper.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {createInterface} from 'node:readline';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {readFeatureConfig,applyFeatureConfig} from '../worker-mcp/native-config.mjs';
const binary=resolve(process.argv[2]??'/usr/local/bin/codex');
const root=await mkdtemp(join(tmpdir(),'native-policy-queue-')),home=join(root,'home'),cwd=join(root,'workspace');
await mkdir(home,{mode:0o700});await mkdir(cwd,{mode:0o700});
let requests=0,app;
const provider=createServer(async(req,res)=>{
  for await(const _ of req){}
  if(!req.url.endsWith('/responses')){res.writeHead(404);res.end();return;}
  requests++;
  const id='fixture-'+requests;
  const events=[{type:'response.created',response:{id}},
    {type:'response.output_item.done',item:{type:'message',role:'assistant',id:'msg-'+id,content:[{type:'output_text',text:'synthetic fixture complete'}]}},
    {type:'response.completed',response:{id,usage:{input_tokens:0,output_tokens:0,total_tokens:0,input_tokens_details:null,output_tokens_details:null}}}];
  res.writeHead(200,{'Content-Type':'text/event-stream'});res.end(events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''));
});
provider.listen(0,'127.0.0.1');await once(provider,'listening');
const configFile=join(home,'config.toml');
await writeFile(configFile,['model = "mock-model"','model_provider = "fixture"','approval_policy = "never"','default_permissions = ":read-only"',
  '[features]','goals = true','prevent_idle_sleep = true','unified_exec = true','[model_providers.fixture]','name = "Offline fixture"',
  'base_url = "http://127.0.0.1:'+provider.address().port+'/v1"','wire_api = "responses"','requires_openai_auth = false','request_max_retries = 0','stream_max_retries = 0',''].join('\n'),{mode:0o600});
await writeFile(join(home,'requirements.toml'),'[features]\ndaemon_updates = false\n',{mode:0o600});
let events=[],pending=new Map(),sequence=0;
async function stop(){
  if(!app||app.exitCode!==null||app.signalCode!==null)return;
  const done=once(app,'exit');app.stdin.end();
  const t=setTimeout(()=>app.kill('SIGTERM'),2000),k=setTimeout(()=>app.kill('SIGKILL'),4000);
  try{await done}finally{clearTimeout(t);clearTimeout(k)}
}
async function start(){
  events=[];pending=new Map();sequence=0;
  app=spawn(binary,['app-server','--listen','stdio://'],{cwd,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:home,CODEX_HOME:home,LANG:'C.UTF-8',CODEX_EXEC_SERVER_URL:'none',CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(home,'managed_config.toml'),RUST_LOG:'warn'},stdio:['pipe','pipe','pipe']});
  app.stderr.on('data',c=>process.stderr.write(c));
  createInterface({input:app.stdout}).on('line',line=>{
    const m=JSON.parse(line),p=pending.get(m.id);
    if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Object.assign(Error(m.error.message),{native:m.error})):p.resolve(m.result)}
    else if(m.method)events.push(m);
  });
  app.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Native server exited'))}pending.clear()});
  await rpc('initialize',{clientInfo:{name:'native-policy-queue-fixture',version:'1.0.0'},capabilities:{experimentalApi:true}});
  app.stdin.write(JSON.stringify({method:'initialized'})+'\n');
}
function rpc(method,params={}){
  return new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('RPC timeout '+method))},12000);pending.set(id,{resolve,reject,timer});app.stdin.write(JSON.stringify({id,method,params})+'\n')});
}
async function wait(pred){
  const deadline=Date.now()+12000;
  while(Date.now()<deadline){const e=events.find(pred);if(e)return e;await new Promise(r=>setTimeout(r,50))}
  throw Error('Missing native event');
}
const input=text=>[{type:'text',text,text_elements:[]}];
try{
  await start();
  const before=await readFeatureConfig(rpc,configFile);
  const thread=(await rpc('thread/start',{cwd,environments:[],ephemeral:false})).thread;
  const changed=await applyFeatureConfig(rpc,{configFile,features:{prevent_idle_sleep:false,unified_exec:false},expectedVersion:before.version,reloadUserConfig:true});
  assert.equal(changed.changed,2);assert.notEqual(changed.version,before.version);
  assert.equal((await rpc('config/read',{})).config.model,'mock-model');
  const persisted=await readFile(configFile,'utf8');
  await assert.rejects(rpc('config/batchWrite',{edits:[{keyPath:'features.prevent_idle_sleep',value:true,mergeStrategy:'replace'}],expectedVersion:before.version,filePath:configFile,reloadUserConfig:true}));
  assert.equal(await readFile(configFile,'utf8'),persisted);
  console.log('PASS native batched configuration, version conflict rejection and effective readback');
  const requirements=await rpc('configRequirements/read',{});
  assert.equal(requirements.requirements?.featureRequirements?.daemon_updates,false);
  await assert.rejects(applyFeatureConfig(rpc,{configFile,features:{daemon_updates:true},expectedVersion:changed.version,reloadUserConfig:true}),/managed requirements/);
  assert.equal(await readFile(configFile,'utf8'),persisted);
  console.log('PASS adapter rejects conflict with native managed requirements before writing');
  const rolled=await applyFeatureConfig(rpc,{configFile,features:{prevent_idle_sleep:true,unified_exec:true},expectedVersion:changed.version,reloadUserConfig:true});
  assert.equal(rolled.changed,2);
  console.log('PASS native config rollback through versioned batch, no runtime restart');
  const turn=await rpc('turn/start',{threadId:thread.id,input:input('materialize disposable thread')});
  await wait(e=>e.method==='turn/completed'&&e.params.turn.id===turn.turn.id);
  const objective='Synthetic paused objective';
  const goal=(await rpc('thread/goal/set',{threadId:thread.id,origin:'user',objective,status:'paused'})).goal;
  assert.equal(goal.objective,objective);assert.equal(goal.status,'paused');
  assert.equal(requests,1);
  await stop();await start();
  assert.equal((await rpc('thread/read',{threadId:thread.id,includeTurns:false})).thread.status.type,'notLoaded');
  assert.equal((await rpc('thread/goal/get',{threadId:thread.id})).goal.objective,objective);
  assert.equal((await rpc('thread/goal/get',{threadId:thread.id})).goal.status,'paused');
  console.log('PASS native paused goal survives cold server restart');
  const clientUserMessageId=randomUUID(),params={threadId:thread.id,input:input('disposable queued work'),clientUserMessageId};
  const first=(await rpc('thread/queue/add',params)).queuedSubmission;
  assert.equal(first.clientUserMessageId,clientUserMessageId);
  assert.equal(requests,1);
  await stop();await start();
  const list=await rpc('thread/queue/list',{threadId:thread.id});
  assert.equal(list.data.length,1);assert.equal(list.data[0].id,first.id);
  assert.equal(list.data[0].clientUserMessageId,clientUserMessageId);assert.equal(requests,1);
  console.log('PASS native queued submission and correlation ID survive restart without dispatch');
  // Test correlation vs idempotency only on unloaded, entirely synthetic work.
  try{
    const duplicate=(await rpc('thread/queue/add',params)).queuedSubmission;
    console.log('OBSERVED native duplicate submission:',duplicate.id===first.id?'same queue ID':'distinct queue ID');
  }catch{console.log('OBSERVED native duplicate submission rejected')}
  const queued=(await rpc('thread/queue/list',{threadId:thread.id})).data;
  console.log('OBSERVED queue entries with same client ID:',queued.filter(x=>x.clientUserMessageId===clientUserMessageId).length);
  for(const q of queued)assert.equal((await rpc('thread/queue/delete',{threadId:thread.id,queuedSubmissionId:q.id})).deleted,true);
  assert.equal((await rpc('thread/queue/list',{threadId:thread.id})).data.length,0);assert.equal(requests,1);
  console.log('PASS native queue deletion prevents dispatch of withdrawn fixture work');
}finally{
  await stop();provider.closeAllConnections();await new Promise(r=>provider.close(r));await rm(root,{recursive:true,force:true});
}
