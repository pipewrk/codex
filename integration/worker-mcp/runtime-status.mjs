import {operations} from './operations.mjs';
import {createConnection} from 'node:net';
import {homedir,userInfo} from 'node:os';
import {join} from 'node:path';
import {readFileSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import WS from 'ws';
import {usageState} from './usage-state.mjs';
const observedAt=()=>new Date().toISOString();
const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const window=v=>v&&typeof v==='object'?{usedPercent:finite(v.usedPercent),windowDurationMins:finite(v.windowDurationMins),resetsAt:finite(v.resetsAt)}:null;
const versionPattern=/^[^/\s]+\/(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?)(?:\s|$)/;
const unavailableUsage=()=>({available:false,accountIdentified:false,ordinaryUsageAllowed:null,spendControlReached:null,status:'unknown',primary:null,secondary:null,observedAt:observedAt()});
export function summariseUsage(r) {
  if(typeof r?.accountId!=='string'||!r.accountId)return unavailableUsage();
  return {available:true,accountIdentified:true,...usageState(r),
    primary:window(r?.rateLimits?.primary),secondary:window(r?.rateLimits?.secondary),observedAt:observedAt()};
}
export function summariseRuntime(r,uptimeSeconds=null) {
  return {online:true,version:typeof r?.userAgent==='string'?r.userAgent.match(versionPattern)?.[1]??null:null,
    platform:typeof r?.platformOs==='string'&&['linux','macos','windows'].includes(r.platformOs)?r.platformOs:null,
    uptimeSeconds:Number.isSafeInteger(uptimeSeconds)&&uptimeSeconds>=0?uptimeSeconds:null,observedAt:observedAt()};
}
function ownUptime(home,uid) {
  // The native PID receipt must identify our own selected App Server process.
  // Never expose process IDs, paths, environment or command line.
  try {
    const pid=JSON.parse(readFileSync(join(home,'app-server-daemon/daemon.pid'),'utf8')).pid;
    if(!Number.isSafeInteger(pid)||pid<=1||statSync('/proc/'+pid).uid!==uid)return null;
    const actual=statSync('/proc/'+pid+'/exe'),expected=statSync(join(home,'packages/app-server-daemon/current/bin/codex'));
    if(actual.dev!==expected.dev||actual.ino!==expected.ino)return null;
    const args=readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');
    if(!args.includes('app-server')||args.includes('daemon'))return null;
    const seconds=Number(execFileSync('/usr/bin/ps',['-p',String(pid),'-o','etimes='],{encoding:'utf8',timeout:1000}).trim());
    const after=statSync('/proc/'+pid+'/exe');
    return actual.dev===after.dev&&actual.ino===after.ino&&Number.isSafeInteger(seconds)&&seconds>=0?seconds:null;
  }catch{return null}
}
function observeOwn(kind,timeoutMs=operations.runtimeStatusTimeoutMs) {
  const user=userInfo();
  if(user.uid===0||homedir()!==user.homedir)throw Error('runtime identity unavailable');
  const home=join(user.homedir,'.codex'),socket=join(home,'app-server-control/app-server-control.sock');
  return new Promise(resolve=>{
    let settled=false,phase=0;
    const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);ws.terminate();resolve(result)};
    const unavailable=()=>finish(kind==='usage'?unavailableUsage():{online:false,version:null,platform:null,uptimeSeconds:null,observedAt:observedAt()});
    const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket),maxPayload:1024*1024,handshakeTimeout:timeoutMs});
    const timer=setTimeout(unavailable,timeoutMs);
    ws.on('error',unavailable);ws.on('close',unavailable);
    ws.on('open',()=>ws.send(JSON.stringify({id:1,method:'initialize',params:{clientInfo:{name:'estate-codex-'+kind,version:'1.0.0'},capabilities:{experimentalApi:kind==='usage'}}})));
    ws.on('message',raw=>{
      let m;try{m=JSON.parse(raw)}catch{return unavailable()}
      if(!m||typeof m!=='object'||Array.isArray(m))return unavailable();
      if(m.method){if(m.id!==undefined)return unavailable();return}
      if(phase===0&&m.id===1&&!m.error&&m.result?.codexHome===home&&typeof m.result.userAgent==='string'){
        ws.send(JSON.stringify({method:'initialized'}));
        if(kind==='health')return finish(summariseRuntime(m.result,ownUptime(home,user.uid)));
        phase=1;ws.send(JSON.stringify({id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:true}}));
      }else if(kind==='usage'&&phase===1&&m.id===2&&!m.error)finish(summariseUsage(m.result));
      else if(m.id===1||m.id===2)unavailable();
    });
  });
}
export const readOwnRuntime=()=>observeOwn('health');
export const readOwnUsage=()=>observeOwn('usage');
const tool=(name,description)=>({name,description,inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}});
export function createRuntimeTools({subject,read=readOwnRuntime,readUsage=readOwnUsage,readInventory,mayReadInventory=()=>false}) {
  const allowed=caller=>caller?.subject===subject;
  const health=tool('runtime_status','Read the authenticated member’s own native Codex runtime connectivity, version, platform and process uptime. No account usage or inference.');
  const usage=tool('account_usage','Read the authenticated member’s own current native account usage windows, reset timestamps and ordinary usage status. No other accounts, raw account IDs, credit balance or inference.');
  const inventory=tool('estate_runtimes','Read authorised estate-wide deployment inventory and last verified runtime release health from the rolling release controller. Timestamped observations, not live account usage.');
  const permitted=(caller,name)=>allowed(caller)&&(name==='runtime_status'||name==='account_usage'||(name==='estate_runtimes'&&typeof readInventory==='function'&&mayReadInventory(caller)));
  const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
  return {
    async listTools(caller){return {tools:[health,usage,inventory].filter(t=>permitted(caller,t.name))}},
    async callTool(caller,{name,arguments:args={}}={}) {
      if(!permitted(caller,name)||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)return result({error:'not_authorised'},true);
      try{return result(await (name==='runtime_status'?read():name==='account_usage'?readUsage():readInventory()))}
      catch{return result({error:'observation_unavailable'},true)}
    }
  };
}
