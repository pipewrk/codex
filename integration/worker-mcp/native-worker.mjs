import {isRepositoryRef,listNativeProjects} from './federated-projects.mjs';
import {readNativeContext} from './native-context-reader.mjs';
import {workerContext,hostTools} from './worker-context.mjs';
import {readNativeTurnUsage} from './native-usage.mjs';
import {assignmentGoalObjective,goalDigest,goalMetrics,matchingGoal,readNativeGoalTrace} from './native-goal.mjs';
// Native Codex worker implementation. The workforce coordinator knows only
// the worker's opaque binding and lifecycle interface, not its inference login.
import {createHash} from 'node:crypto';
import {createConnection} from 'node:net';
import {homedir,userInfo} from 'node:os';
import {basename,join,isAbsolute} from 'node:path';
import {realpath,stat,readFile} from 'node:fs/promises';
import WS from 'ws';
import {operations} from './operations.mjs';
import {inspectTaskGraph} from './taskgraph-binding.mjs';
import {usageState} from './usage-state.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=v=>createHash('sha256').update(v).digest('hex');
const accountFingerprint=(account,usage)=>account?.account?.type==='chatgpt'&&typeof account.userId==='string'&&account.userId&&typeof usage?.accountId==='string'&&usage.accountId?hash(JSON.stringify([account.userId,usage.accountId])):null;
export const validExecutionMode=v=>v==='review'||v==='implement';
export const nativeExecutionProfiles=Object.freeze([':read-only',':workspace',':danger-full-access']);
export const defaultNativeExecutionProfile=':workspace';
const nativeApprovalSettings=permission=>({approvalPolicy:permission===':workspace'?'on-request':'never',approvalsReviewer:'auto_review'});
export const executionModeSchema={type:'string',enum:['review','implement'],description:'Assignment intent only. Review and implement guide the brief, not native permissions. Remediation may follow review without changing authority. Both use the configured host execution profile. Defaults to review for compatibility.'};
const projectId=v=>typeof v==='string'&&v.length>0&&v.length<=4096;
export function openOwnRpc({respondToApprovals=true}={}) {
  const user=userInfo(),home=join(user.homedir,'.codex');
  if(user.uid===0||homedir()!==user.homedir)throw Error('native identity unavailable');
  const socket=join(home,'app-server-control/app-server-control.sock');
  return async function withRpc(fn){
    const ws=new WS('ws://localhost/rpc',{createConnection:()=>createConnection(socket),maxPayload:4*1024*1024,handshakeTimeout:operations.nativeReadTimeoutMs});
    let seq=0,pending=new Map(),ended=false;
    const listeners=new Set();
    const notifications={listen:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},closed:()=>ended};
    const stop=(reason=Error('native connection closed'))=>{ended=true;listeners.clear();for(const p of pending.values()){clearTimeout(p.timer);p.reject(reason)}pending.clear();ws.terminate()};
    const deadline=Date.now()+operations.runtimeStatusTimeoutMs;
    const timer=setTimeout(()=>stop(Error('native deadline exceeded')),operations.runtimeStatusTimeoutMs);
    ws.on('close',()=>{if(!ended)stop()});ws.on('error',error=>{if(!ended)stop(Error(error.code==='WS_ERR_UNSUPPORTED_MESSAGE_LENGTH'?'native payload limit':'native connection closed'))});
    ws.on('message',raw=>{
      try{const m=JSON.parse(raw);
        if(m.method){if(m.id!==undefined){if(respondToApprovals)ws.send(JSON.stringify({id:m.id,error:{code:-32000,message:'No additional approval granted by autonomous worker'}}));stop(Error('native server request'))}else for(const listener of listeners)listener(m);return}
        const p=pending.get(m.id);if(!p)return;
        pending.delete(m.id);clearTimeout(p.timer);
        if(m.error){
          const error=Error('native request rejected');
          if(p.resumeThread&&m.error.code===-32600&&m.error.message===`thread ${p.resumeThread} already has an active writer`)
            error.code='native_thread_writer_busy';
          p.reject(error);
        }else p.resolve(m.result);
      }catch{stop(Error('native protocol error'))}
    });
    const rpc=(method,params)=>new Promise((resolve,reject)=>{
      if(ended||ws.readyState!==WS.OPEN)return reject(Error('native unavailable'));
      const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('native deadline exceeded'));stop()},Math.max(1,Math.min(operations.commissionRpcTimeoutMs,deadline-Date.now())));
      const resumeThread=method==='thread/resume'?params?.threadId:null;
      pending.set(id,{resolve,reject,timer,resumeThread});ws.send(JSON.stringify({id,method,params}));
    });
    try{
      await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);ws.once('close',()=>reject(Error('native closed')))});
      const initial=await rpc('initialize',{clientInfo:{name:'estate-member-work',version:'1.0.0'},capabilities:{experimentalApi:true}});
      if(initial.codexHome!==home)throw Error('native home mismatch');
      ws.send(JSON.stringify({method:'initialized'}));
      return await fn(rpc,notifications);
    }finally{clearTimeout(timer);stop()}
  };
}
const validRoots=async p=>{
  if(!p||!projectId(p.id)||!Array.isArray(p.roots)||!p.roots.length||p.roots.length>32)throw Error('project unavailable');
  const roots=p.roots.map(r=>r.path);
  if(new Set(roots).size!==roots.length)throw Error('duplicate project roots');
  for(const root of roots)if(typeof root!=='string'||!isAbsolute(root)||root==='/'||await realpath(root)!==root||!(await stat(root)).isDirectory())throw Error('noncanonical project root');
  return roots;
};
// Resolve the shared repository identity only inside the accepting member's
// own registered native catalogue. Never search another member's home.
export const canonicalProjectRef=ref=>typeof ref==='string'&&/^taskgraph:[A-Za-z0-9][A-Za-z0-9_.-]{0,117}$/.test(ref);
export async function readProjectKey(root){
  const manifest=join(root,'.taskgraph/project.json');
  try{
    if(await realpath(manifest)!==manifest)throw Error('noncanonical manifest');
    const data=JSON.parse(await readFile(manifest,'utf8'));
    return data.project?.id??null;
  }catch(e){if(e.code==='ENOENT')return null;throw e}
}
export async function resolveNativeProject(rpc,ref,{resolveRoots=validRoots,readKey=readProjectKey}={}){
  if(!canonicalProjectRef(ref)){
    const project=(await rpc('project/read',{projectId:ref})).project;
    if(project?.id!==ref)throw Error('project mismatch');
    return {project,roots:await resolveRoots(project)};
  }
  const key=ref.slice('taskgraph:'.length),matches=new Set();
  for(const candidate of await listNativeProjects(rpc)){
      if(!projectId(candidate?.id)||!candidate.roots?.length)continue;
      // A missing checkout is not a candidate. Unreadable or malformed
      // manifests make the catalogue ambiguous, not a licence to guess.
      let roots;
      try{roots=await resolveRoots(candidate)}catch(e){if(e.code==='ENOENT')continue;throw e}
      if(await readKey(roots[0])===key)matches.add(candidate.id);
  }
  if(matches.size!==1)throw Error(matches.size>1?'canonical_project_ambiguous':'canonical_project_unavailable');
  const id=[...matches][0],project=(await rpc('project/read',{projectId:id})).project;
  if(project?.id!==id)throw Error('project mismatch');
  const roots=await resolveRoots(project);
  if(await readKey(roots[0])!==key)throw Error('canonical project changed');
  return {project,roots};
}
// turn/start sets clientUserMessageId. The native history projection places
// it on the initiating userMessage, not on the turn. A later steer must
// never establish commission provenance or resolve an uncertain submission.
export function matchesCommission(turn,requestId){
  if(!uuid.test(requestId??'')||!Array.isArray(turn?.items))return false;
  const messages=turn.items.filter(item=>item?.type==='userMessage');
  return messages[0]?.clientId===requestId &&
    !messages.slice(1).some(item=>item.clientId===requestId);
}

