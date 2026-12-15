#!/usr/bin/env node
// Native App Server RPC over a private Unix socket, including SSH forwarded sockets.
import {createRequire} from 'node:module';
import {createConnection} from 'node:net';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
const require=createRequire(import.meta.url);
const WS=require('ws');
const [mode,socket,journal,release]=process.argv.slice(2);
if (!['drain','resume','status'].includes(mode)||!socket||!journal||!release) throw Error('Usage: worker-drain.mjs drain|resume|status socket journal release');
const state=existsSync(journal)?JSON.parse(readFileSync(journal,'utf8')):{release,workers:{}};
if(state.release!==release)throw Error('Unfinished release checkpoint journal');
function save(){writeFileSync(journal+'.new',JSON.stringify(state,null,2)+'\n',{mode:0o600});renameSync(journal+'.new',journal);}
function uuid(value){const h=createHash('sha256').update(value).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)}
const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket)});
let sequence=0;const requests=new Map();
ws.on('message',raw=>{const m=JSON.parse(raw);if(!requests.has(m.id))return;const {resolve,reject,timer}=requests.get(m.id);requests.delete(m.id);clearTimeout(timer);m.error?reject(Error(m.error.message)):resolve(m.result)});
function rpc(method,params){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{requests.delete(id);reject(Error('RPC timeout: '+method))},15000);requests.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})}
const input=text=>[{type:'text',text,text_elements:[]}];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function threads(){let cursor=null;const all=[];do{const page=await rpc('thread/loaded/list',{cursor});for(const id of page.data){const {thread}=await rpc('thread/read',{threadId:id,includeTurns:false});all.push(thread)}cursor=page.nextCursor}while(cursor);return all}
async function latest(id,full=false){return (await rpc('thread/turns/list',{threadId:id,limit:1,sortDirection:'desc',itemsView:full?'full':'summary'})).data[0]}
await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('socket open timeout')),10000);ws.once('open',()=>{clearTimeout(t);resolve()});ws.once('error',e=>{clearTimeout(t);reject(e)})});
try{
 await rpc('initialize',{clientInfo:{name:'codex-release-coordinator',version:'1.0.0'},capabilities:{experimentalApi:true}});
 ws.send(JSON.stringify({method:'initialized'}));
 if(mode==='status'){const all=await threads();console.log(JSON.stringify({loaded:all.length,statuses:all.reduce((a,t)=>(a[t.status.type]=(a[t.status.type]||0)+1,a),{})}));}
 if(mode==='drain'){
   const deadline=Date.now()+12*60*1000;
   let idleSince=0,drained=false;
   while(Date.now()<deadline){
     const all=await threads(),active=all.filter(t=>t.status.type==='active');
     for(const t of active){
       const turn=await latest(t.id);
       if(!turn||turn.status!=='inProgress')continue;
       const key=t.id+':'+turn.id;
       if(state.workers[key])continue;
       const marker='CODEX_RELEASE_PAUSED:'+uuid(release+key);
       const receipt={thread:t.id,turn:turn.id,root:!t.parentThreadId&&!t.ephemeral,marker,phase:'sending'};
       state.workers[key]=receipt;save();
       try{
         await rpc('turn/steer',{threadId:t.id,expectedTurnId:turn.id,clientUserMessageId:uuid('pause:'+release+key),input:input('Owner-authorised Codex maintenance checkpoint for release '+release+'. Finish the current atomic operation safely, record progress and remaining work in your normal project/thread handover, and avoid starting further work. If unfinished work remains, end this turn with the exact standalone marker '+marker+'. If the assignment is already complete, end normally without that marker. Do not restart or update Codex yourself. The release coordinator will resume acknowledged paused work after the update.')});
         receipt.phase='steered';save();console.log('Steered active turn',t.id,turn.id);
       }catch(e){receipt.phase='uncertain';save();console.error('Steer outcome uncertain',t.id,e.message);}
     }
     for(const r of Object.values(state.workers)){
       if(!['steered','sending','uncertain'].includes(r.phase))continue;
       const t=all.find(t=>t.id===r.thread);
       if(t?.status.type==='active')continue;
       let turn;try{turn=await latest(r.thread,true)}catch(e){if(!t&&!r.root){r.phase='review';save();continue}throw e}
       if(turn?.id===r.turn&&turn.status==='completed'){
         const ack=turn.items?.some(i=>i.type==='agentMessage'&&i.text?.split('\n').some(line=>line.trim()===r.marker));
         r.phase=ack?'paused':'finished';save();
       }else if(turn?.id!==r.turn||turn?.status==='interrupted'||turn?.status==='failed'){r.phase='review';save();}
     }
     if(active.length===0&&all.every(t=>['idle','notLoaded'].includes(t.status.type))){
       if(!idleSince)idleSince=Date.now();
       if(Date.now()-idleSince>=3000){drained=true;save();console.log('Native idle confirmed',all.length);break;}
     }else idleSince=0;
     await sleep(3000);
   }
   if(!drained)throw Error('Workers still active: defer promotion, retry next release cycle');
 }
 if(mode==='resume'){
   for(const r of Object.values(state.workers)){
     if(!r.root||r.phase!=='paused')continue;
     const {thread}=await rpc('thread/read',{threadId:r.thread,includeTurns:false});
     if(thread.status.type==='active'){r.phase='already-active';save();continue;}
     const turn=await latest(r.thread,true);
     if(turn?.id!==r.turn){r.phase='superseded';save();continue;}
     if(thread.status.type==='notLoaded')await rpc('thread/resume',{threadId:r.thread,excludeTurns:true});
     // Persist before submitting; never automatically replay an ambiguous submission.
     r.phase='resume-submitting';save();
     try{
       await rpc('turn/start',{threadId:r.thread,clientUserMessageId:uuid('resume:'+release+r.thread+r.turn),input:input('Codex maintenance release '+release+' is now live. Resume your previously checkpointed unfinished assignment from the saved thread/project state. Reconcile any side effects before retrying. Continue within the original scope.')});
       r.phase='resumed';save();console.log('Resumed checkpointed root',r.thread);
     }catch(e){r.phase='resume-uncertain';save();throw e;}
   }
   console.log('Checkpoint recovery pass complete');
 }
}finally{ws.close();}
