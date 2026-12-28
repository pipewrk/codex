// Private member broker extension. The pinned native account and exact
// project fingerprint remain inside this Unix member's own state directory.
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {validTaskGraph} from './taskgraph-binding.mjs';
import {createNativeWorker,validExecutionMode,defaultNativeExecutionProfile} from './native-worker.mjs';
import {createMemberActivity} from './member-activity.mjs';
import {createMemberWork,createMemberReceiptStore} from './member-work.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fingerprint=/^[0-9a-f]{64}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
export const runnerNativeOps=new Set(['member_runner_pin','member_runner_admission','member_runner_commission','member_runner_resume','member_runner_result','member_runner_activity','member_runner_steer']);
export function createMemberSessionRunner({issuer,subject,memberName,directory,isCurrent,nativePermissionProfile=defaultNativeExecutionProfile,workerFactory=options=>createNativeWorker(options),activityFactory=options=>createMemberActivity(options),store=createMemberReceiptStore(directory),database=join(directory,'session-pins.sqlite')}){
 const db=new DatabaseSync(database);
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS pins(session_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, owner_fp TEXT NOT NULL, project_fp TEXT NOT NULL);');
 const read=db.prepare('SELECT * FROM pins WHERE session_id=?');
 const pin=(row,observed)=>row&&row.owner_fp===observed?.ownerFingerprint&&row.project_fp===observed?.projectFingerprint;
 const allowed=c=>c?.runner===true&&c.issuer===issuer&&c.subject===subject&&isCurrent();
 const denied=()=>result({status:'not_authorised'},true);
 return {close:()=>db.close(),async callTool(c,{name,arguments:a={}}){
  if(!allowed(c)||!runnerNativeOps.has(name)||!uuid.test(a.sessionId??''))return denied();
  try{
   if(name==='member_runner_pin'||name==='member_runner_admission'){
    if(!exact(a,['sessionId','projectId'])||typeof a.projectId!=='string'||!a.projectId||a.projectId.length>4096)return denied();
    const prior=read.get(a.sessionId);
    if(prior&&prior.project_id!==a.projectId||!prior&&name==='member_runner_admission')return denied();
    const observed=await workerFactory({}).observeBinding(a.projectId);
    if(!allowed(c)||!fingerprint.test(observed?.ownerFingerprint??'')||!fingerprint.test(observed?.projectFingerprint??''))return result({available:false,accountIdentified:false,status:'unknown'},true);
    if(name==='member_runner_pin'){
     db.prepare('INSERT OR IGNORE INTO pins VALUES(?,?,?,?)').run(a.sessionId,a.projectId,observed.ownerFingerprint,observed.projectFingerprint);
    }
    const stored=read.get(a.sessionId);
    if(stored?.project_id!==a.projectId||!pin(stored,observed))return result({available:true,accountIdentified:true,status:'account_mismatch'},true);
    return result({pinned:true,available:true,accountIdentified:true,status:observed.status});
   }
   if(name==='member_runner_activity'||name==='member_runner_steer'){
    const observe=name==='member_runner_activity';
    if(!uuid.test(a.requestId??'')||!(observe?exact(a,['sessionId','requestId']):exact(a,['sessionId','requestId','expectedTurnId','messageId','message'])))return denied();
    const row=read.get(a.sessionId);
    if(!row)return denied();
    const session={id:a.sessionId,projectId:row.project_id,ownerFingerprint:row.owner_fp,projectFingerprint:row.project_fp};
    const activity=activityFactory({issuer,subject,memberName,store,session,isCurrent:()=>{
      const current=read.get(a.sessionId);
      return allowed(c)&&current?.project_id===row.project_id&&current?.owner_fp===row.owner_fp&&current?.project_fp===row.project_fp;
    }});
    return activity.callTool(c,{name:observe?'member_activity':'member_steer',arguments:observe?{requestId:a.requestId,limit:20,eventWaitMs:500}:{requestId:a.requestId,expectedTurnId:a.expectedTurnId,messageId:a.messageId,message:a.message}});
   }
   const commission=name==='member_runner_commission';
   if(!(commission?['sessionId','requestId','projectId','brief'].every(k=>Object.hasOwn(a,k))&&!Object.keys(a).some(k=>!['sessionId','requestId','projectId','brief','taskgraph','executionMode','continueFrom','nativeGoal'].includes(k))&&(!Object.hasOwn(a,'taskgraph')||validTaskGraph(a.taskgraph))&&(!Object.hasOwn(a,'executionMode')||validExecutionMode(a.executionMode))&&(!Object.hasOwn(a,'continueFrom')||uuid.test(a.continueFrom))&&(!Object.hasOwn(a,'nativeGoal')||typeof a.nativeGoal==='boolean'):exact(a,['sessionId','requestId']))||!uuid.test(a.requestId??''))return denied();
   const row=read.get(a.sessionId);
   if(!row||commission&&row.project_id!==a.projectId)return denied();
   // No alternate native login is selected. Existing member receipt
   // idempotency also prevents a manually commissioned job being replayed.
   const worker=workerFactory({expectedOwner:row.owner_fp,expectedProject:row.project_fp,nativePermissionProfile});
   const binding={id:'session-'+a.sessionId,revision:'1',ownerRef:row.owner_fp,worker};
   const work=createMemberWork({issuer,subject,memberName,store,isCurrent,worker,nativePermissionProfile,resolveBinding:async(caller,r)=>{
    const current=read.get(a.sessionId);
    return allowed(caller)&&current?.owner_fp===row.owner_fp&&current?.project_fp===row.project_fp&&r.projectId===row.project_id&&(!r.binding||r.binding.id===binding.id&&r.binding.revision===binding.revision&&r.binding.ownerRef===binding.ownerRef)?binding:null;
   }});
   const {sessionId,...args}=a;
   return work.callTool(c,{name:commission?'member_commission':name==='member_runner_resume'?'member_resume':'member_result',arguments:args});
  }catch{return result({status:'native_unavailable'},true);}
 }};
}