export async function visibleModels(rpc){
  const models=[], seen=new Set();
  let cursor;
  do {
    const page=await rpc('model/list',{includeHidden:false,...(cursor?{cursor}:{})});
    for(const m of page.data){
      if(!m.hidden)models.push({model:m.model,name:m.displayName,specialty:m.modelSpecialty,
        efforts:m.supportedReasoningEfforts.map(e=>e.reasoningEffort),defaultEffort:m.defaultReasoningEffort});
    }
    cursor=page.nextCursor;
    if(cursor&&seen.has(cursor))throw Error('repeated model cursor');
    seen.add(cursor);
  }while(cursor);
  return models;
}

export function createNativeWorker({withRpc=openOwnRpc(),resolveRoots=validRoots,expectedOwner=null,expectedProject=null,readTaskGraph=inspectTaskGraph,readKey=readProjectKey,now=Date.now,nativePermissionProfile=defaultNativeExecutionProfile,readGoalTrace=readNativeGoalTrace,federation=null,onTurnCompleted}={}) {
  const resolveProject=(rpc,ref,options={})=>federation?federation.resolve(rpc,ref,{...options,resolveNative:()=>resolveNativeProject(rpc,ref,{resolveRoots,readKey})}):resolveNativeProject(rpc,ref,{resolveRoots,readKey});
  return Object.freeze({
    async capabilities(){
      const [models,tools]=await Promise.all([withRpc(visibleModels),hostTools()]);
      return {models,hostTools:tools.map(t=>t.name),nativePermissionProfile};
    },
    async listProjects(){
      try{return await withRpc(async rpc=>{
        if(federation)return federation.list(rpc);
        const projects=await listNativeProjects(rpc);
        return {projects:projects.map(p=>({projectId:p.id,name:p.name,rootCount:p.roots?.length??0})),more:false};
      })}catch(error){
        if(!federation)throw error;
        return {projects:await federation.available(),more:false,nativeProjects:'unavailable'};
      }
    },
    async readProjectContext({projectId:project,rootIndex,path}){
      let resolved;
      try{resolved=await withRpc(rpc=>resolveProject(rpc,project))}
      catch(error){
        if(!federation||!isRepositoryRef(project)&&!canonicalProjectRef(project))throw error;
        // Repository instructions use native Unix authority even before the
        // account's App Server is available. Execution still requires it.
        if(error.message==='canonical_project_ambiguous')throw error;
        resolved=await federation.preview(project);
      }
      const {project:selected,roots}=resolved;
      if(rootIndex===undefined&&roots.length!==1)return {contextOutcome:'context_unavailable',reason:'select_project_root',rootCount:roots.length,instructions:[]};
      const index=rootIndex??0;
      if(!Number.isSafeInteger(index)||index<0||index>=roots.length)throw Error('invalid root selection');
      const root=roots[index];
      const context=await readNativeContext({root,target:path===undefined?root:join(root,path),authority:'atlas-codex-project'});
      return {...context,projectId:project,nativeProjectId:selected.available?null:selected.id,rootIndex:index,root};
    },
    async observeBinding(project){
      return withRpc(async rpc=>{
        const account=await rpc('account/read',{refreshToken:false});
        const usage=await rpc('account/rateLimits/read',{excludeResetCreditDetails:true});
        const ownerFingerprint=accountFingerprint(account,usage);
        if(!ownerFingerprint)return null;
        const {project:p,roots}=await resolveProject(rpc,project,{register:true});
        return {ownerFingerprint,projectFingerprint:hash(JSON.stringify({projectId:p.id,roots})),status:usageState(usage).status};
      });
    },
    async execute({receipt:r,brief,persist,checkAuthority}){
      return withRpc(async (rpc,notifications)=>{
        const observe=async threadId=>{
          const account=await rpc('account/read',{refreshToken:false});
          const usage=await rpc('account/rateLimits/read',{...(threadId?{threadId}:{}),excludeResetCreditDetails:true});
          return {identity:accountFingerprint(account,usage),status:usageState(usage).status};
        };
        let first;
        try{first=await observe();}catch{await persist('pending',{pendingReason:'usage_unknown',workerEvidence:r.workerEvidence});return}
        const retained=r.workerEvidence?.ownerFingerprint??r.accountFingerprint??null;
        if(!first.identity){await persist('pending',{pendingReason:'usage_unknown',workerEvidence:r.workerEvidence});return}
        if((expectedOwner!==null&&expectedOwner!==first.identity)||(retained!==null&&retained!==first.identity)){if(r.continuation)await persist('pending',{pendingReason:'account_mismatch'});else await persist('account_mismatch');return}
        if(first.status==='unknown'){await persist('pending',{pendingReason:'usage_unknown',workerEvidence:r.workerEvidence});return}
        if(!['ordinary_allowed','ordinary_blocked'].includes(first.status)){await persist(first.status);return}
        let project,roots;
        try{({project,roots}=await resolveProject(rpc,r.projectId,{register:!r.workerEvidence?.nativeProjectId}));}
        catch(e){
          if(!canonicalProjectRef(r.projectId)&&!isRepositoryRef(r.projectId))throw e;
          // Record the accepted request before native execution is possible.
          // Preserve an earlier owner/project binding if this is a resume.
          await persist('pending',{pendingReason:'native_project_unavailable',workerEvidence:r.workerEvidence??{ownerFingerprint:first.identity,provider:'chatgpt',accountObservedAt:now()}});
          return;
        }
        if(canonicalProjectRef(r.projectId)&&r.taskgraph&&r.taskgraph.projectId!==r.projectId.slice('taskgraph:'.length)){await persist('effective_scope_mismatch');return;}
        const projectFingerprint=hash(JSON.stringify({projectId:project.id,roots}));
        if((expectedProject!==null&&expectedProject!==projectFingerprint)||(r.workerEvidence?.projectFingerprint&&r.workerEvidence.projectFingerprint!==projectFingerprint)){await persist('effective_scope_mismatch');return}
        const requested=r.selection;
        if(requested){
          const models=await visibleModels(rpc);
          if(!models.some(m=>m.model===requested.model&&m.efforts.includes(requested.effort))){
            await persist('unsupported_model_selection');return;
          }
        }
        const settings=requested?{model:requested.model,config:{model_reasoning_effort:requested.effort}}:{};
        const mode=r.executionMode??'review';
        // The host member's native execution profile is independent of
        // assignment intent. Old receipts retain the effective profile they
        // originally selected; newly commissioned work records this profile.
        const permission=r.nativePermissionProfile??nativePermissionProfile;
        const hostAccess=permission===':danger-full-access';
        const approvals=nativeApprovalSettings(permission);
        if(!nativeExecutionProfiles.includes(permission)||hostAccess&&nativePermissionProfile!==permission){
          await persist('effective_scope_mismatch');return;
        }
        const workerEvidence={ownerFingerprint:first.identity,projectFingerprint,nativeProjectId:project.id,provider:'chatgpt',accountObservedAt:now()};
        const graphCheck=onVerified=>r.taskgraph?readTaskGraph(roots[0],r.taskgraph,onVerified):Promise.resolve('ready');
        await checkAuthority();
        const graph=await graphCheck();
        if(graph==='taskgraph_revision_changed'){await persist(graph,{workerEvidence});return}
        if(graph!=='ready'){await persist('pending',{pendingReason:graph,workerEvidence});return}
        const graphEvidence=r.taskgraph?{taskgraphVerifiedAt:now()}:{};
        // Pending is possible only before native creation and with a known,
        // pinned owner and project. Resumption checks the same binding again.
        if(first.status==='ordinary_blocked'){await persist('pending',{pendingReason:first.status,workerEvidence,...graphEvidence});return}
        let t,threadId;
        const previousTurn=async()=>{
          const {thread}=await rpc('thread/read',{threadId:r.continuation.threadId,includeTurns:false});
          if(thread?.id!==r.continuation.threadId||thread.projectId!==project.id)return 'native_thread_binding_mismatch';
          if(thread.status?.type==='active')return 'native_thread_busy';
          const page=await rpc('thread/turns/list',{threadId:thread.id,limit:1,sortDirection:'desc'});
          const latest=page?.data?.[0];
          if(latest?.id!==r.continuation.turnId)return 'native_thread_advanced';
          if(!['completed','failed','interrupted','cancelled'].includes(latest.status))return 'native_thread_busy';
          if(r.continuation.goalBinding){
            const {goal}=await rpc('thread/goal/get',{threadId:thread.id});
            if(goal?.status!=='complete'||!matchingGoal(goal,r.continuation.goalBinding,thread.id))return 'native_goal_predecessor_changed';
          }
          return 'ready';
        };
        if(r.continuation){
          // Loading an existing thread is not a new inference submission.
          // Keep the child pending until its predecessor is terminal and
          // still the latest native turn. No fork, new thread or owner switch.
          let state;
          try{state=await previousTurn()}catch{state='native_thread_unavailable'}
          if(state!=='ready'){await persist('pending',{pendingReason:state,workerEvidence,...graphEvidence});return;}
          await checkAuthority();
          try{t=await rpc('thread/resume',{...settings,threadId:r.continuation.threadId,cwd:roots[0],runtimeWorkspaceRoots:roots,permissions:permission,...approvals,excludeTurns:true});}
          catch(error){await persist('pending',{pendingReason:error.code==='native_thread_writer_busy'?error.code:'native_thread_unavailable',workerEvidence,...graphEvidence});return;}
          threadId=t?.thread?.id;
          if(threadId!==r.continuation.threadId){await persist('effective_scope_mismatch');return;}
        }else{
          await persist('creating',{workerEvidence,...graphEvidence});
          await checkAuthority();
          t=await rpc('thread/start',{...settings,projectId:project.id,cwd:roots[0],runtimeWorkspaceRoots:roots,permissions:permission,...approvals,ephemeral:false});
          if(!uuid.test(t?.thread?.id??''))throw Error('native thread unavailable');
          threadId=t.thread.id;
          await persist('thread_created',{threadId});
        }
        const sameNativeProject=v=>v?.thread?.id===threadId&&v.thread.projectId===project.id&&v.cwd===roots[0]&&v.modelProvider==='openai'&&JSON.stringify(v.runtimeWorkspaceRoots)===JSON.stringify(roots);
        const sameNativeProfile=v=>v.activePermissionProfile?.id===permission&&v.approvalPolicy===approvals.approvalPolicy&&v.approvalsReviewer===approvals.approvalsReviewer&&v.sandbox?.type===(hostAccess?'dangerFullAccess':permission===':workspace'?'workspaceWrite':'readOnly')&&(hostAccess||v.sandbox?.networkAccess===false)&&
          (permission!==':workspace'||(Array.isArray(v.sandbox.writableRoots)&&v.sandbox.writableRoots.every(root=>typeof root==='string'&&roots.some(projectRoot=>root===projectRoot||root.startsWith(projectRoot+'/')))));
        // Resume attaches to an already-loaded thread; its saved settings
        // may win over resume parameters. Apply the current authorised
        // member profile through the actual native settings API, not by
        // ignoring the mismatch or abandoning the existing checkout/thread.
        if(r.continuation&&sameNativeProject(t)&&!sameNativeProfile(t)){
          try{
            if(await previousTurn()!=='ready'||(await rpc('thread/goal/get',{threadId})).goal?.status==='active'||(await observe(threadId)).identity!==first.identity)throw Error('thread changed');
            await checkAuthority();
            await rpc('thread/settings/update',{threadId,permissions:permission,...approvals});
            t=await rpc('thread/resume',{...settings,threadId,cwd:roots[0],runtimeWorkspaceRoots:roots,permissions:permission,...approvals,excludeTurns:true});
          }catch{await persist('effective_scope_mismatch',{workerEvidence});return;}
        }
        if(!sameNativeProject(t)||!sameNativeProfile(t)){
          await persist('effective_scope_mismatch',{workerEvidence});return;
        }
        if(typeof t.model==='string')workerEvidence.effectiveModel={model:t.model,effort:t.reasoningEffort??null};
        if(requested&&(t.model!==requested.model||t.reasoningEffort!==requested.effort)){
          await persist('effective_model_mismatch',{workerEvidence});return;
        }
        const current=await observe(threadId);
        if(current.identity!==first.identity){if(r.continuation)await persist('pending',{pendingReason:'account_mismatch',workerEvidence,...graphEvidence});else await persist('account_mismatch');return}
        if(current.status!=='ordinary_allowed'){if(r.continuation&&['unknown','ordinary_blocked'].includes(current.status))await persist('pending',{pendingReason:current.status==='unknown'?'usage_unknown':current.status,workerEvidence,...graphEvidence});else if(current.status==='unknown')await persist('reconciliation_required',{workerEvidence,...graphEvidence});else await persist(current.status);return}
        await checkAuthority();
        // Re-read after native thread creation. A changed task is not a
        // licence to submit the old brief; retain the original thread receipt.
        let taskPath;
        if(await graphCheck(path=>{taskPath=path})!=='ready'){if(r.continuation)await persist('taskgraph_revision_changed',{workerEvidence,...graphEvidence});else await persist('reconciliation_required');return}
        if(r.continuation){
          const state=await previousTurn().catch(()=> 'native_thread_unavailable');
          if(state!=='ready'){await persist('pending',{pendingReason:state,workerEvidence,...graphEvidence});return;}
        }
        const prompt=await workerContext({mode,roots,taskPath,nativePermissionProfile:permission,taskgraph:r.taskgraph,continuation:r.continuation,brief});
        let goalBinding;
        if(r.nativeGoal){
          const existing=(await rpc('thread/goal/get',{threadId})).goal;
          // A previously unrelated native Goal is never replaced. A follow-up
          // to a verified completed Goal can explicitly start a new objective.
          if(existing&&!(r.continuation?.goalBinding&&existing.status==='complete'&&matchingGoal(existing,r.continuation.goalBinding,threadId))){
            await persist('effective_scope_mismatch',{threadId});return;
          }
          const objective=assignmentGoalObjective(r.requestId,brief);
          goalBinding={objectiveDigest:goalDigest(objective),createdAt:null};
          await persist('submitting',{threadId,goalBinding,workerEvidence});
          await checkAuthority();
          if(existing){
            const cleared=await rpc('thread/goal/clear',{threadId,origin:'user'});
            if(cleared?.cleared!==true)throw Error('previous goal not cleared');
          }
          const prepared=(await rpc('thread/goal/set',{threadId,origin:'user',objective,status:'paused'})).goal;
          if(!matchingGoal(prepared,goalBinding,threadId)||prepared.status!=='paused')throw Error('native goal not prepared');
          goalBinding={...goalBinding,createdAt:prepared.createdAt};
          await persist('submitting',{threadId,goalBinding});
        }else await persist('submitting',{threadId,workerEvidence});
        await checkAuthority();
        if(onTurnCompleted&&r.binding?.id==='member-own')notifications?.listen(frame=>{
          if(frame.method==='turn/completed'&&frame.params?.threadId===threadId){
            void Promise.resolve().then(()=>onTurnCompleted(frame)).catch(()=>{});
          }
        });
        const turn=await rpc('turn/start',{...requested,threadId,clientUserMessageId:r.requestId,input:[{type:'text',text:prompt}]});
        if(typeof turn?.turn?.id!=='string'||!turn.turn.id)throw Error('native turn unavailable');
        // Persist the initial turn before activating the native Goal. A
        // lost activation reply is reconciled by readback, never replayed.
        await persist('accepted',{turnId:turn.turn.id});
        if(goalBinding){
          await checkAuthority();
          const retainedGoal=(await rpc('thread/goal/get',{threadId})).goal;
          if(!matchingGoal(retainedGoal,goalBinding,threadId))throw Error('native goal changed');
          if(retainedGoal.status==='paused'){
            const observed=await observe(threadId);
            if(observed.identity!==first.identity||observed.status!=='ordinary_allowed')return;
            const active=(await rpc('thread/goal/set',{threadId,origin:'user',status:'active'})).goal;
            if(!matchingGoal(active,goalBinding,threadId))throw Error('native goal activation unconfirmed');
          }
        }
        // Presentation follows durable acceptance and Goal activation. A failed
        // metadata write must never change dispatch or cause a second turn.
        if(!r.continuation&&!t.thread.name&&t.model){
          try{
            const {thread}=await rpc('thread/read',{threadId,includeTurns:false});
            if(thread?.id!==threadId||thread.projectId!==project.id||thread.name)return;
            const label=r.assignmentTitle??r.taskgraph?.taskId.split('/').at(-1).replace(/[-_]+/g,' ')
              ??((mode==='implement'?'Implementation':'Review')+' '+r.requestId.slice(0,8));
            const model=[t.model,t.reasoningEffort].filter(Boolean).join(' ');
            const name=['Work',project.name?.trim()||basename(roots[0]),model,label].join(' · ');
            await checkAuthority();
            await rpc('thread/name/set',{threadId,name});
          }catch{ /* Optional metadata. Never retry against a later user name. */ }
        }
      });
    },
    async resumeGoal({receipt:r,checkAuthority}){
      return withRpc(async rpc=>{
        const observe=async threadId=>{
          const a=await rpc('account/read',{refreshToken:false});
          const u=await rpc('account/rateLimits/read',{...(threadId?{threadId}:{}),excludeResetCreditDetails:true});
          return {owner:accountFingerprint(a,u),status:usageState(u).status};
        };
        const owner=r.workerEvidence?.ownerFingerprint;
        const first=await observe();
        if(!owner||first.owner!==owner||expectedOwner!==null&&expectedOwner!==owner)return {status:'account_mismatch'};
        if(first.status!=='ordinary_allowed')return {status:'blocked',reason:first.status};
        const {project,roots}=await resolveProject(rpc,r.projectId);
        if(project.id!==r.workerEvidence.nativeProjectId||hash(JSON.stringify({projectId:project.id,roots}))!==r.workerEvidence.projectFingerprint)return {status:'effective_scope_mismatch'};
        if(r.taskgraph&&await readTaskGraph(roots[0],r.taskgraph)!=='ready')return {status:'blocked',reason:'taskgraph_revision_changed'};
        const {thread}=await rpc('thread/read',{threadId:r.threadId,includeTurns:false});
        if(thread?.id!==r.threadId||thread.projectId!==project.id)return {status:'effective_scope_mismatch'};
        const goal=(await rpc('thread/goal/get',{threadId:r.threadId})).goal;
        if(!matchingGoal(goal,r.goalBinding,r.threadId))return {status:'reconciliation_required'};
        if(goal.status==='active'||goal.status==='complete')return {status:'accepted',goalStatus:goal.status};
        const trace=thread.path?await readGoalTrace({path:thread.path,threadId:r.threadId,turnId:r.turnId,requestId:r.requestId,ownerFingerprint:owner,binding:r.goalBinding}):null;
        const latest=(await rpc('thread/turns/list',{threadId:r.threadId,limit:1,sortDirection:'desc',itemsView:'summary'})).data?.[0];
        if(!trace||trace.conflict||trace.completion||latest?.id!==trace.turnIds.at(-1))return {status:'reconciliation_required'};
        if(!['paused','blocked','usageLimited'].includes(goal.status))return {status:'blocked',reason:'native_goal_'+goal.status};
        // Reattach the same native thread if needed; never create a replacement.
        if(thread.status?.type==='active')return {status:'blocked',reason:'native_thread_busy'};
        await checkAuthority();
        let attached;
        try{attached=await rpc('thread/resume',{threadId:r.threadId,excludeTurns:true});}
        catch(error){
          if(error.code==='native_thread_writer_busy')return {status:'blocked',reason:error.code};
          throw error;
        }
        if(attached?.thread?.id!==r.threadId||attached.thread.projectId!==project.id||attached.activePermissionProfile?.id!==r.nativePermissionProfile)return {status:'effective_scope_mismatch'};
        const next=await observe(r.threadId);
        if(next.owner!==owner||next.status!=='ordinary_allowed')return {status:'blocked',reason:next.owner!==owner?'account_mismatch':next.status};
        const current=(await rpc('thread/goal/get',{threadId:r.threadId})).goal;
        if(!matchingGoal(current,r.goalBinding,r.threadId)||current.status!==goal.status)return {status:'reconciliation_required'};
        await checkAuthority();
        const active=(await rpc('thread/goal/set',{threadId:r.threadId,origin:'user',status:'active'})).goal;
        return matchingGoal(active,r.goalBinding,r.threadId)?{status:'accepted',goalStatus:active.status}:{status:'reconciliation_required'};
      });
    },
    async result({receipt:r,checkAuthority,reportTurnId}){
      return withRpc(async rpc=>{
        // Cold/unloaded native threads retain durable history but cannot
        // answer thread-scoped rate-limit RPCs. This is a read, not admission.
        // Compare the current native login with the owner attested at dispatch.
        const identity=async()=>{const a=await rpc('account/read',{refreshToken:false});const u=await rpc('account/rateLimits/read',{excludeResetCreditDetails:true});return accountFingerprint(a,u)};
        const mismatch={turnStatus:'account_mismatch',output:''};
        const retainedOwner=r.workerEvidence?.ownerFingerprint??r.accountFingerprint;
        if(!retainedOwner||(expectedOwner!==null&&expectedOwner!==retainedOwner)||await identity()!==retainedOwner)return mismatch;
        const {thread}=await rpc('thread/read',{threadId:r.threadId,includeTurns:false});
        if(thread?.id!==r.threadId||thread.projectId!==(r.workerEvidence?.nativeProjectId??r.projectId))return {turnStatus:'unknown',output:'',readback:'thread_binding_unavailable'};
        // Preserve owner verification on active threads. Never require a
        // loaded thread or provider capacity just to read historical results.
        if(thread.status?.type==='active'){
          const a=await rpc('account/read',{refreshToken:false});const u=await rpc('account/rateLimits/read',{threadId:r.threadId,excludeResetCreditDetails:true});
          if(accountFingerprint(a,u)!==retainedOwner)return mismatch;
        }
        let cursor,turn=null,complete=false;const cursors=new Set();
        for(let page=0;page<100;page++){
          const list=await rpc('thread/turns/list',{threadId:r.threadId,limit:10,itemsView:'full',...(cursor?{cursor}:{})});
          if(!Array.isArray(list?.data))return {turnStatus:'unknown',output:'',readback:'history_unavailable'};
          for(const item of list.data){
            if(r.turnId?item.id===r.turnId:matchesCommission(item,r.requestId)){
              if(turn&&!r.turnId)return {turnStatus:'unknown',output:'',readback:'ambiguous_client_turn'};
              turn=item;
            }
          }
          if(r.turnId&&turn){complete=true;break}
          if(!list.nextCursor){complete=true;break}
          if(typeof list.nextCursor!=='string'||cursors.has(list.nextCursor))break;
          cursors.add(list.nextCursor);cursor=list.nextCursor;
        }
        await checkAuthority();
        if(await identity()!==retainedOwner)return mismatch;
        if(!complete||!turn?.id)return {turnStatus:'unknown',output:'',readback:complete?'turn_not_observed':'history_incomplete'};
        const anchorTurn=turn;
        if(reportTurnId!==undefined){
          if(!uuid.test(reportTurnId??'')||!matchesCommission(anchorTurn,r.requestId))return null;
          if(reportTurnId!==anchorTurn.id){
            const trace=r.nativeGoal&&r.goalBinding&&thread.path
              ?await readNativeGoalTrace({path:thread.path,threadId:r.threadId,turnId:anchorTurn.id,requestId:r.requestId,ownerFingerprint:retainedOwner,binding:r.goalBinding}):null;
            if(!trace||trace.conflict||trace.turnIds[0]!==anchorTurn.id||!trace.turnIds.includes(reportTurnId))return null;
            let next;
            const visited=new Set();
            turn=null;
            do{
              const page=await rpc('thread/turns/list',{threadId:r.threadId,limit:10,itemsView:'full',sortDirection:'desc',...(next?{cursor:next}:{})});
              if(!Array.isArray(page?.data))break;
              turn=page.data.find(t=>t.id===reportTurnId);
              if(turn||!page.nextCursor||visited.has(page.nextCursor))break;
              next=page.nextCursor;visited.add(next);
            }while(true);
          }
          if(turn?.id!==reportTurnId)return null;
          await checkAuthority();
          if(await identity()!==retainedOwner)return mismatch;
          const last=turn.items?.findLast(item=>item.type==='agentMessage'&&(item.phase==null||item.phase==='final_answer')&&typeof item.text==='string');
          return {threadId:r.threadId,turnId:turn.id,turnStatus:turn.status,readback:'native_history_verified',lastAssistantMessage:last?.text};
        }
        let goalObservation=null,goalTurns=null;
        if(r.nativeGoal){
          const native=(await rpc('thread/goal/get',{threadId:r.threadId})).goal;
          const trace=thread.path&&r.goalBinding?await readGoalTrace({path:thread.path,threadId:r.threadId,turnId:anchorTurn.id,requestId:r.requestId,ownerFingerprint:retainedOwner,binding:r.goalBinding}):null;
          const currentGoal=matchingGoal(native,r.goalBinding,r.threadId)?goalMetrics(native):null;
          const goal=trace?.completion?(currentGoal?.status==='complete'?currentGoal:trace.completion.goal):currentGoal;
          const unavailable=(reason)=>({turnId:anchorTurn.id,turnStatus:'unknown',nativeTurnStatus:anchorTurn.status??'unknown',readback:'native_history_verified',goalStatus:goal?.status??'unknown',assignmentStatus:'reconciliation_required',goalReason:reason,output:''});
          if(!goal||trace?.conflict)return unavailable('native_goal_binding_changed');
          if(!trace&&goal.status==='complete')return unavailable('native_goal_completion_unattributed');
          const ids=trace?.turnIds??[anchorTurn.id];
          const latestId=trace?.completion?.turnId??ids.at(-1);
          if(latestId!==anchorTurn.id){
            let next,found=null;const visited=new Set();
            do{
              const page=await rpc('thread/turns/list',{threadId:r.threadId,limit:10,itemsView:'full',sortDirection:'desc',...(next?{cursor:next}:{})});
              if(!Array.isArray(page?.data))break;
              found=page.data.find(t=>t.id===latestId);
              if(found||!page.nextCursor||visited.has(page.nextCursor))break;
              next=page.nextCursor;visited.add(next);
            }while(true);
            if(!found)return unavailable('native_goal_turn_unavailable');
            turn=found;
          }
          // Code Mode can wrap the native Goal tool in a custom tool result.
          // The model can print arbitrary output there. Instead, correlate
          // the current durable native Goal update with the exact latest
          // terminal turn in the owner-validated Goal lineage.
          let completionTurnId=trace?.completion?.turnId;
          if(!completionTurnId&&currentGoal?.status==='complete'&&matchesCommission(anchorTurn,r.requestId)&&
             trace?.turnIds[0]===anchorTurn.id&&trace.turnIds.at(-1)===turn.id&&turn.status==='completed'&&
             [currentGoal.updatedAt,turn.startedAt,turn.completedAt].every(Number.isSafeInteger)&&
             turn.startedAt<=currentGoal.updatedAt&&currentGoal.updatedAt<=turn.completedAt){
            const {goal:latestGoal}=await rpc('thread/goal/get',{threadId:r.threadId});
            if(!matchingGoal(latestGoal,r.goalBinding,r.threadId)||latestGoal.status!=='complete'||
               latestGoal.updatedAt!==currentGoal.updatedAt)return unavailable('native_goal_binding_changed');
            completionTurnId=turn.id;
          }
          const delivered=goal.status==='complete'&&completionTurnId===turn.id&&turn.status==='completed';
          const assignmentStatus=delivered?'complete':goal.status==='active'||goal.status==='complete'&&turn.status==='inProgress'?'running':goal.status==='complete'?'reconciliation_required':'blocked';
          goalObservation={goalStatus:goal.status,assignmentStatus,goalTelemetry:goal,latestTurnId:turn.id,nativeTurnStatus:turn.status??'unknown',goalTurnIds:ids,...(delivered?{completionTurnId:turn.id}:{}),...(assignmentStatus==='blocked'?{goalReason:'native_goal_'+goal.status}:assignmentStatus==='reconciliation_required'?{goalReason:'native_goal_completion_unverified'}:{})};
          // Compatibility turnStatus is the assignment result boundary for
          // Goal requests. The actual observed turn status is retained above.
          goalTurns=delivered?'completed':assignmentStatus==='running'?'inProgress':'unknown';
          await checkAuthority();
          if(await identity()!==retainedOwner)return mismatch;
        }
        const code=turn.error?.codexErrorInfo;
        const failureCode=typeof code==='string'&&['usageLimitExceeded','sessionBudgetExceeded','apiKeySpendLimitExceeded','projectSpendLimitExceeded','organizationSpendLimitExceeded','gatewaySpendLimitExceeded','rateLimitExceeded'].includes(code)?code:null;
        const items=Array.isArray(turn.items)?turn.items:[];
        const commands=items.filter(i=>i.type==='commandExecution');
        const executionEvidence={commandCount:commands.length,successfulCommands:commands.filter(i=>i.exitCode===0).length,failedCommands:commands.filter(i=>Number.isInteger(i.exitCode)&&i.exitCode!==0).length,fileChangeCount:items.filter(i=>i.type==='fileChange').length};
        // Usage telemetry is best-effort readback, never an execution or
        // delivery prerequisite. Only the direct owner receives these counters.
        const usageTelemetry=r.binding?.id==='member-own'&&thread.path?await readNativeTurnUsage({path:thread.path,threadId:r.threadId,turnId:turn.id,ownerFingerprint:retainedOwner}):null;
        return {commissionMatched:matchesCommission(anchorTurn,r.requestId),turnId:anchorTurn.id,turnStatus:goalTurns??turn.status??'unknown',readback:'native_history_verified',executionEvidence,...(goalObservation??{}),...(usageTelemetry?{usageTelemetry}:{}),...(failureCode?{failureCode}:{}),output:turn.items?.filter(i=>i.type==='agentMessage'&&typeof i.text==='string').map(i=>i.text).join('\n').slice(0,64000)??''};
      });
    }
  });
}
