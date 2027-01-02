// Workforce coordination: authenticated caller, immutable worker binding,
// durable request receipt, lifecycle dispatch. Inference admission belongs to
// the worker adapter. A binding resolver is an explicit dependency.
import {createHash,randomUUID} from 'node:crypto';
import {basename,join} from 'node:path';
import {open,readdir,readFile,rename} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {pulseBinding} from './pulse-projects.mjs';
import {coordinatorInstructions} from './commissioning-contract.mjs';
import {validTaskGraph,canonicalTaskGraph,sameTaskGraph,taskGraphSchema} from './taskgraph-binding.mjs';
import {createNativeWorker,validExecutionMode,executionModeSchema,nativeExecutionProfiles,defaultNativeExecutionProfile} from './native-worker.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=v=>createHash('sha256').update(v).digest('hex');
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const projectId=v=>typeof v==='string'&&v.length>0&&v.length<=4096;
const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
const tool=(name,description,properties,required,readOnlyHint)=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint,destructiveHint:false,idempotentHint:true,openWorldHint:false}});
async function acquireFlock(lockPath,flockPath='/usr/bin/flock'){
  const lockFile=await open(lockPath,'a',0o600);
  return new Promise((resolve,reject)=>{
    let settled=false,stderr='';
    let child;
    try{
      child=spawn(flockPath,['--nonblock','--conflict-exit-code','75','3'],{stdio:['ignore','ignore','pipe',lockFile.fd]});
    }catch(error){lockFile.close().finally(()=>reject(error));return}
    child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-2000)});
    child.once('error',error=>{
      if(settled)return;settled=true;
      lockFile.close().then(()=>reject(error),reject);
    });
    child.once('close',(code,signal)=>{
      if(settled)return;
      settled=true;
      if(code===0){
        let released=false;
        resolve(async()=>{if(released)return;released=true;await lockFile.close()});
      }else{
        lockFile.close().then(()=>code===75?resolve(null):reject(Error(`flock exited ${code??signal}: ${stderr.trim()}`)),reject);
      }
    });
  });
}
const definitions=[
  tool('member_capabilities','List visible native model IDs, display names, reasoning efforts and observed host CLI names. Availability does not grant access or guarantee capacity.',{},[],true),
  tool('member_projects','List accessible federated repositories and existing native work contexts under your account. Repository availability requires no Codex enrolment. A native context is created when accepted work starts. Use member_project_context for applicable instructions.',{},[],true),
  tool('member_project_context','Resolve complete governing instruction ancestry for a project in your own native runtime before deciding the assignment. Select a root index for a multi-root project; optional path is relative to that selected root. This is not permission to make changes.',
    {projectId:{type:'string'},rootIndex:{type:'integer',minimum:0,maximum:31},path:{type:'string',minLength:1,maxLength:4096}},['projectId'],true),
  tool('member_commission','Commission an end-to-end outcome in the actual native project, using its native ID, listed repo: reference or taskgraph:<canonical project ID>. '+coordinatorInstructions+' Both assignment intents use the same configured native host execution profile. Use member_project_context for relevant instructions; choose the actual project, not an intermediate checkout. If pre-dispatch capacity is unavailable retain pending work. A follow-up uses a new requestId and continueFrom for the original project, owner and thread; intent can change. Optional shareTaskGraphEvidence publishes only consented metadata.',
    {assignmentTitle:{type:'string',minLength:1,description:'Short, non-sensitive assignment label for a new direct worker in the native thread list. Visible in thread titles. Omit on continuation.'},
     model:{type:'string',description:'Visible native model ID from member_capabilities. Supply together with effort. Direct owner commissions only.'},effort:{type:'string',description:'Supported reasoning effort for model. Omit both to retain native defaults or the earlier selection.'},projectId:{type:'string'},brief:{type:'string',minLength:1,maxLength:16000,description:'Complete delegated outcome, relevant context, actual constraints and acceptance evidence. Explicitly require end-to-end completion and continued independent work, not milestone-only reports. Trust the worker to choose an appropriate approach and resolve related issues.'},requestId:{type:'string',format:'uuid'},taskgraph:taskGraphSchema,executionMode:executionModeSchema,continueFrom:{type:'string',format:'uuid'},shareTaskGraphEvidence:{type:'boolean',description:'Opt this standalone TaskGraph attempt into private Project Pulse metadata publication; defaults to false.'},nativeGoal:{type:'boolean',description:'Use the native Goal lifecycle for this assignment, continuing beyond intermediate native turns. No invented token or turn budget. Existing requests retain their original lifecycle.'}},['projectId','brief','requestId'],false),
  tool('member_resume','Resume a pending assignment or explicitly reactivate its retained paused/blocked native Goal on the original authorised worker after capacity returns. Never changes its worker or retries an uncertain native submission.',
    {requestId:{type:'string',format:'uuid'}},['requestId'],false),
  tool('member_result','Retrieve the original native turn or retained native Goal lifecycle, visible result and observed native usage telemetry. For Goal requests turnStatus projects the assignment boundary; nativeTurnStatus is the actual latest native turn. Completed means native delivery was observed, not that the assignment is accepted. Compare evidence against the entire brief; if work remains, steer the active worker or continue its original thread. Never treat partial output as completed delivery.',
    {requestId:{type:'string',format:'uuid'}},['requestId'],true)
];
// Operation receipts, not a task ledger. Private state directory owned by
// the member broker. Create exclusively, never resubmit an uncertain effect.
export function createMemberReceiptStore(directory,{flockPath='/usr/bin/flock'}={}){
  const path=id=>join(directory,id+'.json');
  const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
  const validCandidate=(current,candidate,id)=>{
    if(!current||!candidate||candidate.requestId!==id||!['thread_created','submitting','reconciliation_required','accepted'].includes(candidate.status)||
      !uuid.test(candidate.threadId??''))return false;
    for(const key of ['issuer','subject','projectId','briefDigest','assignmentTitle','selection','executionMode','nativePermissionProfile','taskgraph','continuation','binding','accountFingerprint','shareTaskGraphEvidence','nativeGoal'])
      if(!same(current[key],candidate[key]))return false;
    if(current.goalBinding&&(!same(current.goalBinding.objectiveDigest,candidate.goalBinding?.objectiveDigest)||current.goalBinding.createdAt!=null&&!same(current.goalBinding.createdAt,candidate.goalBinding?.createdAt)))return false;
    for(const key of ['ownerFingerprint','projectFingerprint','nativeProjectId'])
      if(!same(current.workerEvidence?.[key],candidate.workerEvidence?.[key]))return false;
    return true;
  };
  return {
    async read(id){
      let current;
      try{current=JSON.parse(await readFile(path(id),'utf8'))}catch(e){if(e.code==='ENOENT')return null;throw e}
      if(current.turnId)return current;
      const prefix=basename(path(id))+'.next';
      let candidates;
      try{candidates=(await readdir(directory,{withFileTypes:true})).filter(entry=>entry.isFile()&&(entry.name===prefix||entry.name.startsWith(prefix+'-'))).map(entry=>entry.name)}
      catch(e){if(e.code==='ENOENT')return current;throw e}
      const threadIds=new Set();
      for(const name of candidates){
        try{
          const candidate=JSON.parse(await readFile(join(directory,name),'utf8'));
          if(validCandidate(current,candidate,id))threadIds.add(candidate.threadId);
        }catch(e){if(!(e instanceof SyntaxError)&&e.code!=='ENOENT')throw e}
      }
      if(threadIds.size>1)return {...current,status:'reconciliation_required',turnId:null,threadId:current.threadId??null};
      if(!threadIds.size)return current;
      const [threadId]=threadIds;
      if(current.threadId&&current.threadId!==threadId)return {...current,status:'reconciliation_required',turnId:null};
      if(current.turnId||current.status==='accepted')return current;
      // A leftover candidate may retain the thread correlation, but only native
      // history can establish the turn after restart. Never trust its turnId.
      return {...current,threadId,turnId:null,status:'reconciliation_required'};
    },
    async claim(r){let f;try{f=await open(path(r.requestId),'wx',0o600);await f.writeFile(JSON.stringify(r));await f.sync();return true}
      catch(e){if(e.code==='EEXIST')return false;throw e}finally{await f?.close()}},
    async acquireResume(id){
      // Upgrade contract: stop all pre-flock writers before enabling this
      // version. Old brokers did not take kernel locks. Reuse existing lock
      // files as stable inodes and never unlink them, even after release.
      // Before rollback, quiesce this version and remove only .resume files:
      // old brokers treat their persistent presence as a live exclusive-file
      // claim. Preserve every receipt during this compatibility cleanup.
      return acquireFlock(path(id)+'.resume',flockPath);
    },
    async save(r){const temp=path(r.requestId)+'.next-'+process.pid+'-'+randomUUID();const f=await open(temp,'wx',0o600);
      try{await f.writeFile(JSON.stringify(r));await f.sync()}finally{await f.close()}
      await rename(temp,path(r.requestId));
    }
  };
}
const receiptOwner=r=>r.workerEvidence?.ownerFingerprint??r.accountFingerprint;
const safeReceipt=(r,memberName)=>({
  ...(r.selection?{requestedModel:r.selection}:{}),
  ...(r.workerEvidence?.effectiveModel?{effectiveModel:r.workerEvidence.effectiveModel}:{}),
  ...(r.nativeGoal===true?{nativeGoal:true}:{}),...(r.shareTaskGraphEvidence===true&&r.binding?.id==='member-own'?{shareTaskGraphEvidence:true}:{}),executionMode:r.executionMode??'review',nativePermissionProfile:r.nativePermissionProfile??(r.executionMode==='implement'?':workspace':':read-only'),executor:{member:memberName??'unlabelled',...(typeof receiptOwner(r)==='string'&&/^[a-f0-9]{64}$/.test(receiptOwner(r))?{provider:'chatgpt',accountRef:'codex-'+receiptOwner(r).slice(0,12),accountEvidence:r.turnId?'retained_native_dispatch':'native_owner_observed'}:{accountEvidence:'not_observed'})},requestId:r.requestId,...(r.continuation?{continueFrom:r.continuation.requestId}:{}),...(r.nextRequestId?{nextRequestId:r.nextRequestId}:{}),projectId:r.projectId,...(r.workerEvidence?.nativeProjectId?{nativeProjectId:r.workerEvidence.nativeProjectId}:{}),threadId:r.threadId??null,turnId:r.turnId??null,status:r.status,...(r.taskgraph?{taskgraph:r.taskgraph,...(Number.isSafeInteger(r.taskgraphVerifiedAt)?{taskgraphVerifiedAt:r.taskgraphVerifiedAt}:{})}:{}),...(r.status==='pending'?{reason:r.pendingReason,resumable:true}: {})});

