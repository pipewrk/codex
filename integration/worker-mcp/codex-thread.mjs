import {openOwnRpc} from './native-worker.mjs';
import {openReceiptStore} from './chatgpt/receipts.mjs';
import {NativeChatError} from './chatgpt/rpc.mjs';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const requireValue=(ok,code)=>{if(!ok)throw new NativeChatError(code,'Native Codex worker destination unavailable.');};
const validInput=({threadId,prompt,operationId})=>{
 requireValue(uuid.test(threadId??''),'invalid_thread_id');
 requireValue(typeof prompt==='string'&&prompt.trim()&&typeof operationId==='string'&&operationId.length>0,'invalid_send');
};
const retained=value=>{
 if(!value)return null;
 if(value.state==='submitted')return {...value.receipt,duplicate:true};
 throw new NativeChatError('send_outcome_unknown','The original native turn may have been submitted. Inspect its receipt before another send.',{requestSent:true});
};

// The member's existing App Server owns the Codex thread and inference account.
// No desktop ChatGPT pipe, new Codex thread, substitute user or permissions
// override is involved. Reading and registration never start an inference turn.
export async function openNativeCodex({
 withRpc=openOwnRpc({respondToApprovals:false}),
 receiptStoreFactory=openReceiptStore,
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
  async send(input) {
   validInput(input);
   const receipts=receiptStoreFactory();
   try{
    const previous=retained(receipts.lookup(input));
    if(previous)return previous;
    return await withRpc(async rpc=>{
     const thread=await readOwned(rpc,input.threadId);
     await assertCurrent();
     requireValue(['idle','active'].includes(thread.status.type),'wrong_native_destination');
     // Read the exact native owner and thread, then revalidate the current
     // Communications grant LAST. No await occurs between that final grant
     // check, the durable reservation and native turn submission.
     const latest=await readOwned(rpc,input.threadId);
     requireValue(['idle','active'].includes(latest.status.type),'wrong_native_destination');
     await assertCurrent();
     const reservation=receipts.reserve(input);
     const duplicate=retained(reservation.existing);
     if(duplicate)return duplicate;
     try{
      const answer=await rpc('turn/start',{
       threadId:input.threadId,
       input:[{type:'text',text:input.prompt}],
       clientUserMessageId:input.operationId,
       turnTrigger:'communications-inbox'
      });
      requireValue(uuid.test(answer?.turn?.id??''),'native_submission_unconfirmed');
      const receipt={
       status:'submitted',operationId:input.operationId,threadId:input.threadId,
       turnId:answer.turn.id,transport:'native-codex',
       recipientReceipt:'unverified'
      };
      receipts.submitted(input.operationId,receipt);
      return receipt;
     }catch(cause){
      try{receipts.uncertain(input.operationId)}catch{}
      throw new NativeChatError('send_outcome_unknown','The native Codex turn outcome is unconfirmed. Reconcile the original receipt.',{requestSent:true,cause});
     }
    });
   }finally{receipts.close()}
  },
  close:async()=>{}
 };
}
