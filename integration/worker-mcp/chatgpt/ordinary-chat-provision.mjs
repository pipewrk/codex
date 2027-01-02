import {createHash} from 'node:crypto';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const opaque=/^[a-zA-Z0-9_-]{1,100}$/;
const label=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The provider methods must be backed by the current owner's supported
// ordinary-ChatGPT API. An unknown native create is reconciled by operation
// identity. A history or title search cannot prove which operation made a chat.
export function createOrdinaryChatProvisioner({db,issuer,subject,ownerRef,native,communications,isCurrent}){
 if(![issuer,subject,ownerRef].every(value=>typeof value==='string'&&value.length>0)||
    typeof isCurrent!=='function')throw Error('Invalid native chat provisioning identity');
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS ordinary_chat_provision(
   operation_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, chat_id TEXT,
   inbox_id TEXT, done INTEGER NOT NULL DEFAULT 0);
 `);
 const reserve=db.prepare('INSERT OR IGNORE INTO ordinary_chat_provision(operation_id,fingerprint) VALUES(?,?)');
 const read=db.prepare('SELECT * FROM ordinary_chat_provision WHERE operation_id=?');
 const recordChat=db.prepare('UPDATE ordinary_chat_provision SET chat_id=? WHERE operation_id=? AND (chat_id IS NULL OR chat_id=?)');
 const recordInbox=db.prepare('UPDATE ordinary_chat_provision SET inbox_id=? WHERE operation_id=? AND chat_id=? AND (inbox_id IS NULL OR inbox_id=?)');
 const finish=db.prepare('UPDATE ordinary_chat_provision SET done=1 WHERE operation_id=? AND chat_id=? AND inbox_id=?');
 // Receipt reads stay under the existing authenticated member and verified
 // native account. The native API is unavailable on current installed builds.
 const available=()=>['create','creationReceipt','readChat'].every(method=>typeof native?.[method]==='function')&&
  typeof communications?.assistant_register==='function'&&typeof communications?.route==='function';

 return async function provision(caller,input){
  const authorized=async()=>caller?.issuer===issuer&&caller.subject===subject&&!caller.runner&&await isCurrent(ownerRef);
  const operationId=typeof input?.operationId==='string'&&opaque.test(input.operationId) ? input.operationId : undefined;
  const result=(status,row)=>({status,...(operationId?{operationId}:{}),
   ...(row?.chat_id?{chatId:row.chat_id,kind:'chatgpt'}:{}),
   ...(row?.inbox_id?{inboxId:row.inbox_id}:{})});
  if(!await authorized())return result('not_authorised');
  if(!input||Object.keys(input).sort().join(',')!=='inbox,operationId,title'||
     !operationId||!label(input.title,16000)||!label(input.inbox,48)){
   return result('invalid_request');
  }
  const title=input.title.trim(),inbox=input.inbox.trim();
  const fingerprint=hash([issuer,subject,ownerRef,title,inbox]);
  let row=read.get(operationId);
  if(row&&row.fingerprint!==fingerprint)return result('operation_conflict');
  if(row?.done)return result('complete',row);
  if(!available())return result('native_create_unavailable',row);
  if(!await authorized())return result('not_authorised');
  const claimed=reserve.run(operationId,fingerprint).changes===1;
  row=read.get(operationId);
  if(row.fingerprint!==fingerprint)return result('operation_conflict');

  if(!row.chat_id){
   let receipt;
   try{
    if(!claimed)receipt=await native.creationReceipt({operationId});
    if(claimed||(receipt?.state==='absent'&&receipt.operationId===operationId&&receipt.ownerRef===ownerRef)){
     if(!await authorized())return result('not_authorised');
     receipt=await native.create({title,operationId});
    }
   }catch{return await authorized()?result('create_outcome_unknown',row):result('not_authorised')}
   if(!await authorized())return result('not_authorised');
   if(receipt?.operationId!==operationId||receipt.ownerRef!==ownerRef||receipt.kind!=='chatgpt'||
      typeof receipt.chatId!=='string'||!uuid.test(receipt.chatId)){
    return result('create_outcome_unknown',row);
   }
   const id=receipt.chatId.toLowerCase();
   if(!recordChat.run(id,operationId,id).changes)return result('operation_conflict');
   row=read.get(operationId);
  }

  const chatId=row.chat_id;
  const exactRoute=(value,inboxId)=>value?.inbox_id===inboxId&&value.issuer===issuer&&
   value.subject===subject&&value.delivery_kind==='native_chatgpt'&&value.chat_id===chatId&&value.label===inbox;
  let chat;
  try{chat=await native.readChat({chatId})}
  catch{return await authorized()?result('chat_readback_pending',row):result('not_authorised')}
  if(!await authorized())return result('not_authorised');
  if(chat?.id!==chatId||chat.kind!=='chatgpt'||chat.ownerRef!==ownerRef||chat.title!==title){
   return result('chat_readback_pending',row);
  }
  try{
   if(row.inbox_id){
    const route=await communications.route({inbox_id:row.inbox_id});
    if(!await authorized())return result('not_authorised');
    if(!exactRoute(route,row.inbox_id))return result('registration_binding_mismatch',row);
    if(route.state==='active'){
     finish.run(operationId,chatId,row.inbox_id);
     return result('complete',read.get(operationId));
    }
    if(route.state!=='pending')return result('registration_binding_mismatch',row);
   }
   const registration=await communications.assistant_register({inbox,chat_id:chatId});
   if(!await authorized())return result('not_authorised');
   const inboxId=registration?.inbox_id;
   if(typeof inboxId!=='string'||!opaque.test(inboxId)||registration.chat_id!==chatId||
      registration.delivery_kind!=='native_chatgpt'||registration.label!==inbox||
      !recordInbox.run(inboxId,operationId,chatId,inboxId).changes){
    return result('registration_binding_mismatch',row);
   }
   row=read.get(operationId);
   if(registration.state!=='active')return result('registration_pending',row);
   const confirmed=await communications.route({inbox_id:inboxId});
   if(!await authorized())return result('not_authorised');
   if(!exactRoute(confirmed,inboxId))return result('registration_binding_mismatch',row);
   if(confirmed.state!=='active')return result('registration_pending',row);
   finish.run(operationId,chatId,inboxId);
   return result('complete',read.get(operationId));
  }catch{
   return await authorized()?result('registration_pending',read.get(operationId)):result('not_authorised');
  }
 };
}
