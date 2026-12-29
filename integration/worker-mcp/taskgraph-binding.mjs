// TaskGraph supplies task identity and readiness, not provider entitlement.
// Resolve only the primary root of the recipient's already authorised native project.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,realpath} from 'node:fs/promises';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
const exec=promisify(execFile);
const key=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const revision=/^[a-f0-9]{64}$/;
const gitRevision=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const fields=['projectId','taskId','taskRevision','repositoryRevision'];
export const taskGraphSchema={type:'object',properties:{projectId:{type:'string',maxLength:128},taskId:{type:'string',maxLength:128},taskRevision:{type:'string',pattern:revision.source},repositoryRevision:{type:'string',pattern:gitRevision.source}},required:fields,additionalProperties:false};
export const validTaskGraph=b=>b&&typeof b==='object'&&!Array.isArray(b)&&Object.keys(b).length===fields.length&&fields.every(k=>typeof b[k]==='string')&&key.test(b.projectId)&&b.taskId.length<=128&&b.taskId.split('/').length===2&&b.taskId.split('/').every(s=>key.test(s))&&revision.test(b.taskRevision)&&gitRevision.test(b.repositoryRevision);
export const canonicalTaskGraph=b=>Object.fromEntries(fields.map(k=>[k,b[k]]));
export const sameTaskGraph=(a,b)=>a==null&&b==null||validTaskGraph(a)&&validTaskGraph(b)&&fields.every(k=>a[k]===b[k]);
export const graphReasons=new Set(['taskgraph_blocked','taskgraph_revision_changed','taskgraph_unavailable']);
const inside=(root,p)=>{const rel=relative(root,p);return !!rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('../')};
export async function inspectTaskGraph(root,b,onVerified){
 if(!validTaskGraph(b))return 'taskgraph_unavailable';
 try{
  if(await realpath(root)!==root)return 'taskgraph_unavailable';
  const manifest=join(root,'.taskgraph/project.json');
  if(await realpath(manifest)!==manifest)return 'taskgraph_unavailable';
  const options={cwd:root,timeout:3500,maxBuffer:2*1024*1024,env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:process.env.HOME??root,LANG:'C.UTF-8',GIT_OPTIONAL_LOCKS:'0'}};
  const git=async()=> (await exec('/usr/bin/git',['rev-parse','--show-toplevel','HEAD'],options)).stdout.trim().split('\n');
  const [top,head]=await git();
  if(top!==root||head!==b.repositoryRevision)return 'taskgraph_revision_changed';
  const config=JSON.parse(await readFile(manifest,'utf8'));
  if(config.project?.id!==b.projectId||!config.graphs?.some(g=>g.id===b.taskId.split('/')[0]))return 'taskgraph_unavailable';
  const {stdout}=await exec('/usr/local/bin/tg',['--project-config',manifest,'inspect',b.taskId,'--format','json'],options);
  const out=JSON.parse(stdout),task=out.task;
  if(out.contractVersion!==2||task?.key!==b.taskId||!Array.isArray(out.blockers))return 'taskgraph_unavailable';
  if(task.revision!==b.taskRevision)return 'taskgraph_revision_changed';
  const path=await realpath(resolve(root,task.path));
  if(!inside(root,path)||createHash('sha256').update(await readFile(path)).digest('hex')!==b.taskRevision)return 'taskgraph_revision_changed';
  if((await git())[1]!==head)return 'taskgraph_revision_changed';
  if(out.blockers.length||!['proposed','ready','claimed','in_progress'].includes(task.status))return 'taskgraph_blocked';
  // Only the validated, project-relative location crosses into the launch prompt.
  onVerified?.(relative(root,path));
  return 'ready';
 }catch{return 'taskgraph_unavailable'}
}
// Produce TaskGraph's native evidence representation from existing receipts.
// No second persisted ledger, fabricated execution event, or lifecycle mutation.
export async function taskGraphEvidence(binding,receipt,requestId,{load=()=>import('/opt/taskgraph/current/dist/src/empirical-work/public.js'),sourceId='atlas-codex-workforce'}={}){
 if(!validTaskGraph(binding))return {status:'unbound'};
 if(!sameTaskGraph(binding,receipt?.taskgraph)||!Number.isSafeInteger(receipt?.taskgraphVerifiedAt))return {status:'unverified',taskgraph:binding};
 const {createWorkLedger,appendWorkEvents,createTaskGraphRunReference}=await load();
 const repository={projectId:binding.projectId,revision:binding.repositoryRevision};
 const completedGoal=receipt?.nativeGoal===true&&receipt.assignmentStatus==='complete'&&typeof receipt.completionTurnId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt.completionTurnId);
 const attempt={repository,taskId:binding.taskId,taskRevision:binding.taskRevision,attemptId:requestId,...(receipt?.nativeGoal===true?{nativeGoal:true,...(completedGoal?{completionTurnId:receipt.completionTurnId}:{})}:{})};
 const ref={kind:'protected-reference',value:'protected:'+(sourceId==='atlas-codex-standalone'?'codex-standalone-':'codex-workforce-')+requestId};
 const event=(kind,id,at,data)=>({schemaVersion:1,id,occurredAt:new Date(at).toISOString(),recordedAt:new Date(at).toISOString(),source:{provenance:'observed',sourceId,evidence:[ref]},kind,data});
 const events=[event('attempt.recorded',requestId+':attempt',receipt.taskgraphVerifiedAt,{attempt})];
 let runId=null;
 if(receipt.threadId&&receipt.turnId&&Number.isSafeInteger(receipt.firstTurnObservedAt)){
  runId=receipt.threadId+'/'+(completedGoal?receipt.completionTurnId:receipt.turnId);
  events.push(event('run.annotated',requestId+':run-observed',receipt.firstTurnObservedAt,{runId,operatorId:null,role:'unknown',phase:null,assignedBy:null,annotationSource:{provenance:'observed',sourceId,evidence:[ref]}}));
  events.push(event('run.bound',requestId+':run',receipt.firstTurnObservedAt,{attempt,runId}));
 }
 const ledger=await appendWorkEvents(await createWorkLedger(repository),events);
 return {status:runId?'bound':'verified',ledger,...(runId?{runReference:await createTaskGraphRunReference(ledger,{attempt,runId,evidenceIds:events.map(e=>e.id)})}:{}),nativeStatus:receipt.status,turnStatus:receipt.turnStatus??null};
}
