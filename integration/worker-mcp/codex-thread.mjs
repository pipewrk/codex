import {openOwnRpc} from './native-worker.mjs';
import {NativeChatError} from './chatgpt/rpc.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requireValue=(ok,code)=>{if(!ok)throw new NativeChatError(code,'Native Codex worker destination unavailable.');};

// The member's existing App Server owns the Codex thread and inference account.
// No desktop ChatGPT pipe, new Codex thread, substitute user or permissions
// override is involved. Reading and registration never start an inference turn.
export async function openNativeCodex({
 withRpc=openOwnRpc({respondToApprovals:false}),
 assertCurrent=async()=>{}
}={}){
 const readOwned=async(rpc,threadId)=>{
  requireValue(uuid.test(threadId??''),'invalid_thread_id');
  const account=await rpc('account/read',{refreshToken:false});
  requireValue(account?.account?.type==='chatgpt'&&typeof account.userId==='string'&&account.userId,'not_authorised');
  let {thread}=await rpc('thread/read',{threadId,includeTurns:false});
  requireValue(thread?.id===threadId&&thread.ephemeral===false
   &&['idle','active','notLoaded'].includes(thread.status?.type),'wrong_native_destination');
  // Persisted readback can identify a cold thread without loading it, but the
  // native scoped account endpoint requires a loaded runtime. Resume the SAME
  // thread without starting any turn, then verify the account binding.
  if(thread.status.type==='notLoaded'){
   const resumed=await rpc('thread/resume',{threadId,excludeTurns:true});
   requireValue(resumed?.thread?.id===threadId,'wrong_native_destination');
   ({thread}=await rpc('thread/read',{threadId,includeTurns:false}));
   requireValue(thread?.id===threadId&&thread.ephemeral===false
    &&['idle','active'].includes(thread.status?.type),'wrong_native_destination');
  }
  const base=await rpc('account/rateLimits/read',{excludeResetCreditDetails:true});
  const scoped=await rpc('account/rateLimits/read',{threadId,excludeResetCreditDetails:true});
  requireValue(typeof base?.accountId==='string'&&base.accountId&&base.accountId===scoped?.accountId,'not_authorised');
  return thread;
 };
 return {
  read:async threadId=>withRpc(async rpc=>{
   await assertCurrent();
   return {thread:await readOwned(rpc,threadId)};
  }),
  close:async()=>{}
 };
}
