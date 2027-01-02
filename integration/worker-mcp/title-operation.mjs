import {createHash} from 'node:crypto';
import {openReceiptStore} from './chatgpt/receipts.mjs';
import {NativeChatError} from './chatgpt/rpc.mjs';

export const titleInput={
 threadId:{type:'string',format:'uuid'},
 title:{type:'string',minLength:1},
 operationId:{type:'string',minLength:1,description:'Stable identifier for an exact rename. Reuse it to reconcile the original operation.'}
};

export const validTitle=title=>typeof title==='string'&&Boolean(title.trim())&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(title);
export const openTitleReceipts=path=>openReceiptStore(path,{fingerprintOf:({threadId,title,binding})=>
 createHash('sha256').update(JSON.stringify([threadId,title,binding])).digest('hex')
});

// The owner and native target are established by read(). A reserved write is
// never reissued. Verified readback can settle an uncertain original write.
export async function renameWithReceipt({threadId,operationId,title},{openStore,read,write,assertCurrent}){
 const current=await read();
 const input={threadId,operationId,title,binding:current.binding};
 const unknown=()=>new NativeChatError('rename_outcome_unknown','Read back the title by retrying the same operation ID. No rename will be repeated.');
 assertCurrent();
 const store=openStore();
 try{
  const receipt={status:'verified',threadId,operationId,title,kind:current.kind};
  const retained=row=>{
   if(row.state==='submitted')return {...row.receipt,duplicate:true};
   if(current.title!==title)throw unknown();
   store.verified(operationId,receipt);
   return {...receipt,duplicate:true};
  };
  const reservation=store.reserve(input);
  if(reservation.existing)return retained(reservation.existing);
  try{
   if(current.title!==title){
    await write();
    const observed=await read();
    if(observed.binding!==current.binding||observed.title!==title)throw unknown();
   }
   assertCurrent();
   store.verified(operationId,receipt);
   return receipt;
  }catch{
   store.uncertain(operationId);
   throw unknown();
  }
 }finally{store.close();}
}
