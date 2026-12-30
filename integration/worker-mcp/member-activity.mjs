// Use the same authenticated member broker and native private App Server.
// Never expose another member's transcript, raw reasoning or arbitrary RPC.
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {captureNativeWindow} from './native-events.mjs';
import {openOwnRpc,resolveNativeProject} from './native-worker.mjs';
import {goalMetrics,matchingGoal,readNativeGoalTrace} from './native-goal.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str=(s,n)=>typeof s==='string'&&s.length>0&&s.length<=n;
const cut=(s,n)=>typeof s==='string'?s.slice(0,n):undefined;
const owner=(a,u)=>a?.account?.type==='chatgpt'&&str(a.userId,1024)&&str(u?.accountId,1024)?createHash('sha256').update(JSON.stringify([a.userId,u.accountId])).digest('hex'):null;
const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
const fail=(status,reason)=>result({status,...(reason?{reason}:{})},true);
const selector={requestId:{type:'string',format:'uuid'},projectId:{type:'string',maxLength:128},threadId:{type:'string',format:'uuid'}};
const tool=(name,description,properties,required,readOnlyHint)=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint,destructiveHint:false,idempotentHint:readOnlyHint,openWorldHint:false}});
const definitions=[
 tool('member_activity','Read a bounded native worker transcript page under your own authenticated member identity. Use a retained requestId (optionally with matching projectId/threadId assertions), or projectId and threadId for an active native worker. Default is latest items first; use nextCursor for earlier items, refresh newest page to see live changes. Use waitMs for bounded change-following reads, optionally with a previous knownSnapshot; otherwise follow the initial page. Includes visible messages, command status and file-change paths; no private reasoning or raw tool results. Optional command output is owner-only. Set eventWaitMs for a bounded native notification window on the exact active turn, including unfinished-item replay. This is not continuous HTTP streaming.',{...selector,turnId:{type:'string',format:'uuid'},cursor:{type:'string',maxLength:4096},limit:{type:'integer',minimum:1,maximum:30},includeCommandOutput:{type:'boolean'},knownSnapshot:{type:'string',pattern:'^[a-f0-9]{64}$'},waitMs:{type:'integer',minimum:0,maximum:8000},eventWaitMs:{type:'integer',minimum:0,maximum:8000}},[],true),
 tool('member_steer','Send a coordinator message to the exact active native worker turn under your own account. Use retained requestId, or projectId and threadId for an active native worker. Obtain expectedTurnId from member_activity. No new thread, approval, execution-mode change or account switch. Inspect transcript after any ambiguous response; do not blindly retry.',{...selector,expectedTurnId:{type:'string',format:'uuid'},message:{type:'string',minLength:1,maxLength:8000},messageId:{type:'string',format:'uuid'}},['expectedTurnId','message','messageId'],false)
];
export const memberActivityNames=new Set(definitions.map(d=>d.name));
function visible(entry,includeOutput,delegated=false){
 const i=entry.item??{};
 const base={id:i.id,type:i.type,turnId:entry.turnId,startedAtMs:entry.startedAtMs??i.startedAtMs??null,completedAtMs:entry.completedAtMs??i.completedAtMs??null};
 if(delegated){
  if(i.type==='agentMessage')return {...base,text:cut(i.text,3000)};
  if(i.type==='commandExecution')return {...base,status:i.status,exitCode:i.exitCode??null};
  if(i.type==='fileChange')return {...base,status:i.status,changes:(i.changes??[]).slice(0,10).map(c=>({path:cut(c.path,500),kind:typeof c.kind==='string'?c.kind:c.kind?.type}))};
  return null;
 }
 if(i.type==='agentMessage'||i.type==='plan')return {...base,text:cut(i.text,10000)};
 if(i.type==='userMessage')return {...base,clientId:i.clientId??null,text:(i.content??[]).filter(c=>c.type==='text').map(c=>c.text??'').join('\n').slice(0,10000)};
 if(i.type==='commandExecution')return {...base,command:cut(i.command,3000),cwd:cut(i.cwd,1000),status:i.status,exitCode:i.exitCode??null,...(includeOutput?{output:cut(i.aggregatedOutput,8000)}:{})};
 if(i.type==='fileChange')return {...base,status:i.status,changes:(i.changes??[]).slice(0,30).map(c=>({path:cut(c.path,1000),kind:c.kind?.type??c.kind}))};
 // No reasoning content, tool arguments/results, images, token metadata.
 if(['reasoning','hookPrompt','functionCallOutput'].includes(i.type))return null;
 return {...base,status:i.status??null};
}
// Emit only fixed vocabulary. Native errors can include arbitrary private data.
const failureClasses=new Map([
  ['native payload limit','payload_limit'],['native connection closed','transport'],['native closed','transport'],['native unavailable','transport'],
  ['native deadline exceeded','deadline'],['Opening handshake has timed out','deadline'],
  ['native request rejected','rpc_rejected'],['native server request','server_request'],
  ['native protocol error','protocol'],['native home mismatch','identity'],
  ['owner unavailable','identity'],['owner changed','identity'],['active owner mismatch','identity'],
  ['receipt owner mismatch','receipt'],['session receipt mismatch','receipt'],['collaboration receipt mismatch','receipt'],
  ['native binding mismatch','binding'],['native transcript binding changed','binding'],['thread binding changed','binding'],
  ['native Goal binding mismatch','goal_binding'],['native transcript scope mismatch','scope'],
  ['unattested historical thread','unattested'],['denied','authority']
]);
function observationFailure(error,stage,observe){
 const errorClass=
  ['ECONNREFUSED','ECONNRESET','EPIPE','ETIMEDOUT'].includes(error?.code)?'transport':
  failureClasses.get(error?.message)??'unexpected';
 const correlationId=randomUUID(),retryable=observe&&['transport','deadline'].includes(errorClass);
 console.warn(JSON.stringify({event:'native_observation_failure',at:new Date().toISOString(),correlationId,stage,errorClass,retryable}));
 return result({status:'native_observation_unavailable',correlationId,retryable},true);
}
export function createMemberActivity({issuer,subject,memberName,store,isCurrent,withRpc=openOwnRpc({respondToApprovals:false}),resolveProject=resolveNativeProject,session=null,collaborationAuthority=null,readGoalTrace=readNativeGoalTrace}){
 const delegated=Boolean(session||collaborationAuthority);
 const allowed=c=>c?.issuer===issuer&&isCurrent()&&(collaborationAuthority?
  !c.runner&&[collaborationAuthority.sender,collaborationAuthority.recipient].includes(c.subject)&&collaborationAuthority.recipient===subject:
  Boolean(c.runner)===Boolean(session)&&c.subject===subject);
 const identity=async(rpc,threadId)=>owner(await rpc('account/read',{refreshToken:false}),await rpc('account/rateLimits/read',{excludeResetCreditDetails:true,...(threadId?{threadId}:{})}));
 async function target(c,rpc,a,mark){
  if(!allowed(c))throw Error('denied');
  const current=await identity(rpc);
  if(!current)throw Error('owner unavailable');
  let r,threadId,projectId,retainedTurn;
  if(a.requestId){
   mark('receipt');
   r=await store.read(a.requestId);
   if(!r||r.issuer!==issuer||r.subject!==subject||!uuid.test(r.threadId??'')||(r.workerEvidence?.ownerFingerprint??r.accountFingerprint)!==current)throw Error('receipt owner mismatch');
   if(session&&(r.binding?.id!=='session-'+session.id||r.binding?.revision!=='1'||r.binding?.ownerRef!==session.ownerFingerprint||r.projectId!==session.projectId||r.workerEvidence?.ownerFingerprint!==session.ownerFingerprint||r.workerEvidence?.projectFingerprint!==session.projectFingerprint||!r.turnId))throw Error('session receipt mismatch');
   if(collaborationAuthority&&(a.requestId!==collaborationAuthority.requestId||
    r.projectId!==collaborationAuthority.projectRef||r.threadId!==collaborationAuthority.threadId||
    r.turnId!==collaborationAuthority.turnId||'codex-'+current.slice(0,12)!==collaborationAuthority.accountRef||
    !r.workerEvidence?.projectFingerprint||
    !(r.binding?.id==='member-own'||r.binding?.id==='session-'+collaborationAuthority.sessionId)))throw Error('collaboration receipt mismatch');
   threadId=r.threadId;projectId=r.workerEvidence?.nativeProjectId??r.projectId;retainedTurn=r.turnId;
   // Redundant selector fields are assertions, not a second authority.
   if(a.threadId&&a.threadId!==threadId)return {selectorConflict:'threadId does not match the retained request'};
   if(a.projectId){
    mark('project');
    const selected=await resolveProject(rpc,a.projectId);
    if(selected.project.id!==projectId)return {selectorConflict:'projectId does not match the retained request'};
   }
  }else{
   mark('project');
   const selected=await resolveProject(rpc,a.projectId);projectId=selected.project.id;threadId=a.threadId;
  }
  const {thread}=await rpc('thread/read',{threadId,includeTurns:false});
  if(thread?.id!==threadId||thread.projectId!==projectId)throw Error('native binding mismatch');
  const nativeGoal=r?.nativeGoal? (await rpc('thread/goal/get',{threadId})).goal:null;
  if(r?.nativeGoal&&!matchingGoal(nativeGoal,r.goalBinding,threadId))throw Error('native Goal binding mismatch');
  if(thread.status?.type==='active'){
    if(await identity(rpc,threadId)!==current)throw Error('active owner mismatch');
  }else if(!r)throw Error('unattested historical thread');
  const latest=(await rpc('thread/turns/list',{threadId,limit:1,sortDirection:'desc',itemsView:'summary'})).data?.[0];
  // The retained turn is the assignment anchor, not a lifetime steering
  // restriction. Only native Goal-attributed successor turns can extend it.
  const lineage=new Set(retainedTurn?[retainedTurn]:[]);
  if(r?.nativeGoal&&thread.path){
   mark('goal_trace');
   const trace=await readGoalTrace({path:thread.path,threadId,turnId:retainedTurn,requestId:r.requestId??a.requestId,ownerFingerprint:current,binding:r.goalBinding});
   if(trace&&!trace.conflict&&trace.turnIds[0]===retainedTurn)for(const id of trace.turnIds)if(uuid.test(id))lineage.add(id);
  }
  if(!allowed(c)||await identity(rpc)!==current)throw Error('owner changed');
  return {thread,threadId,projectId,retainedTurn,latest,current,receipt:r,nativeGoal,lineage};
 }
 return {
  async listTools(c){return {tools:allowed(c)?definitions:[]}},
  async callTool(c,{name,arguments:a={}}={}){
   if(!allowed(c)||!memberActivityNames.has(name)||!a||typeof a!=='object'||Array.isArray(a))return fail('not_authorised');
   const observe=name==='member_activity';
   const keys=observe?['requestId','projectId','threadId','turnId','cursor','limit','includeCommandOutput','knownSnapshot','waitMs','eventWaitMs']:['requestId','projectId','threadId','expectedTurnId','message','messageId'];
   // Validate the supplied selectors independently, with an actionable
   // reason. A receipt may carry its exact project/thread as assertions.
   if(Object.keys(a).some(k=>!keys.includes(k)))return fail('invalid_request','unknown argument');
   if(a.requestId!==undefined&&!uuid.test(a.requestId??'')||a.threadId!==undefined&&!uuid.test(a.threadId??'')||a.projectId!==undefined&&!str(a.projectId,128))return fail('invalid_request','invalid requestId, threadId or projectId');
   if(delegated&&(!a.requestId||a.projectId!==undefined||a.threadId!==undefined||a.includeCommandOutput===true))return fail('invalid_request','delegated activity requires only the retained request selector');
   if(!a.requestId&&!(a.projectId&&a.threadId))return fail('invalid_request','provide requestId or both projectId and threadId');
   if(observe){
    if(a.turnId!==undefined&&!uuid.test(a.turnId??'')||a.cursor!==undefined&&!str(a.cursor,4096)||a.limit!==undefined&&(!Number.isInteger(a.limit)||a.limit<1||a.limit>30)||a.includeCommandOutput!==undefined&&typeof a.includeCommandOutput!=='boolean'||a.knownSnapshot!==undefined&&!/^[a-f0-9]{64}$/.test(a.knownSnapshot))return fail('invalid_request','invalid turn, cursor, limit, output flag or snapshot');
    if(a.waitMs!==undefined&&(!Number.isInteger(a.waitMs)||a.waitMs<0||a.waitMs>8000||a.cursor!==undefined))return fail('invalid_request','waitMs requires newest page and must be between 0 and 8000');
    if(a.eventWaitMs!==undefined&&(!Number.isInteger(a.eventWaitMs)||a.eventWaitMs<0||a.eventWaitMs>8000||a.cursor!==undefined||a.waitMs!==undefined))return fail('invalid_request','eventWaitMs requires newest page, no waitMs, and a value between 0 and 8000');
   }else if(!uuid.test(a.expectedTurnId??'')||!uuid.test(a.messageId??'')||!str(a.message,8000)||!a.message.trim())return fail('invalid_request','steer requires expectedTurnId, messageId and a nonempty message');
   let submitted=false,stage='connect';
   const mark=value=>{stage=value};
   try{return await withRpc(async (request,notifications)=>{
    const rpc=(method,params)=>{
     mark(['account/read','account/rateLimits/read','thread/read','thread/goal/get','thread/turns/list',
      'thread/items/list','turn/steer'].includes(method)?method:'native_read');
     return request(method,params);
    };
    const t=await target(c,rpc,a,mark);
    if(t.selectorConflict)return fail('invalid_request',t.selectorConflict);
    const base={threadId:t.threadId,...(t.retainedTurn?{anchorTurnId:t.retainedTurn}:{}),nativeProjectId:t.projectId,executor:{member:memberName,accountRef:'codex-'+t.current.slice(0,12)},threadStatus:t.thread.status,latestTurnId:t.latest?.id??null,latestTurnStatus:t.latest?.status??null,...(t.nativeGoal?{nativeGoal:goalMetrics(t.nativeGoal)}:{})};
    if(observe){
     const turnId=a.turnId??(t.nativeGoal&&t.lineage.has(t.latest?.id)?t.latest.id:t.retainedTurn)??t.latest?.id;
     // A receipt authorises only its own turn, not adjacent assignments.
     if(!uuid.test(turnId??'')||t.receipt&&!t.lineage.has(turnId))return fail('turn_unavailable');
     const readPage=async()=>{
      const p=await rpc('thread/items/list',{threadId:t.threadId,turnId,limit:a.limit??12,sortDirection:'desc',deferImages:true,...(a.cursor?{cursor:a.cursor}:{})});
      if(!Array.isArray(p?.data)||p.data.some(e=>e.turnId!==turnId))throw Error('native transcript scope mismatch');
      const {thread}=await rpc('thread/read',{threadId:t.threadId,includeTurns:false});
      if(thread?.id!==t.threadId||thread.projectId!==t.projectId)throw Error('native transcript binding changed');
      const latest=(await rpc('thread/turns/list',{threadId:t.threadId,limit:1,sortDirection:'desc',itemsView:'summary'})).data?.[0];
      const sharedLatest=t.receipt&&!t.lineage.has(latest?.id)?null:latest;
      const data={...base,threadStatus:thread.status,latestTurnId:sharedLatest?.id??null,latestTurnStatus:sharedLatest?.status??null,turnId,items:p.data.map(e=>visible(e,a.includeCommandOutput===true,delegated)).filter(Boolean),nextCursor:p.nextCursor??null,order:'newest_first',observation:'native_page'};
      return {...data,snapshot:createHash('sha256').update(JSON.stringify(data)).digest('hex')};
     };
     let capture;
     if(a.eventWaitMs!==undefined){
      const checkAuthority=async()=>{
       if(!allowed(c)||await identity(rpc)!==t.current)throw Error('owner changed');
       const current=(await rpc('thread/read',{threadId:t.threadId,includeTurns:false})).thread;
       if(current?.id!==t.threadId||current.projectId!==t.projectId||current.status?.type==='active'&&await identity(rpc,t.threadId)!==t.current)throw Error('thread binding changed');
      };
      mark('event_window');
      capture=await captureNativeWindow({rpc,notifications,threadId:t.threadId,turnId,projectId:t.projectId,waitMs:a.eventWaitMs,includeOutput:a.includeCommandOutput===true,delegated,visible,checkAuthority});
     }
     let page=await readPage();
     const baseline=a.knownSnapshot??(a.waitMs!==undefined?page.snapshot:undefined);
     const deadline=Date.now()+(a.waitMs??0);
     while(baseline===page.snapshot&&page.threadStatus?.type==='active'&&Date.now()+500<deadline){
      await sleep(500);
      if(!allowed(c))return fail('not_authorised');
      page=await readPage();
     }
     if(!allowed(c)||await identity(rpc)!==t.current||page.threadStatus?.type==='active'&&await identity(rpc,t.threadId)!==t.current)return fail('not_authorised');
     return result({...page,...(capture?{nativeEvents:capture.events,eventWindow:{status:capture.status,truncated:capture.truncated,requestedMs:a.eventWaitMs}}:{}),changed:baseline!==page.snapshot,observedAt:new Date().toISOString()});
    }
    if(t.nativeGoal?.status!=='active'&&t.receipt?.nativeGoal)return fail('goal_not_active');
    if(t.thread.status?.type!=='active'||t.thread.status.activeFlags?.includes('waitingOnApproval')||t.latest?.id!==a.expectedTurnId||t.latest?.status!=='inProgress'||t.receipt&&!t.lineage.has(a.expectedTurnId))return fail('turn_not_steerable');
    if(!allowed(c)||await identity(rpc,t.threadId)!==t.current)return fail('not_authorised');
    submitted=true;
    const answer=await rpc('turn/steer',{threadId:t.threadId,expectedTurnId:a.expectedTurnId,clientUserMessageId:a.messageId,input:[{type:'text',text:a.message}]});
    if(answer?.turnId!==a.expectedTurnId||!allowed(c))return fail('steer_unconfirmed');
    return result({...base,turnId:answer.turnId,messageId:a.messageId,accepted:true,deliveryStatus:'inspect_transcript'});
   })}catch(error){return submitted?fail('steer_unconfirmed'):observationFailure(error,stage,observe)}
  }
 };
}
