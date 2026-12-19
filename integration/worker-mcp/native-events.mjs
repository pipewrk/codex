// A bounded native notification window, not a replacement transcript ledger.
// Scope every notification before projection; never retain raw notifications.
import {setTimeout as sleep} from 'node:timers/promises';
const cut=(s,n)=>typeof s==='string'?s.slice(0,n):undefined;
export function eventProjection(m,{threadId,turnId,includeOutput=false,delegated=false,visible}){
 const p=m?.params;
 if(!p||p.threadId!==threadId)return null;
 if(m.method==='turn/completed'){
  if(p.turn?.id!==turnId)return null;
  return {type:'turn_completed',turnId,status:cut(p.turn.status,64)};
 }
 if(p.turnId!==turnId)return null;
 if(['item/started','item/completed'].includes(m.method)){
  if(!['agentMessage','commandExecution','fileChange','plan'].includes(p.item?.type)||typeof p.item?.id!=='string')return null;
  const item=visible({turnId,item:p.item,startedAtMs:p.startedAtMs,completedAtMs:p.completedAtMs},includeOutput,delegated);
  return item?{type:m.method==='item/started'?'item_started':'item_completed',turnId,item}:null;
 }
 if(typeof p.itemId!=='string')return null;
 if(m.method==='item/agentMessage/delta')return {type:'message_delta',turnId,itemId:cut(p.itemId,160),delta:cut(p.delta,delegated?1000:3000)};
 if(m.method==='item/commandExecution/outputDelta'&&!delegated&&includeOutput)return {type:'command_output_delta',turnId,itemId:cut(p.itemId,160),delta:cut(p.delta,3000)};
 return null;
}
export async function captureNativeWindow({rpc,notifications,threadId,turnId,projectId,waitMs,includeOutput,delegated,visible,checkAuthority}){
 if(!notifications?.listen||!notifications?.closed)return {status:'transport_unavailable',events:[],truncated:false};
 const events=[];
 let bytes=0,truncated=false,complete=false,joined=false;
 const remove=notifications.listen(m=>{
  const event=eventProjection(m,{threadId,turnId,includeOutput,delegated,visible});
  if(!event)return;
  if(event.type==='turn_completed')complete=true;
  const size=Buffer.byteLength(JSON.stringify(event));
  if(events.length>=80||bytes+size>96000){truncated=true;return}
  bytes+=size;events.push(event);
 });
 try{
  await checkAuthority();
  const live=(await rpc('thread/read',{threadId,includeTurns:false})).thread;
  if(live?.id!==threadId||live.projectId!==projectId||live.status?.type!=='active')return {status:'not_active',events:[],truncated:false};
  if(live.status.activeFlags?.includes('waitingOnApproval'))return {status:'approval_waiting',events:[],truncated:false};
  const current=(await rpc('thread/turns/list',{threadId,limit:1,sortDirection:'desc',itemsView:'summary'})).data?.[0];
  if(current?.id!==turnId||current.status!=='inProgress')return {status:'not_active',events:[],truncated:false};
  // Rejoin the existing active thread, with NO execution/config overrides.
  // This is the native client's supported replay/subscription mechanism.
  const r=await rpc('thread/resume',{threadId,excludeTurns:true});
  if(r?.thread?.id!==threadId||r.thread.projectId!==projectId)throw Error('native subscription binding mismatch');
  joined=true;
  const deadline=Date.now()+waitMs;
  while(!complete&&!truncated&&!notifications.closed()&&Date.now()<deadline)await sleep(Math.min(100,Math.max(1,deadline-Date.now())));
  await checkAuthority();
  return {status:notifications.closed()?'connection_closed':complete?'turn_completed':'window_elapsed',events,truncated};
 }catch{return {status:'native_events_unavailable',events:[],truncated:false}}
 finally{remove();if(joined&&!notifications.closed())try{await rpc('thread/unsubscribe',{threadId})}catch{}}
}
