// Disabled unless the owner has enrolled an exact request in the private
// service state directory. Nothing in a brief or generated output enrols it.
import {watch,constants} from 'node:fs';
import {open,lstat,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {hostname} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createOwnCommunications} from './chatgpt/communications.mjs';
import {outbox,onObservation} from './progress-outbox.mjs';

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const opaque=/^[A-Za-z0-9_-]{1,100}$/;
const privateEntry=s=>s.uid===process.getuid()&&(s.mode&0o077)===0;
async function routeAt(path){
  const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const stat=await file.stat();
    if(!privateEntry(stat)||!stat.isFile()||stat.size>32768)throw Error('invalid enrolment');
    return JSON.parse(await file.readFile('utf8'));
  }finally{await file.close()}
}

export async function createWorkerProgress({directory,issuer,subject,store,observer,worker,isCurrent,
  communications=createOwnCommunications(),host=hostname(),onError=()=>{}}){
  const routes=join(directory,'progress-routes');
  const stat=await lstat(routes);
  if(!stat.isDirectory()||!privateEntry(stat))throw Error('invalid progress directory');
  const dbPath=join(routes,'outbox.sqlite');
  const file=await open(dbPath,constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW,0o600);
  try{
    const s=await file.stat();
    if(!s.isFile()||!privateEntry(s))throw Error('invalid progress store');
  }finally{await file.close()}
  const db=new DatabaseSync(dbPath);
  const box=outbox(db);
  let stopped=false;
  async function processRequest(id){
    if(stopped||!isCurrent()||!uuid.test(id))return;
    const path=join(routes,id+'.json');
    let enrollment;
    try{enrollment=await routeAt(path)}catch(e){if(e.code==='ENOENT')return;throw e}
    const {binding:b,summary}=enrollment;
    if(b.issuer!==issuer||b.subject!==subject||b.host!==host||b.request!==id||
        ![b.from,b.to,b.conversation].every(x=>typeof x==='string'&&opaque.test(x))||
        !uuid.test(b.thread)||!uuid.test(b.anchor)||!uuid.test(b.senderThread)||
        b.thread===b.senderThread||!summary||
        !['criterion','evidence','gap','decision'].every(k=>typeof summary[k]==='string'&&summary[k].length<=3000))return;
    const observation=await observer.read(id);
    if(!observation||observation.threadId!==b.thread||observation.turnId!==b.anchor)return;
    const receipt=await store.read(id);
    if(receipt?.issuer!==issuer||receipt.subject!==subject||receipt.status!=='accepted'||
       receipt.binding?.id!=='member-own'||receipt.requestId!==id||receipt.nextRequestId||
       receipt.workerEvidence?.ownerFingerprint!==b.owner||receipt.threadId!==b.thread||
       receipt.projectId!==b.project||receipt.turnId!==b.anchor)return;
    const current=async()=>!stopped&&isCurrent()&&
      JSON.stringify(await routeAt(path))===JSON.stringify(enrollment)&&
      JSON.stringify(await store.read(id))===JSON.stringify(receipt);
    const checkAuthority=async()=>{if(!await current())throw Error('progress binding changed')};
    await checkAuthority();
    const verified=await worker.result({receipt,checkAuthority});
    if(!verified.commissionMatched||verified.readback!=='native_history_verified'||
       verified.turnId!==b.anchor||verified.turnStatus!==observation.turnStatus||
       verified.completionTurnId!==observation.completionTurnId||
       (receipt.nativeGoal&&verified.assignmentStatus!=='complete'))return;
    const source={
      readCurrent:async()=>await current()?{receipt,observation,summary,trigger:'commission'}:null,
      authorized:async()=>{
        const sender=await communications.route({inbox_id:b.from});
        const recipient=await communications.route({inbox_id:b.to});
        return sender.issuer===issuer&&sender.subject===subject&&sender.inbox_id===b.from&&
          sender.state==='active'&&sender.delivery_kind==='native_codex'&&sender.thread_id===b.senderThread&&
          recipient.issuer===issuer&&recipient.subject===subject&&recipient.inbox_id===b.to&&
          recipient.state==='active'&&recipient.delivery_kind===b.recipientKind&&
          ['webhook','native_chatgpt'].includes(recipient.delivery_kind)&&await current();
      }
    };
    return onObservation(box,b,source,communications);
  }

  // Read only explicitly enrolled IDs on restart. Dropped notifications can
  // be reconciled by republishing the unchanged route atomically.
  const pending=new Map();
  function schedule(name){
    if(stopped||typeof name!=='string'||!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))return;
    const id=name.slice(0,-5);
    const previous=pending.get(id)??Promise.resolve();
    const job=previous.then(()=>processRequest(id)).catch(()=>onError('progress_reconciliation_unavailable'))
      .finally(()=>{if(pending.get(id)===job)pending.delete(id)});
    pending.set(id,job);
  }
  const watchers=[];
  const close=async()=>{
    stopped=true;
    for(const w of watchers)w.close();
    await Promise.allSettled([...pending.values()]);
    await communications.close();
    db.close();
  };
  try{
    for(const dir of [routes,join(directory,'native-hook-hints','observed')]){
      const w=watch(dir,(_event,name)=>schedule(name));
      w.on('error',()=>onError('progress_watch_unavailable'));
      watchers.push(w);
    }
    for(const name of await readdir(routes))schedule(name);
  }catch(e){await close();throw e}
  return {close,settled:()=>Promise.all([...pending.values()])};
}
