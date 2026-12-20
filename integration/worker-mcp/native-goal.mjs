// Native Goal identity and owner-local lifecycle evidence. A Stop hook is
// only a hint; neither a completed turn nor an uncorrelated goal is delivery.
import {createHash} from 'node:crypto';
import {open,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createInterface} from 'node:readline';
import {homedir} from 'node:os';
import {isAbsolute,join,relative} from 'node:path';
import {operations} from './operations.mjs';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const hash=v=>createHash('sha256').update(v).digest('hex');
const statuses=new Set(['active','paused','blocked','usageLimited','budgetLimited','complete']);
const within=(root,path)=>{const r=relative(root,path);return r!==''&&!r.startsWith('../')&&r!=='..'&&!isAbsolute(r)};
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;

// The full, unmodified brief always goes in the original native user turn.
// The native objective has a 4,000-character protocol limit, not a work limit.
export function assignmentGoalObjective(requestId,brief){
 const header='Commissioned assignment '+requestId+'. Own the complete outcome described in the original assignment message. Continue authorised work until the entire outcome is verified. Use native Goal completion only when the assignment is delivered; preserve and report genuine blockers.';
 const full=header+'\n\n'+brief.trim();
 return [...full].length<=4000?full:header+' The complete brief is retained in the original commissioned user turn; consult that message and the governing project instructions.';
}
export const goalDigest=hash;
export function matchingGoal(goal,binding,threadId){
 return Boolean(goal&&goal.threadId===threadId&&typeof goal.objective==='string'&&hash(goal.objective)===binding?.objectiveDigest&&
   (binding.createdAt==null||goal.createdAt===binding.createdAt)&&Number.isSafeInteger(goal.createdAt)&&statuses.has(goal.status));
}
export function goalMetrics(goal){
 return {status:goal.status,tokensUsed:count(goal.tokensUsed),timeUsedSeconds:count(goal.timeUsedSeconds),tokenBudget:goal.tokenBudget??null,createdAt:goal.createdAt,updatedAt:goal.updatedAt};
}

// The native RPC's turn rows do not expose the persisted turn trigger.
// Read only lifecycle metadata from the same owner-validated rollout,
// never forward raw content, and do not infer Goal membership from adjacency.
export async function readNativeGoalTrace({path,threadId,turnId,requestId,ownerFingerprint,binding,home=join(homedir(),'.codex'),signal=AbortSignal.timeout(operations.nativeReadTimeoutMs)}){
 if(typeof path!=='string'||!isAbsolute(path)||!uuid.test(threadId??'')||!uuid.test(turnId??'')||!uuid.test(requestId??'')||!binding)return null;
 let file,stream,lines;
 try{
  const actual=await realpath(path);
  if(!actual.endsWith('-'+threadId+'.jsonl'))return null;
  let owned=false;
  for(const name of ['sessions','archived_sessions'])try{if(within(await realpath(join(home,name)),actual))owned=true}catch{}
  if(!owned)return null;
  file=await open(actual,constants.O_RDONLY|constants.O_NOFOLLOW);
  const st=await file.stat();
  if(!st.isFile()||st.uid!==process.getuid()||st.size<=0)return null;
  stream=file.createReadStream({autoClose:false,start:0,end:st.size-1,signal});
  lines=createInterface({input:stream,crlfDelay:Infinity});
  let first=true,anchor=false,conflict=false,completion=null;
  const ids=[],seen=new Set(),completingCalls=new Map();
  for await(const line of lines){
   signal.throwIfAborted();
   if(first){
    first=false;const meta=JSON.parse(line);
    const p=meta.payload;
    if(meta.type!=='session_meta'||p?.id!==threadId||!p.creator_user_id||!p.creator_account_id||
      hash(JSON.stringify([p.creator_user_id,p.creator_account_id]))!==ownerFingerprint)return null;
    continue;
   }
   if(!(/"task_started"|"turn_started"|"thread_goal_updated"|"function_call"|"function_call_output"/.test(line)))continue;
   let event;try{event=JSON.parse(line)}catch{continue}
   const p=event.payload;
   if(!p)continue;
   if(anchor&&event.type==='response_item'){
    // Native model Goal updates emit an RPC notification but are not always
    // duplicated as rollout event messages. Correlate the actual native
    // tool call and successful structured output in the retained turn.
    if(p.type==='function_call'&&p.namespace==='goals'&&p.name==='update_goal'&&typeof p.call_id==='string'){
     try{if(JSON.parse(p.arguments).status==='complete')completingCalls.set(p.call_id,ids.at(-1))}catch{}
    }else if(p.type==='function_call_output'&&completingCalls.has(p.call_id)){
     const id=completingCalls.get(p.call_id);completingCalls.delete(p.call_id);
     try{
      const value=typeof p.output==='string'?p.output:Array.isArray(p.output)?p.output.filter(x=>x.type==='input_text'||x.type==='output_text').map(x=>x.text).join(''):null;
      const goal=JSON.parse(value).goal;
      if(id===ids.at(-1)&&matchingGoal(goal,binding,threadId)&&goal.status==='complete')completion={turnId:id,goal:goalMetrics(goal)};
     }catch{}
    }
    continue;
   }
   if(event.type!=='event_msg')continue;
   if(['task_started','turn_started'].includes(p.type)){
    const id=p.turn_id,attr=p.turn_attribution;
    if(!uuid.test(id??''))continue;
    if(id===turnId){
     if(!anchor){anchor=true;ids.push(id);seen.add(id)}
     continue;
    }
    if(!anchor||seen.has(id))continue;
    if(completion)break;
    if(attr?.turn_id!==id||attr.turn_trigger!=='goal'){conflict=true;break}
    ids.push(id);seen.add(id);
   }else if(anchor&&p.type==='thread_goal_updated'){
    // The core event is camelCase, including its nested goal; the outer
    // event variant is snake_case. Accept the native spelling only.
    if(p.threadId!==threadId)continue;
    if(!matchingGoal(p.goal,binding,threadId)){if(!completion)conflict=true;break}
    if(p.goal.status==='complete'){
     if(!seen.has(p.turnId)){if(!completion)conflict=true;break}
     completion={turnId:p.turnId,goal:goalMetrics(p.goal)};
    }
   }
  }
  return anchor?{turnIds:ids,conflict,completion}:null;
 }catch{return null}finally{lines?.close();stream?.destroy();await file?.close().catch(()=>{})}
}