const validWorker=w=>w&&typeof w.execute==='function'&&typeof w.result==='function';
const validBinding=b=>b&&typeof b.id==='string'&&b.id.length>0&&b.id.length<=128&&typeof b.revision==='string'&&b.revision.length>0&&validWorker(b.worker)&&(b.ownerRef===null||typeof b.ownerRef==='string'&&b.ownerRef.length>0&&b.ownerRef.length<=256);
const bindingRecord=b=>({id:b.id,revision:b.revision,ownerRef:b.ownerRef});
const normaliseBinding=b=>b?{id:b.id,revision:b.revision,ownerRef:Object.hasOwn(b,'ownerRef')?b.ownerRef:b.accountFingerprint??null}:null;
const sameBinding=(a,b)=>validBinding(b)&&a?.id===b.id&&a.revision===b.revision&&a.ownerRef===b.ownerRef;
export function createDirectMemberWork({issuer,subject,memberName,store,withRpc,isCurrent=()=>false,resolveRoots,hookObserver=null,nativePermissionProfile=defaultNativeExecutionProfile,worker=createNativeWorker({withRpc,resolveRoots,nativePermissionProfile})}){
  if(!nativeExecutionProfiles.includes(nativePermissionProfile))throw Error('invalid native execution profile');
  const binding={id:'member-own',revision:'1',ownerRef:null,worker};
  return createMemberWork({issuer,subject,memberName,store,isCurrent,worker,hookObserver,nativePermissionProfile,legacyBinding:binding,resolveBinding:async(_caller,request)=>!request.binding||sameBinding(request.binding,binding)?binding:null});
}
export function createMemberWork({issuer,subject,memberName,store,isCurrent=()=>false,resolveBinding,worker,legacyBinding=null,hookObserver=null,nativePermissionProfile=defaultNativeExecutionProfile,delegatedCaller=null}){
  if(!nativeExecutionProfiles.includes(nativePermissionProfile))throw Error('invalid native execution profile');
  const receiptResult=r=>result(safeReceipt(r,memberName),!['accepted','pending'].includes(r.status));
  if(typeof resolveBinding!=='function')throw Error('explicit worker authority required');
  const allowed=c=>c?.issuer===issuer&&isCurrent()&&(delegatedCaller?delegatedCaller(c):c.subject===subject);
  const bindingFor=async(caller,request)=>{
    const b=await resolveBinding(caller,request);
    return validBinding(b)&&(b.ownerRef!==null||legacyBinding&&sameBinding(legacyBinding,b))?b:null;
  };
  const checkBinding=async(caller,r,operation)=>{
    if(!allowed(caller)||!r.binding)throw Error('member authority changed or binding unavailable');
    const b=await bindingFor(caller,{operation,projectId:r.projectId,requestId:r.requestId,briefDigest:r.briefDigest,binding:r.binding});
    if(!sameBinding(r.binding,b)||!allowed(caller))throw Error('native binding changed');
    return b;
  };
  // No second task ledger. The original operation receipt owns pending work
  // and its brief; retain its worker binding even while capacity is unavailable.
  const execute=async(caller,initial,brief,{resume=false}={})=>{
    let r=initial;
    const persist=async(status,patch={})=>{
      const {threadId,turnId,workerEvidence,pendingReason,taskgraphVerifiedAt,goalBinding}=patch;
      r={...r,...(Number.isSafeInteger(taskgraphVerifiedAt)&&r.taskgraphVerifiedAt==null?{taskgraphVerifiedAt}:{}),...(threadId!==undefined?{threadId}:{}),...(turnId!==undefined?{turnId}:{}),...(workerEvidence!==undefined?{workerEvidence:structuredClone(workerEvidence)}:{}),...(goalBinding!==undefined?{goalBinding:structuredClone(goalBinding)}:{}),status};
      if(status==='pending'){r.pendingReason=pendingReason;r.pendingBrief=brief;}
      else{delete r.pendingReason;delete r.pendingBrief;}
      await store.save(r);
      if(status==='submitting'&&hookObserver)try{await hookObserver.track(r)}catch{/* capture must not block execution */}
    };
    try{
      let route;
      if(resume){route=await checkBinding(caller,r,'commission');}
      else{
        route=await bindingFor(caller,{operation:'place',projectId:r.projectId,requestId:r.requestId,briefDigest:r.briefDigest,binding:null});
        if(!validBinding(route)||!allowed(caller)){await persist('no_authorised_binding');return receiptResult(r)}
        if(r.continuation&&!sameBinding(r.binding,route)){await persist('account_mismatch');return receiptResult(r)}
        r={...r,binding:bindingRecord(route)};
        await persist('bound');
      }
      await checkBinding(caller,r,'commission');
      await route.worker.execute({receipt:r,brief,persist,checkAuthority:()=>checkBinding(caller,r,'commission')});
    }catch{
      // A pending receipt has not attempted native creation. Keep it intact
      // on a transient failure; after any effect intent, require reconciliation.
      if(r.status==='pending')return result({...safeReceipt(r,memberName),error:'resume_unavailable'},true);
      if(r.nativeGoal&&r.status==='accepted'&&r.turnId)return result({...safeReceipt(r,memberName),error:'native_goal_activation_unconfirmed'},true);
      try{await persist(['checking','bound'].includes(r.status)?'unavailable':'reconciliation_required')}catch{}
    }
    return receiptResult(r);
  };
  return {
    async listTools(caller){return {tools:allowed(caller)?definitions:[]}},
    async callTool(caller,{name,arguments:args={}}={}){
      if(!allowed(caller))return result({status:'not_authorised'},true);
      try{
        if(name==='member_capabilities'&&exact(args,[])&&legacyBinding&&!delegatedCaller&&worker?.capabilities)
          return result(await worker.capabilities());
        if(name==='member_projects'&&exact(args,[]))return typeof worker?.listProjects==='function'?result(await worker.listProjects()):result({status:'not_authorised'},true);
        if(name==='member_project_context'){
          if(!worker?.readProjectContext||!projectId(args.projectId)||Object.keys(args).some(k=>!['projectId','rootIndex','path'].includes(k))||
             (args.rootIndex!==undefined&&(!Number.isSafeInteger(args.rootIndex)||args.rootIndex<0||args.rootIndex>31))||
             (args.path!==undefined&&(typeof args.path!=='string'||!args.path||args.path.length>4096||args.path.includes('\\\\')||args.path.includes('\\0')||args.path.split('/').some(x=>!x||x==='.'||x==='..'))))
            return result({status:'invalid_request'},true);
          const context=await worker.readProjectContext(args);
          if(!allowed(caller))return result({status:'not_authorised'},true);
          return result(context);
        }
        if(name==='member_result'&&exact(args,['requestId'])&&uuid.test(args.requestId)){
          const r=await store.read(args.requestId);
          if(!r||r.subject!==subject||r.issuer!==issuer)return result({status:'not_found'},true);
          if(!r.threadId||(!r.turnId&&!['submitting','reconciliation_required'].includes(r.status)))return receiptResult(r);
          // Old receipts predate the placement seam and belong only to the
          // existing member's own runtime; never allocate them to another.
          const retained={...r,binding:normaliseBinding(r.binding)??(legacyBinding?bindingRecord(legacyBinding):null)};
          const route=await checkBinding(caller,retained,'result');
          let output;
          try{output=await route.worker.result({receipt:r,checkAuthority:()=>checkBinding(caller,retained,'result')});}
          catch{return result({...safeReceipt(r,memberName),readback:'native_observation_unavailable',turnStatus:'unknown'},true);}
          await checkBinding(caller,retained,'result');
          let observed=r;
          if(!r.turnId&&output.turnId&&output.readback==='native_history_verified'){
            const release=await store.acquireResume(r.requestId);
            if(!release)return result({...safeReceipt(r,memberName),readback:'reconciliation_in_progress'},true);
            try{
              const latest=await store.read(r.requestId);
              if(latest?.threadId!==r.threadId||latest.turnId&&latest.turnId!==output.turnId)return result({...safeReceipt(r,memberName),readback:'receipt_conflict'},true);
              observed={...latest,status:'accepted',turnId:output.turnId};await store.save(observed);
            }finally{await release();}
          }
          const deliveryStatus=output.turnStatus==='completed'?'needs_review':output.assignmentStatus==='blocked'?'blocked':['failed','interrupted','cancelled'].includes(output.turnStatus)?'failed':'not_verified';
          let hookObservation;
          if(hookObserver?.observeHistory&&output.readback==='native_history_verified'){
            const turnId=output.latestTurnId??output.turnId;
            const turnStatus=output.nativeTurnStatus??output.turnStatus;
            // This recovery uses the bound native history, never synthetic Stop evidence.
            try{await hookObserver.observeHistory({threadId:observed.threadId,turnId,turnStatus,readback:output.readback})}catch{}
          }
          if(hookObserver)try{const h=await hookObserver.read(r.requestId);if(h?.threadId===observed.threadId&&h.turnId===observed.turnId&&(!observed.nativeGoal||h.completionTurnId===output.completionTurnId))hookObservation=h}catch{}
          return result({...safeReceipt(observed,memberName),...(hookObservation?{hookObservation}:{}),turnStatus:output.turnStatus,deliveryStatus,...(observed.nativeGoal?Object.fromEntries(['goalStatus','assignmentStatus','goalTelemetry','goalReason','latestTurnId','nativeTurnStatus','completionTurnId','goalTurnIds'].filter(key=>output[key]!==undefined).map(key=>[key,output[key]])):{}),...(output.executionEvidence?{executionEvidence:output.executionEvidence}:{}),...(legacyBinding&&output.usageTelemetry?{usageTelemetry:output.usageTelemetry}:{}),...(output.readback?{readback:output.readback}:{}),...(output.failureCode?{failureCode:output.failureCode}:{}),output:output.output});
        }
        if(name==='member_resume'&&exact(args,['requestId'])&&uuid.test(args.requestId)){
          const release=await store.acquireResume(args.requestId);
          if(!release)return result({status:'resume_in_progress'},true);
          try{
            const r=await store.read(args.requestId);
            if(!r||r.subject!==subject||r.issuer!==issuer)return result({status:'not_found'},true);
            if(r.nativeGoal&&r.threadId&&r.turnId&&r.goalBinding&&['accepted','reconciliation_required'].includes(r.status)){
              const route=await checkBinding(caller,r,'commission');
              if(typeof route.worker.resumeGoal!=='function')return result({...safeReceipt(r,memberName),goalReason:'native_goal_resume_unavailable'},true);
              const state=await route.worker.resumeGoal({receipt:r,checkAuthority:()=>checkBinding(caller,r,'commission')});
              return result({...safeReceipt(r,memberName),...(state.goalStatus?{goalStatus:state.goalStatus}:{}),...(state.status!=='accepted'?{goalReason:state.reason??state.status}:{}),goalResumeStatus:state.status},state.status!=='accepted');
            }
            if(r.status!=='pending')return receiptResult(r);
            if(r.threadId||r.turnId||!r.binding||typeof r.pendingBrief!=='string'||hash(r.pendingBrief)!==r.briefDigest)return result({status:'reconciliation_required'},true);
            return await execute(caller,{...r,binding:normaliseBinding(r.binding)},r.pendingBrief,{resume:true});
          }finally{await release();}
        }
        if(name!=='member_commission'||(!['projectId','brief','requestId'].every(k=>Object.hasOwn(args,k))||Object.keys(args).some(k=>!['projectId','brief','requestId','assignmentTitle','taskgraph','executionMode','continueFrom','shareTaskGraphEvidence','nativeGoal','model','effort'].includes(k))||Object.hasOwn(args,'taskgraph')&&!validTaskGraph(args.taskgraph)||Object.hasOwn(args,'executionMode')&&!validExecutionMode(args.executionMode)||Object.hasOwn(args,'nativeGoal')&&typeof args.nativeGoal!=='boolean'||Object.hasOwn(args,'shareTaskGraphEvidence')&&(typeof args.shareTaskGraphEvidence!=='boolean'||!legacyBinding||args.shareTaskGraphEvidence&&(!validTaskGraph(args.taskgraph)||!pulseBinding(args.taskgraph)))||Object.hasOwn(args,'continueFrom')&&(!uuid.test(args.continueFrom)||args.continueFrom===args.requestId))||!uuid.test(args.requestId)||!projectId(args.projectId)||typeof args.brief!=='string'||!args.brief.trim()||args.brief.length>16000)
          return result({status:'invalid_request'},true);
        if(Object.hasOwn(args,'assignmentTitle')&&(!legacyBinding||delegatedCaller||caller.runner||args.continueFrom||
          typeof args.assignmentTitle!=='string'||!args.assignmentTitle.trim()||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(args.assignmentTitle)))
          return result({status:'invalid_request'},true);
        const assignmentTitle=args.assignmentTitle?.trim();
        const selecting=Object.hasOwn(args,'model')||Object.hasOwn(args,'effort');
        if(selecting&&(!legacyBinding||delegatedCaller||caller.runner||
          ![args.model,args.effort].every(v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(v))))
          return result({status:'invalid_request'},true);
        const briefDigest=hash(args.brief);
        const previous=await store.read(args.requestId);
        const parent=args.continueFrom?await store.read(args.continueFrom):null;
        const mode=args.executionMode??parent?.executionMode??'review';
        const nativeGoal=args.nativeGoal??Boolean(parent?.nativeGoal);
        const selection=selecting?{model:args.model,effort:args.effort}:parent?.selection;
        const replay=p=>p&&p.assignmentTitle===assignmentTitle&&p.selection?.model===selection?.model&&p.selection?.effort===selection?.effort&&p.issuer===issuer&&p.subject===subject&&p.projectId===args.projectId&&p.briefDigest===briefDigest&&(p.executionMode??'review')===mode&&sameTaskGraph(p.taskgraph,args.taskgraph)&&Boolean(p.shareTaskGraphEvidence)===Boolean(args.shareTaskGraphEvidence)&&Boolean(p.nativeGoal)===nativeGoal&&(p.continuation?.requestId??null)===(args.continueFrom??null)
          ?receiptResult(p):result({status:'request_conflict'},true);
        if(previous)return replay(previous);
        const r={...(assignmentTitle?{assignmentTitle}:{}),...(selection?{selection}:{}),issuer,subject,requestId:args.requestId,projectId:args.projectId,briefDigest,executionMode:mode,nativePermissionProfile,...(nativeGoal?{nativeGoal:true}:{}),...(args.shareTaskGraphEvidence===true?{shareTaskGraphEvidence:true}:{}),...(args.taskgraph?{taskgraph:canonicalTaskGraph(args.taskgraph)}:{}),status:'checking',threadId:null,turnId:null};
        if(args.continueFrom){
          if(!parent||parent.issuer!==issuer||parent.subject!==subject||parent.projectId!==r.projectId||parent.status!=='accepted'||!parent.threadId||!parent.turnId||!receiptOwner(parent)||!parent.workerEvidence?.projectFingerprint||
            Boolean(parent.taskgraph)!==Boolean(r.taskgraph)||parent.taskgraph&&(parent.taskgraph.projectId!==r.taskgraph.projectId||parent.taskgraph.taskId!==r.taskgraph.taskId))
            return result({status:'continuation_binding_mismatch'},true);
          // Existing participant/native binding remains authoritative.
          const prior={...parent,binding:normaliseBinding(parent.binding)??(legacyBinding?bindingRecord(legacyBinding):null)};
          const priorRoute=await checkBinding(caller,prior,'result');
          let predecessorTurn=parent.turnId;
          if(parent.nativeGoal){
            const observed=await priorRoute.worker.result({receipt:parent,checkAuthority:()=>checkBinding(caller,prior,'result')});
            if(observed.assignmentStatus!=='complete'||!uuid.test(observed.completionTurnId??''))return result({status:'continuation_binding_mismatch',reason:'native_goal_not_complete'},true);
            predecessorTurn=observed.completionTurnId;
          }
          // Follow owner-local continuations of the same ordinary thread.
          // Native history, not the workforce ledger, determines readiness.
          const locks=[];
          try{
            let latest=parent;
            const seen=new Set();
            for(;;){
              if(seen.has(latest.requestId))return result({status:'continuation_conflict'},true);
              seen.add(latest.requestId);
              const release=await store.acquireResume(latest.requestId);
              if(!release)return result({status:'continuation_in_progress'},true);
              locks.push(release);
              latest=await store.read(latest.requestId);
              if(!latest.nextRequestId||latest.nextRequestId===r.requestId)break;
              const child=await store.read(latest.nextRequestId);
              if(child&&!child.threadId&&!child.turnId&&['taskgraph_revision_changed','effective_scope_mismatch','unsupported_model_selection','effective_model_mismatch','no_authorised_binding'].includes(child.status))break;
              if(!child||parent.nativeGoal||child.nativeGoal||child.status!=='accepted'||child.issuer!==parent.issuer||child.subject!==parent.subject||child.projectId!==parent.projectId||child.threadId!==parent.threadId||!uuid.test(child.turnId??'')||child.continuation?.threadId!==parent.threadId||child.continuation?.turnId!==latest.turnId||![parent.requestId,latest.requestId].includes(child.continuation?.requestId)||receiptOwner(child)!==receiptOwner(parent)||child.workerEvidence?.projectFingerprint!==parent.workerEvidence.projectFingerprint||!sameBinding(child.binding,priorRoute)||!sameTaskGraph(child.taskgraph,parent.taskgraph))
                return result({status:'continuation_exists',requestId:latest.nextRequestId},true);
              latest=child;predecessorTurn=child.turnId;
            }
            const raced=await store.read(r.requestId);
            if(raced)return replay(raced);
            if(latest.nextRequestId!==r.requestId)await store.save({...latest,nextRequestId:r.requestId});
            Object.assign(r,{binding:prior.binding,workerEvidence:structuredClone(parent.workerEvidence),continuation:{requestId:parent.requestId,threadId:parent.threadId,turnId:predecessorTurn,...(parent.nativeGoal?{goalBinding:parent.goalBinding}:{})}});
            if(!await store.claim(r))return replay(await store.read(args.requestId));
          }finally{for(const release of locks.reverse())await release();}
        }else if(!await store.claim(r))return replay(await store.read(args.requestId));
        return await execute(caller,r,args.brief);
      }catch{return result({status:'unavailable'},true)}
    }
  };
}
