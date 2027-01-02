// Capture-only native hook fixture / receiving adapter seam.
// A hint is a reason to reconcile the exact native receipt, never a result,
// permission, task transition or provider-neutral ledger event.
import {createHash,randomUUID} from 'node:crypto';
import {open,link,unlink,lstat,realpath,readdir} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const types=new Set(['Stop','Interrupt']);
const observationTypes=new Set(['Completion','History']);
const terminal=new Set(['completed','failed','interrupted','cancelled']);
export function nativeHookHint(payload,now=Date.now,{observed=false}={}){
 if(!(types.has(payload?.hook_event_name)||observed&&observationTypes.has(payload?.hook_event_name))||typeof payload.session_id!=='string'||!uuid.test(payload.session_id)||typeof payload.turn_id!=='string'||!uuid.test(payload.turn_id))return null;
 const threadId=payload.session_id.toLowerCase(),turnId=payload.turn_id.toLowerCase(),boundary=payload.hook_event_name;
 const id=createHash('sha256').update(JSON.stringify(['codex-app-server-hook-hint-v1',threadId,turnId,boundary])).digest('hex');
 return {schemaVersion:1,id,source:'codex-native-hook',boundary,threadId,turnId,observedAt:now()};
}
export async function appendNativeHookHint(directory,payload,{maxEntries=4096,now=Date.now,trackedOnly=false,observed=false}={}){
 const hint=nativeHookHint(payload,now,{observed});
 if(!hint)return {status:'ignored'};
 // The enrolment must pre-create a private directory under its own identity.
 // No payload-supplied file paths or raw native content are ever persisted.
 if(!isAbsolute(directory)||await realpath(directory)!==directory)throw Error('invalid capture directory');
 const stat=await lstat(directory);
 if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)throw Error('private capture directory required');
 if(trackedOnly){
  try{
   const marker=join(directory,'tracked',hint.threadId);
   const entry=await lstat(marker);
   if(!entry.isDirectory()||entry.uid!==process.getuid()||entry.mode&0o077||!(await readdir(marker)).some(name=>uuid.test(name.slice(0,-5))&&name.endsWith('.json')))return {status:'ignored'};
  }catch(e){if(e.code==='ENOENT')return {status:'ignored'};throw e}
 }
 const target=join(directory,hint.id+'.json');
 try{await lstat(target);return {status:'duplicate',id:hint.id}}catch(e){if(e.code!=='ENOENT')throw e}
 if((await readdir(directory)).length>=maxEntries)return {status:'capture_full'};
 const temp=join(directory,'.next-'+randomUUID());
 let handle;
 try{
  handle=await open(temp,'wx',0o600);
  await handle.writeFile(JSON.stringify(hint));await handle.sync();await handle.close();handle=null;
  try{await link(temp,target)}catch(e){if(e.code==='EEXIST')return {status:'duplicate',id:hint.id};throw e}
  const dir=await open(directory,'r');try{await dir.sync()}finally{await dir.close()}
  return {status:'recorded',id:hint.id};
 }finally{await handle?.close();await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e})}
}
// Only callers that already verified native authority may supply terminal
// readback. The user hook's stdin cannot claim native notification provenance.
export function appendObservedTurn(directory,{threadId,turnId,status,boundary}){
 if(!observationTypes.has(boundary)||!terminal.has(status))return null;
 return appendNativeHookHint(directory,{session_id:threadId,turn_id:turnId,hook_event_name:boundary},
  {trackedOnly:true,observed:true});
}

async function main(){
 const chunks=[];let bytes=0;
 for await(const chunk of process.stdin){bytes+=chunk.length;if(bytes>1024*1024)throw Error('capture input too large');chunks.push(chunk)}
 const result=await appendNativeHookHint(process.argv[2]??'',JSON.parse(Buffer.concat(chunks).toString('utf8')),{trackedOnly:process.argv.includes('--tracked-only')});
 if(result.status==='capture_full')console.error('codex native hook capture full');
}
// Node resolves symlinks in import.meta.url but retains the original argv path.
const entryPoint=process.argv[1]&&await realpath(process.argv[1]).catch(()=>null);
if(entryPoint&&import.meta.url===pathToFileURL(entryPoint).href){
 // Fail open, with no hook decision or payload in stdout/stderr.
 try{await main()}catch{console.error('codex native hook capture unavailable')}
}
