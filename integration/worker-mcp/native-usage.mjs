// Observational only. Native response usage is already recorded in the
// owner-local history. No budget, admission decision or worker lifecycle.
import {open,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,isAbsolute,relative} from 'node:path';
import {homedir} from 'node:os';
import {createHash} from 'node:crypto';
import {operations} from './operations.mjs';

const keys=['input_tokens','cached_input_tokens','cache_write_input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const marker=Buffer.from('"token_usage_record"');
const inside=(root,path)=>{const r=relative(root,path);return r!==''&&!r.startsWith('../')&&r!=='..'&&!isAbsolute(r)};
function usage(value){
 if(!value||typeof value!=='object')return null;
 const out={};
 for(const key of keys){
  const n=value[key]??(key==='cache_write_input_tokens'?0:undefined);
  if(!Number.isSafeInteger(n)||n<0)return null;
  out[key]=n;
 }
 return out;
}

async function withOwnedRollout({path,threadId,ownerFingerprint,home,signal},read){
 if(typeof path!=='string'||!isAbsolute(path)||!uuid.test(threadId??'')||typeof ownerFingerprint!=='string')return null;
 let file;
 try{
  const actual=await realpath(path);
  if(!actual.endsWith('-'+threadId+'.jsonl'))return null;
  let owned=false;
  for(const name of ['sessions','archived_sessions']){
   try{const root=await realpath(join(home,name));if(inside(root,actual))owned=true}catch{}
  }
  if(!owned)return null;
  file=await open(actual,constants.O_RDONLY|constants.O_NOFOLLOW);
  const st=await file.stat();
  if(!st.isFile()||st.uid!==process.getuid()||st.size<=0)return null;
  // Verify the native session's retained account scope before reporting
  // any counters. Metadata is private and is never returned.
  let offset=0,head=[];
  while(offset<st.size){
   signal.throwIfAborted();
   const b=Buffer.allocUnsafe(Math.min(65536,st.size-offset));
   const {bytesRead}=await file.read(b,0,b.length,offset);
   if(!bytesRead)return null;
   const chunk=b.subarray(0,bytesRead),end=chunk.indexOf(10);
   if(end>=0){head.push(chunk.subarray(0,end));break}
   head.push(chunk);offset+=bytesRead;
  }
  const first=JSON.parse(Buffer.concat(head).toString('utf8'));
  const meta=first.payload;
  if(first.type!=='session_meta'||meta?.id!==threadId||!meta.creator_user_id||!meta.creator_account_id||
     createHash('sha256').update(JSON.stringify([meta.creator_user_id,meta.creator_account_id])).digest('hex')!==ownerFingerprint)return null;
  return await read(file,st.size);
 }catch{return null}finally{await file?.close().catch(()=>{})}
}

export function verifyNativeRolloutOwner({path,threadId,ownerFingerprint,home=join(homedir(),'.codex'),signal=AbortSignal.timeout(operations.nativeReadTimeoutMs)}){
 return withOwnedRollout({path,threadId,ownerFingerprint,home,signal},()=>true);
}

// Find the latest complete native record for the exact turn, starting at
// EOF. Partial trailing writes are ignored. Only usage records are parsed;
// never expose transcript text or count inherited/foreign thread usage.
export async function readNativeTurnUsage({path,threadId,turnId,ownerFingerprint,home=join(homedir(),'.codex'),signal=AbortSignal.timeout(operations.nativeReadTimeoutMs)}){
 if(!uuid.test(turnId??''))return null;
 return withOwnedRollout({path,threadId,ownerFingerprint,home,signal},async(file,size)=>{
  let end=size,parts=[],complete=false;
  // Read backwards in blocks; an incomplete trailing line is not evidence.
  // For a live file, native accounting is a best-effort observation.
  while(end>0){
   signal.throwIfAborted();
   const begin=Math.max(0,end-65536),b=Buffer.allocUnsafe(end-begin);
   const {bytesRead}=await file.read(b,0,b.length,begin);
   if(bytesRead!==b.length)return null;
   let tail=b.length;
   for(let i=b.lastIndexOf(10);i>=0;i=i===0?-1:b.lastIndexOf(10,i-1)){
    const piece=b.subarray(i+1,tail);
    if(complete){
     if(piece.length)parts.unshift(piece);
     // Usage records have a small fixed schema; avoid parsing unrelated
     // messages, tool results and private content.
     if(parts.some(p=>p.includes(marker))||parts.length>1){
      const line=Buffer.concat(parts);
      if(line.includes(marker)){
       let record;
       try{record=JSON.parse(line.toString('utf8'))}catch{}
       const p=record?.payload;
       if(record?.type==='token_usage_record'&&p?.thread_id===threadId&&p.turn_id===turnId&&typeof p.response_id==='string'&&p.response_id){
        const turn=usage(p.turn_token_usage),thread=usage(p.thread_token_usage);
        if(turn&&thread)return {source:'native_token_usage_record',turn,thread,observedAt:record.timestamp??null};
       }
      }
     }
    }
    parts=[];complete=true;tail=i;
   }
   if(tail>0&&complete)parts.unshift(b.subarray(0,tail));
   end=begin;
  }
  return null;
 });
}
