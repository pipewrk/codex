import {operations} from './operations.mjs';
import {createConnection} from 'node:net';
import {homedir,userInfo} from 'node:os';
import {join} from 'node:path';
import WS from 'ws';
const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const window=v=>v&&typeof v==='object'?{usedPercent:finite(v.usedPercent),windowDurationMins:finite(v.windowDurationMins),resetsAt:finite(v.resetsAt)}:null;
export function summariseUsage(r) {
  const verified=typeof r?.accountId==='string'&&!!r.accountId&&typeof r.ordinaryUsageAllowed==='boolean';
  return {online:true,identityVerified:verified,ordinaryUsageAllowed:verified?r.ordinaryUsageAllowed:null,
    primary:window(r?.rateLimits?.primary),secondary:window(r?.rateLimits?.secondary),
    spendControlReached:typeof r?.rateLimits?.spendControlReached==='boolean'?r.rateLimits.spendControlReached:null,
    observedAt:new Date().toISOString()};
}
export async function readOwnRuntime({timeoutMs=operations.runtimeStatusTimeoutMs}={}) {
  // OS process identity is the binding. Never accept a socket, UID, account or
  // method from a client; no generic RPC and no mutation.
  const user=userInfo();
  if(user.uid===0||homedir()!==user.homedir)throw Error('runtime identity unavailable');
  const socket=join(user.homedir,'.codex/app-server-control/app-server-control.sock');
  return new Promise(resolve=>{
    let settled=false,phase=0,online=false;
    const finish=(result)=>{if(settled)return;settled=true;clearTimeout(timer);ws.terminate();resolve(result)};
    const unavailable=()=>finish({online,identityVerified:false,ordinaryUsageAllowed:null,observedAt:new Date().toISOString()});
    const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket),maxPayload:1024*1024,handshakeTimeout:timeoutMs});
    const timer=setTimeout(unavailable,timeoutMs);
    ws.on('error',unavailable);ws.on('close',unavailable);
    ws.on('open',()=>{online=true;ws.send(JSON.stringify({id:1,method:'initialize',params:{clientInfo:{name:'estate-codex-runtime-status',version:'1.0.0'},capabilities:{experimentalApi:true}}}))});
    ws.on('message',raw=>{
      let m;try{m=JSON.parse(raw)}catch{return unavailable()}
      if(m.method){if(m.id!==undefined)return unavailable();return}
      if(phase===0&&m.id===1&&!m.error){phase=1;ws.send(JSON.stringify({method:'initialized'}));ws.send(JSON.stringify({id:2,method:'account/rateLimits/read',params:{excludeResetCreditDetails:true}}))}
      else if(phase===1&&m.id===2&&!m.error)finish(summariseUsage(m.result));
      else if(m.id===1||m.id===2)unavailable();
    });
  });
}
export function createRuntimeTools({subject,read=readOwnRuntime}) {
  const allowed=caller=>caller?.subject===subject;
  const tool={name:'runtime_status',description:'Read the signed-in member’s own native Codex runtime and ordinary usage status. No shared account, credit balance, private threads or inference.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}};
  const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
  return {
    async listTools(caller){return {tools:allowed(caller)?[tool]:[]}},
    async callTool(caller,{name,arguments:args={}}={}) {
      if(!allowed(caller)||name!==tool.name||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)return result({error:'not_authorised'},true);
      try{return result(await read())}catch{return result({error:'runtime_unavailable'},true)}
    }
  };
}
