// Exercise the upstream Rust client's typed reads against a real isolated
// native App Server. JS is only the fixture's project-creation driver.
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createConnection} from 'node:net';
import {mkdtemp,mkdir,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import WS from 'ws';

const [binary,reader]=process.argv.slice(2);
assert.ok(binary&&reader);
const run=promisify(execFile);
const root=await mkdtemp(join(tmpdir(),'native-remote-fixture-'));
const home=join(root,'home'),cwd=join(root,'workspace'),second=join(root,'dependency');
for(const p of [home,cwd,second,join(home,'app-server-control')])await mkdir(p,{mode:0o700});
const socket=join(home,'app-server-control/app-server-control.sock');
await writeFile(join(home,'config.toml'),'default_permissions = ":read-only"\napproval_policy = "never"\n',{mode:0o600});
const app=spawn(binary,['app-server','--listen','unix://'+socket],{
  cwd,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:home,CODEX_HOME:home,LANG:'C.UTF-8',CODEX_EXEC_SERVER_URL:'none',CODEX_APP_SERVER_MANAGED_CONFIG_PATH:join(home,'managed_config.toml'),RUST_LOG:'warn'},
  stdio:['ignore','ignore','pipe']
});
app.stderr.on('data',c=>process.stderr.write(c));
let ws;
try{
  for(let i=0;i<120;i++){
    if(app.exitCode!==null)throw Error('native server exited');
    if(await stat(socket).then(s=>s.isSocket(),()=>false))break;
    await new Promise(r=>setTimeout(r,100));
  }
  assert.ok((await stat(socket)).isSocket());
  ws=new WS('ws://localhost/rpc',{createConnection:()=>createConnection(socket),handshakeTimeout:10000});
  await once(ws,'open');
  let sequence=0;
  function rpc(method,params){
    return new Promise((resolve,reject)=>{
      const id=++sequence;
      const handler=raw=>{const m=JSON.parse(raw);if(m.id!==id)return;cleanup();m.error?reject(Error('fixture RPC rejected')):resolve(m.result)};
      const cleanup=()=>{clearTimeout(t);ws.off('message',handler)};
      const t=setTimeout(()=>{cleanup();reject(Error('fixture RPC timeout'))},10000);
      ws.on('message',handler);ws.send(JSON.stringify({id,method,params}));
    });
  }
  await rpc('initialize',{clientInfo:{name:'estate-native-client-fixture',version:'1.0.0'},capabilities:{experimentalApi:true}});
  ws.send(JSON.stringify({method:'initialized'}));
  const {project}=await rpc('project/create',{name:'Synthetic native project',roots:[{path:cwd},{path:second}],idempotencyKey:randomUUID()});
  const inspect=async(...args)=>JSON.parse((await run(reader,[home,...args],{timeout:28000,maxBuffer:65536})).stdout);
  const health=await inspect('health');
  assert.equal(health.online,true);assert.equal(health.platform,'linux');assert.match(health.version,/^\d+\.\d+\.\d+/);
  assert.deepEqual(Object.keys(health).sort(),['online','platform','version']);
  console.log('PASS upstream client native Unix handshake and bounded health projection');
  const read=await inspect('project-read',project.id);
  assert.deepEqual(read,{project:{id:project.id,roots:[{path:cwd},{path:second}]}});
  console.log('PASS upstream typed project/read preserves native multi-root contract');
  await assert.rejects(run(reader,[home,'project-read',randomUUID()],{timeout:28000}),e=>e.code===1&&e.stderr.trim()==='native read unavailable'&&!e.stdout);
  console.log('PASS native project failure is sanitised; no generic RPC exposed');
  await assert.rejects(run(reader,[home,'thread/start'],{timeout:3000}),e=>e.code===2&&!e.stdout);
  console.log('PASS mutating operation rejected at adapter boundary');
}finally{
  ws?.terminate();
  if(app.exitCode===null&&app.signalCode===null){
    const done=once(app,'exit');app.kill('SIGTERM');
    const timer=setTimeout(()=>app.kill('SIGKILL'),3000);
    try{await done}finally{clearTimeout(timer)}
  }
  await rm(root,{recursive:true,force:true});
}
