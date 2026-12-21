// Accepted-session collaboration journal. The private native member broker
// handles exact assignment observation and intervention.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const terminal=new Set(['completed','failed','interrupted','cancelled']);
export const legacyCollaborationNotice='\n\nWorker collaboration: the participants may see bounded native worker messages, command status and changed-file paths for jobs in this session. The sponsor may send context to the exact active turn through your existing authorised runner. Raw command text/output, private reasoning and other threads are excluded. Keep secrets and credentials out of shared messages. No additional execution authority is granted. Revoking the session stops new activity and intervention.';
export const collaborationNotice=legacyCollaborationNotice.replace('through your existing authorised runner','through the assignment-bound native member broker');
const clip=(v,n)=>typeof v==='string'?v.slice(0,n):undefined;
export function createWorkforceCollaboration({db,now=Date.now}){
 db.exec(`CREATE TABLE IF NOT EXISTS work_session_collaboration(session_id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS work_job_activity(request_id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, observed_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS work_job_steers(message_id TEXT PRIMARY KEY,request_id TEXT NOT NULL,turn_id TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('queued','dispatching','accepted','unconfirmed','not_delivered')),created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS work_job_steers_request ON work_job_steers(request_id,created_at);`);
 const shared=id=>Boolean(db.prepare('SELECT 1 FROM work_session_collaboration WHERE session_id=?').get(id));
 const lastAttempt=new Map();
 const snapshot=id=>db.prepare('SELECT * FROM work_job_activity WHERE request_id=?').get(id);
 const viewMessage=r=>({messageId:r.message_id,requestId:r.request_id,expectedTurnId:r.turn_id,status:r.status==='dispatching'?'dispatching_or_unconfirmed':r.status,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()});
 const prior=id=>db.prepare('SELECT * FROM work_job_steers WHERE message_id=?').get(id);
 const update=db.prepare("UPDATE work_job_steers SET status=?,updated_at=? WHERE message_id=? AND status=?");
 const validReceipt=(r,n)=>n&&n.threadId===r.threadId&&(n.turnId===r.turnId||r.nativeGoal&&n.anchorTurnId===r.turnId&&uuid.test(n.turnId??''))&&n.executor?.member===r.executor?.member&&typeof r.executor?.accountRef==='string'&&n.executor?.accountRef===r.executor.accountRef;
 const filterItem=(i,turnId)=>{
  if(i?.turnId!==turnId||typeof i.id!=='string')return null;
  const base={id:clip(i.id,160),type:i.type,turnId,startedAtMs:Number.isSafeInteger(i.startedAtMs)?i.startedAtMs:null,completedAtMs:Number.isSafeInteger(i.completedAtMs)?i.completedAtMs:null};
  if(i.type==='agentMessage')return {...base,text:clip(i.text,3000)};
  if(i.type==='commandExecution')return {...base,status:clip(i.status,64),exitCode:Number.isSafeInteger(i.exitCode)?i.exitCode:null};
  if(i.type==='fileChange')return {...base,status:clip(i.status,64),changes:Array.isArray(i.changes)?i.changes.slice(0,10).map(c=>({path:clip(c?.path,500),kind:clip(c?.kind,64)})):[]};
  return null;
 };
 return {
  shared,enable:id=>db.prepare('INSERT INTO work_session_collaboration VALUES(?)').run(id),
  view(id){
   const s=snapshot(id);
   return {activity:s?JSON.parse(s.snapshot):null,observedAt:s?new Date(s.observed_at).toISOString():null,interventions:db.prepare('SELECT * FROM work_job_steers WHERE request_id=? ORDER BY created_at DESC,rowid DESC LIMIT 30').all(id).map(viewMessage)};
  },
  queue(id,receipt,a){
   const old=prior(a.messageId);
   if(old)return old.request_id===id&&old.turn_id===a.expectedTurnId&&old.message===a.message?{...viewMessage(old),reused:true}:{status:'message_conflict'};
   if(!receipt?.threadId||!(receipt.turnId===a.expectedTurnId||receipt.nativeGoal&&JSON.parse(snapshot(id)?.snapshot??'null')?.turnId===a.expectedTurnId)||terminal.has(receipt.turnStatus))return {status:'turn_not_active'};
   // Keep a bounded live queue for backpressure; settled history never
   // becomes a lifetime denial. Callers can retry after dispatch drains.
   if(db.prepare("SELECT count(*) n FROM work_job_steers WHERE request_id=? AND status IN ('queued','dispatching')").get(id).n>=8)return {status:'intervention_queue_full'};
   const at=now();
   db.prepare("INSERT INTO work_job_steers VALUES(?,?,?,?,'queued',?,?)").run(a.messageId,id,a.expectedTurnId,a.message,at,at);
   return viewMessage(prior(a.messageId));
  },
  due(id,receipt){
   if(!uuid.test(receipt?.turnId??'')||!receipt.threadId||terminal.has(receipt.turnStatus))return false;
   return Boolean(db.prepare("SELECT 1 FROM work_job_steers WHERE request_id=? AND status='queued'").get(id))||now()-Math.max(snapshot(id)?.observed_at??-Infinity,lastAttempt.get(id)??-Infinity)>=10000;
  },
  async relay({requestId,sessionId,receipt,live,call,observeOnly=false,messageId=null}){
   if(!live())return {status:'session_closed'};
   const queued=observeOnly?null:messageId?db.prepare("SELECT * FROM work_job_steers WHERE request_id=? AND message_id=? AND status='queued'").get(requestId,messageId):db.prepare("SELECT * FROM work_job_steers WHERE request_id=? AND status='queued' ORDER BY created_at,rowid LIMIT 1").get(requestId);
   if(queued){
    if(!(queued.turn_id===receipt.turnId||receipt.nativeGoal&&JSON.parse(snapshot(requestId)?.snapshot??'null')?.turnId===queued.turn_id)||terminal.has(receipt.turnStatus)){update.run('not_delivered',now(),queued.message_id,'queued');return {status:'turn_changed'};}
    // Persist intent before a native steer. Never automatically replay
    // a dispatching or unconfirmed message after loss or process restart.
    if(update.run('dispatching',now(),queued.message_id,'queued').changes!==1)return {status:'busy'};
    if(!live()){update.run('not_delivered',now(),queued.message_id,'dispatching');return {status:'session_closed'};}
    let status='unconfirmed';
    try{
     const response=await call('member_runner_steer',{sessionId,requestId,expectedTurnId:queued.turn_id,messageId:queued.message_id,message:queued.message});
     const n=response?.structuredContent;
     if(n?.accepted===true&&n.messageId===queued.message_id&&n.turnId===queued.turn_id&&validReceipt(receipt,n))status='accepted';
     else if(n?.status==='turn_not_steerable'||n?.status==='not_authorised')status='not_delivered';
    }catch{}
    update.run(status,now(),queued.message_id,'dispatching');
    return {status:'intervention_'+status};
   }
   lastAttempt.set(requestId,now());
   try{
    const response=await call('member_runner_activity',{sessionId,requestId});
    const n=response?.structuredContent;
    if(!live())return {status:'session_closed'};
    if(!validReceipt(receipt,n)||!Array.isArray(n.items))return {status:'activity_unavailable'};
    const events=Array.isArray(n.nativeEvents)?n.nativeEvents.slice(0,80).flatMap(e=>{
     if(e?.turnId!==n.turnId)return [];
     if(e.type==='message_delta'&&typeof e.itemId==='string'&&typeof e.delta==='string')return [{type:e.type,turnId:e.turnId,itemId:clip(e.itemId,160),delta:clip(e.delta,1000)}];
     if(['item_started','item_completed'].includes(e.type)){const item=filterItem(e.item,n.turnId);return item?[{type:e.type,turnId:e.turnId,item}]:[]}
     if(e.type==='turn_completed')return [{type:e.type,turnId:e.turnId,status:clip(e.status,64)}];
     return [];
    }):[];
    const projected={threadId:receipt.threadId,anchorTurnId:receipt.turnId,turnId:n.turnId,executor:receipt.executor,latestTurnId:n.latestTurnId??n.turnId,latestTurnStatus:clip(n.latestTurnStatus,64),...(n.nativeGoal?{nativeGoal:{status:n.nativeGoal.status}}:{}),items:n.items.slice(0,20).map(i=>filterItem(i,n.turnId)).filter(Boolean),more:Boolean(n.nextCursor),source:'recipient_native_readback',...(n.eventWindow?{nativeEvents:events,eventWindow:{status:clip(n.eventWindow.status,64),truncated:n.eventWindow.truncated===true}}:{})};
    db.prepare('INSERT INTO work_job_activity VALUES(?,?,?) ON CONFLICT(request_id) DO UPDATE SET snapshot=excluded.snapshot,observed_at=excluded.observed_at').run(requestId,JSON.stringify(projected),now());
    return {status:'activity_observed'};
   }catch{return {status:'activity_unavailable'};}
  },
  finishSession(sessionId){
   for(const r of db.prepare('SELECT request_id FROM work_session_jobs WHERE session_id=?').all(sessionId))lastAttempt.delete(r.request_id);
   db.prepare("UPDATE work_job_steers SET status='not_delivered',updated_at=? WHERE status='queued' AND request_id IN (SELECT request_id FROM work_session_jobs WHERE session_id=?)").run(now(),sessionId);
  },
  finish(id){lastAttempt.delete(id);db.prepare("UPDATE work_job_steers SET status='not_delivered',updated_at=? WHERE request_id=? AND status='queued'").run(now(),id)}
 };
}
