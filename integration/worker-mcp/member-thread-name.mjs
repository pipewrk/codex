import {join} from 'node:path';
import {accountFingerprint,openOwnRpc} from './native-worker.mjs';
import {verifyNativeRolloutOwner} from './native-usage.mjs';
import {openTitleReceipts,renameWithReceipt,titleInput,validTitle} from './title-operation.mjs';
import {NativeChatError} from './chatgpt/rpc.mjs';

export const memberThreadRename='member_thread_rename';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const definition={
 name:memberThreadRename,
 description:'Rename an exact existing Codex thread under your own native account and verify its title. A retained commission requestId can attest a legacy thread. Retry the same operationId to reconcile without repeating the rename.',
 inputSchema:{type:'object',properties:{...titleInput,requestId:{type:'string',format:'uuid'}},
  required:['threadId','title','operationId'],additionalProperties:false},
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};
const result=(value,isError=false)=>({structuredContent:value,content:[{type:'text',text:JSON.stringify(value)}],isError});

export function createMemberThreadName({
 issuer,subject,isCurrent,store,directory,withRpc=openOwnRpc({respondToApprovals:false}),
 verifyOwner=verifyNativeRolloutOwner
}){
 const allowed=c=>c?.issuer===issuer&&c.subject===subject&&!c.runner&&isCurrent();
 return {
  async listTools(c){return {tools:allowed(c)?[definition]:[]}},
  async callTool(c,{arguments:a}){
   const denied=()=>{throw new NativeChatError('not_authorised','Exact native thread ownership could not be verified.')};
   const assertCurrent=()=>{if(!allowed(c))denied()};
   if(!allowed(c))return result({status:'not_authorised'},true);
   if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!['threadId','title','operationId','requestId'].includes(k))||
     typeof a.threadId!=='string'||!uuid.test(a.threadId)||!validTitle(a.title)||
     typeof a.operationId!=='string'||!a.operationId.trim()||
     a.requestId!==undefined&&(typeof a.requestId!=='string'||!uuid.test(a.requestId))){
    return result({status:'invalid_request'},true);
   }
   const {operationId,requestId}=a,threadId=a.threadId.toLowerCase(),title=a.title.trim();
   try{
    return result(await withRpc(async rpc=>{
     const identify=async()=>accountFingerprint(
      await rpc('account/read',{refreshToken:false}),await rpc('account/rateLimits/read',{excludeResetCreditDetails:true}));
     const read=async()=>{
      assertCurrent();
      const owner=await identify();
      if(!owner)denied();
      const {thread}=await rpc('thread/read',{threadId,includeTurns:false});
      if(thread?.id!==threadId||thread.ephemeral!==false||thread.kind==='chatgpt')denied();
      if(requestId){
       const r=await store.read(requestId);
       if(r?.issuer!==issuer||r.subject!==subject||r.threadId!==threadId||r.status!=='accepted'||
          r.binding?.id!=='member-own'||r.binding.revision!=='1'||
          (r.workerEvidence?.ownerFingerprint??r.accountFingerprint)!==owner||
          (r.workerEvidence?.nativeProjectId??r.projectId)!==thread.projectId)denied();
      }else if(!await verifyOwner({path:thread.path,threadId,ownerFingerprint:owner}))denied();
      if(await identify()!==owner)denied();
      assertCurrent();
      return {binding:JSON.stringify([owner,thread.projectId??null]),title:thread.name??null,kind:'codex'};
     };
     return renameWithReceipt({threadId,title,operationId},{
      openStore:()=>openTitleReceipts(join(directory,'codex-thread-titles.sqlite')),
      read,write:()=>rpc('thread/name/set',{threadId,name:title}),assertCurrent
     });
    }));
   }catch(error){
    if(!allowed(c))return result({status:'not_authorised'},true);
    const status=error instanceof NativeChatError?error.code:'native_rename_unavailable';
    return result({status,operationId},true);
   }
  }
 };
}
