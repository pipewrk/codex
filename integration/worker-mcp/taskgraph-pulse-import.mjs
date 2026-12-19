// Existing Pulse CAS work API; no new endpoint, database or dashboard runtime.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {homedir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pulseBinding} from './pulse-projects.mjs';
const exec=promisify(execFile);
const origin='http://127.0.0.1:18770';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const hex=/^[a-f0-9]{64}$/;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const source='atlas-codex-taskgraph';
const workId=r=>r.publicationKey?'atlas-codex-'+r.publicationKey:source+':'+r.requestId;
function validate(r){
 const b=r?.binding;
 if(!integer(r?.sequence)||!uuid.test(r.requestId)||!pulseBinding(b)||!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(b.taskId)||r.publicationKey!==undefined&&!/^standalone:[a-f0-9]{64}$/.test(r.publicationKey)||!hex.test(b.taskRevision)||!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(b.repositoryRevision)||!['blocked','in_progress','needs_review'].includes(r.state)||!/^sha256:[a-f0-9]{64}$/.test(r.ledger?.revision??'')||!['pending','accepted','reconciliation_required','taskgraph_revision_changed','account_mismatch','effective_scope_mismatch','ordinary_blocked','spend_control_blocked','usage_unknown','unknown','unavailable','no_authorised_binding'].includes(r.nativeStatus)||!(r.turnStatus===null||['completed','failed','interrupted','cancelled','inProgress','in_progress','unknown','account_mismatch'].includes(r.turnStatus))||!Number.isFinite(Date.parse(r.verifiedAt))||!Number.isFinite(Date.parse(r.observedAt))||!Array.isArray(r.ledger.events)||r.ledger.events.length>3)throw Error('Invalid Atlas work projection');
}
export function projectWork(r,current){
 validate(r);
 const id=workId(r),b=r.binding;
 const old=current?.work;
 if(old&&(old.id!==id||old.capture?.provenance!==source||old.taskReference?.taskId!==b.taskId||old.taskReference?.revision!==b.taskRevision))throw Error('Existing work identity conflict');
 if(old&&old.capture.sourceSequence>=r.sequence)return null;
 // Publish the native ledger as an immutable artifact, not a new task or
 // acceptance receipt. Keep previously published artifacts intact.
 const artifactId='taskgraph-ledger:'+r.ledger.revision.slice(7);
 const artifact={id:artifactId,title:'TaskGraph execution evidence',type:'application/json',content:JSON.stringify({ledger:r.ledger,...(r.runReference?{runReference:r.runReference}:{})},null,2)};
 const artifacts=[...(old?.artifacts??[])];
 const prior=artifacts.find(v=>v.id===artifactId);
 if(prior&&JSON.stringify(prior)!==JSON.stringify(artifact))throw Error('Ledger artifact conflict');
 if(!prior)artifacts.push(artifact);
 const activity={id:'atlas-event:'+r.sequence,occurredAt:r.observedAt,type:'native_execution_observed',title:r.nativeStatus+(r.turnStatus?' / '+r.turnStatus:''),nativeStatus:r.nativeStatus,turnStatus:r.turnStatus};
 const activities=[...(old?.activities??[])];
 // Avoid unbounded growth for repeated observations with no state change.
 if(!activities.some(v=>v.nativeStatus===activity.nativeStatus&&v.turnStatus===activity.turnStatus)&&activities.length<200)activities.push(activity);
 return {id,state:r.state,title:'Codex attempt · '+b.taskId,projectId:b.projectId,executionId:r.requestId,
  taskReference:{projectId:b.projectId,taskId:b.taskId,revision:b.taskRevision,provenance:'native-receipt'},
  summary:'Verified TaskGraph-bound Codex execution; native completion requires human review.',
  capture:{provenance:source,transport:'atlas-ssh',sourceSequence:r.sequence,repositoryRevision:b.repositoryRevision,verifiedAt:r.verifiedAt,observedAt:r.observedAt,nativeStatus:r.nativeStatus,turnStatus:r.turnStatus,ledgerRevision:r.ledger.revision},
  activities,contributions:old?.contributions??[],artifacts};
}
async function fetchJson(url,opts){
 const response=await fetch(url,{...opts,signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Pulse HTTP '+response.status);
 return response.json();
}
export async function publishPage(page,{cursor,publish}){
 if(page?.schemaVersion!==1||!integer(page.nextCursor)||page.nextCursor<cursor||!Array.isArray(page.records)||page.records.length>100||typeof page.more!=='boolean'||page.more&&page.nextCursor===cursor)throw Error('Invalid Atlas publication page');
 let last=cursor;
 for(const r of page.records){validate(r);if(r.sequence<=last||r.sequence>page.nextCursor)throw Error('Invalid publication sequence');last=r.sequence;await publish(r)}
 return page.nextCursor;
}
export async function publishWork(r,{base=origin,get=fetchJson,put=fetchJson}={}){
 const id=workId(r);
 const current=await get(base+'/api/work?id='+encodeURIComponent(id));
 const work=projectWork(r,current);if(!work)return {replayed:true};
 const response=await put(base+'/api/work',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({work,...(current?{expectedRevision:current.revision}:{})})});
 if(response.workId!==id||typeof response.revision!=='string')throw Error('Publisher acknowledgement mismatch');
 return response;
}
async function run(){
 const cursorPath=process.argv[2];if(!cursorPath||!cursorPath.startsWith('/'))throw Error('Absolute cursor path required');
 let cursor=0;
 try{cursor=Number(await readFile(cursorPath,'utf8'));if(!integer(cursor))throw Error('Invalid saved cursor')}catch(e){if(e.code!=='ENOENT')throw e}
 await mkdir(dirname(cursorPath),{recursive:true,mode:0o700});
 let published=0;
 for(let i=0;i<10;i++){
  const {stdout}=await exec('/usr/bin/ssh',['-F',join(homedir(),'.ssh','config'),'-o','BatchMode=yes','-o','ConnectTimeout=8','-o','StrictHostKeyChecking=yes','--','atlas','sudo -n /usr/bin/node /opt/codex/worker-mcp/current/taskgraph-pulse-export.mjs '+cursor],{timeout:30000,maxBuffer:8*1024*1024});
  const page=JSON.parse(stdout);
  cursor=await publishPage(page,{cursor,publish:async r=>{await publishWork(r);published++}});
  await writeFile(cursorPath+'.next',String(cursor)+'\n',{mode:0o600});await rename(cursorPath+'.next',cursorPath);
  if(!page.more)break;
 }
 console.log(JSON.stringify({status:'ok',cursor,published}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
 try{await run()}catch(e){console.error('Atlas TaskGraph import failed; cursor retained. '+(e.code?'Code: '+e.code:'Check the Atlas export and local Pulse publisher.'));process.exitCode=1;}
}
