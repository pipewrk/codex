// Owner-local event consumer. No OAuth caller is synthesised and no
// execution, session grant or publication authority is created by a hook.
import {watch} from 'node:fs';
import {mkdir,readFile,writeFile,rename,unlink,rmdir,readdir,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {appendObservedTurn,nativeHookHint} from './native-hook-hint.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const terminal=new Set(['completed','failed','interrupted','cancelled']);
const publicationRetryMs=[1000,2000,4000,8000,16000,30000];
const json=async path=>JSON.parse(await readFile(path,'utf8'));
async function privateDir(path){
 await mkdir(path,{mode:0o700,recursive:true});
 const s=await lstat(path);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077)!==0)throw Error('invalid hook state directory');
}
async function atomic(path,value){
 const tmp=path+'.next-'+randomUUID();
 try{await writeFile(tmp,JSON.stringify(value),{flag:'wx',mode:0o600,flush:true});await rename(tmp,path)}
 finally{await unlink(tmp).catch(()=>{})}
}
export async function createMemberHookObserver({directory,store,worker,issuer,subject,isCurrent,turnReports=null,delays=[0,200,500,1000,2000,4000],now=Date.now,onError=()=>{}}){
 const tracked=join(directory,'tracked'),observed=join(directory,'observed');
 // Directory is explicitly enrolled by the owner. Do not enable other members.
 const root=await lstat(directory);
 if(!root.isDirectory()||root.uid!==process.getuid()||(root.mode&0o077)!==0)throw Error('hook directory not enrolled');
 await privateDir(tracked);await privateDir(observed);
 const valid=r=>r?.issuer===issuer&&r.subject===subject&&r.binding?.id==='member-own'&&r.binding.revision==='1'&&uuid.test(r.requestId??'')&&uuid.test(r.threadId??'')&&hex.test(r.workerEvidence?.ownerFingerprint??'')&&hex.test(r.workerEvidence?.projectFingerprint??'');
 let stopped=false,busy=false,dirty=false;
 const authorised=r=>!stopped&&isCurrent()&&valid(r);
 let publicationRetry;
 async function flushReports(attempt=0){
  if(!turnReports||publicationRetry||stopped||!isCurrent())return;
  try{await turnReports.flush(()=>!stopped&&isCurrent());}
  catch(error){
   onError('turn_report_custody_unconfirmed');
   const status=error?.status;
   const transient=status===undefined||status===408||status===429||(status>=500&&status<=599);
   if(transient&&attempt<publicationRetryMs.length&&!publicationRetry&&!stopped&&isCurrent()){
    publicationRetry=setTimeout(()=>{
     publicationRetry=undefined;
     void flushReports(attempt+1);
    },publicationRetryMs[attempt]);
    publicationRetry.unref();
   }
  }
 }
 const remove=async path=>{await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e})};
 const read=async id=>{
  if(!uuid.test(id??''))return null;
  try{return await json(join(observed,id+'.json'))}catch(e){if(e.code==='ENOENT')return null;throw e}
 };
 const processHint=async file=>{
  const path=join(directory,file),hint=await json(path);
  const canonical=nativeHookHint({hook_event_name:hint.boundary,session_id:hint.threadId,turn_id:hint.turnId},Date.now,{observed:true});
  if(!canonical||canonical.id+'.json'!==file||hint.id!==canonical.id||!Number.isSafeInteger(hint.observedAt)){await remove(path);return}
  const threadDir=join(tracked,hint.threadId);
  let entries;
  try{entries=(await readdir(threadDir)).filter(x=>uuid.test(x.slice(0,-5))&&x.endsWith('.json')).slice(0,64)}
  catch(e){if(e.code==='ENOENT'){await remove(path);return}throw e}
  let pending=false;
  for(const name of entries){
   const id=name.slice(0,-5),marker=join(threadDir,name);
   let r=await store.read(id);
   if(!authorised(r)||r.threadId!==hint.threadId||!['submitting','accepted','reconciliation_required'].includes(r.status)){if(isCurrent())await remove(marker);continue}
   if(!r.nativeGoal&&r.turnId&&r.turnId!==hint.turnId)continue;
   const previous=await read(id);
   const alreadyObserved=(r.nativeGoal?previous?.completionTurnId&&previous?.turnId===r.turnId:previous?.turnId===hint.turnId)&&terminal.has(previous.turnStatus);
   if(alreadyObserved&&!turnReports){await remove(marker);continue}
   let verified=false,reported=!turnReports,terminalObserved=alreadyObserved;
   for(const delay of delays){
    if(delay)await sleep(delay);
    if(stopped||!isCurrent())return;
    r=await store.read(id);
    if(!authorised(r)||r.threadId!==hint.threadId||!r.nativeGoal&&r.turnId&&r.turnId!==hint.turnId)break;
    const binding=JSON.stringify([r.binding,r.workerEvidence,r.projectId,r.threadId,r.turnId??null,r.goalBinding??null]);
    try{
     const checkAuthority=async()=>{
      const latest=await store.read(id);
      // The accepted turn may become known while the native result is read.
      if(!authorised(latest)||JSON.stringify([latest.binding,latest.workerEvidence,latest.projectId,latest.threadId,r.turnId??null,latest.goalBinding??null])!==binding||!r.nativeGoal&&latest.turnId&&latest.turnId!==hint.turnId)throw Error('receipt changed');
     };
     if(!reported&&r.status==='accepted')try{
      const fact=await worker.result({receipt:r,reportTurnId:hint.turnId,checkAuthority});
      if(fact?.readback==='native_history_verified'&&terminal.has(fact.turnStatus)){
       const state=await turnReports.accept({receipt:r,hint,fact,checkAuthority});
       if(state==='conflict')onError('turn_report_conflict');
       else{reported=true;void flushReports()}
      }
     }catch{onError('turn_report_reconciliation_unavailable')}
     if(terminalObserved){
      if(reported){await remove(marker);verified=true;break}
      continue;
     }
     const result=await worker.result({receipt:r,checkAuthority});
     if(result.readback!=='native_history_verified')continue;
     const latest=await store.read(id);
     if(!authorised(latest)||latest.threadId!==hint.threadId||!r.nativeGoal&&latest.turnId&&latest.turnId!==hint.turnId)break;
     if(r.nativeGoal){
      // A Goal retains its original anchor. A subsequent Stop belongs to
      // this assignment only when native lineage includes that turn.
      if(result.turnId!==latest.turnId||!result.goalTurnIds?.includes(hint.turnId))continue;
      if(result.assignmentStatus!=='complete'||result.completionTurnId!==hint.turnId){
       if((result.latestTurnId!==hint.turnId||result.assignmentStatus==='blocked')&&reported){verified=true;break}
       continue; // Goal may still be completing; do not consume its final hint.
      }
     }else if(result.turnId!==hint.turnId||!terminal.has(result.turnStatus))continue;
     await atomic(join(observed,id+'.json'),{schemaVersion:1,requestId:id,threadId:hint.threadId,turnId:r.nativeGoal?result.turnId:hint.turnId,turnStatus:result.turnStatus,readback:'native_history_verified',deliveryStatus:result.turnStatus==='completed'?'needs_review':'failed',...(r.nativeGoal?{completionTurnId:result.completionTurnId,goalStatus:result.goalStatus,assignmentStatus:result.assignmentStatus,goalTelemetry:result.goalTelemetry}:{}),...(result.usageTelemetry?{usageTelemetry:result.usageTelemetry}:{}),boundary:hint.boundary,hintId:hint.id,hookObservedAt:hint.observedAt,verifiedAt:now()});
     terminalObserved=true;
     if(reported){await remove(marker);verified=true;break}
    }catch{ /* read failure is not evidence of nonexecution */ }
   }
   if(!verified)pending=true;
  }
  if(!pending){await remove(path);await rmdir(threadDir).catch(()=>{})}
 };
 async function drain(){
  if(stopped||busy){dirty=true;return}
  busy=true;
  try{
   do{
    dirty=false;
    if(!isCurrent())return;
    for(const file of (await readdir(directory)).filter(x=>/^[a-f0-9]{64}\.json$/.test(x)).slice(0,4096)){
     if(stopped)return;
     try{await processHint(file)}catch{onError('hook_reconciliation_unavailable')}
    }
   }while(dirty&&!stopped)
  }catch{onError('hook_drain_unavailable')}finally{busy=false}
 }
 // Watch only the enrolled hint directory. Ignore temp files, our private
 // observation output and unlink events (no self-triggered retry loop).
 const watcher=watch(directory,(_event,name)=>{
  if(typeof name!=='string'||!/^[a-f0-9]{64}\.json$/.test(name))return;
  lstat(join(directory,name)).then(()=>{void drain()}).catch(()=>{});
 });
 watcher.on('error',()=>onError('hook_watch_unavailable'));
 void drain(); // recover durable hints after restart
 void flushReports(); // recover durable publication custody after restart
 return {
  async track(r){
   if(!authorised(r)||r.status!=='submitting')return;
   const threadDir=join(tracked,r.threadId);
   await privateDir(threadDir);
   await atomic(join(threadDir,r.requestId+'.json'),{requestId:r.requestId});
  },
  async observeCompletion(frame){
   if(!turnReports||stopped||!isCurrent()||frame?.method!=='turn/completed')return;
   const {threadId,turn}=frame.params??{};
   return appendObservedTurn(directory,{threadId,turnId:turn?.id,status:turn?.status,boundary:'Completion'});
  },
  async observeHistory({threadId,turnId,turnStatus,readback}){
   if(!turnReports||stopped||!isCurrent()||readback!=='native_history_verified'||!terminal.has(turnStatus))return;
   return appendObservedTurn(directory,{threadId,turnId,status:turnStatus,boundary:'History'});
  },
  async read(id){return isCurrent()?read(id):null},
  close(){stopped=true;clearTimeout(publicationRetry);watcher.close()}
 };
}
