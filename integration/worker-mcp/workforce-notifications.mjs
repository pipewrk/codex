// Only durable, already-recorded assignment events. Communications owns
// delivery. A lost acknowledgement is retried with the same semantic event.
import {createHash} from 'node:crypto';
import {request} from 'node:http';
import {isPolicySubject} from './identity-policy.mjs';

const source='urn:realtasia:codex:atlas:workforce';
const type='sg.realtasia.codex.workforce.notification.v1';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const stages=new Set(['offered','accepted','declined','cancelled','pending','started','completed','failed','reported','reauthorise']);

export function workforceNotificationEvent({requestId,subject,stage,incident}){
 const recovery=stage==='reauthorise';
 if(typeof requestId!=='string'||!uuid.test(requestId)||!isPolicySubject(subject)||!stages.has(stage)||
    (recovery?(typeof incident!=='string'||!uuid.test(incident)):incident!==undefined)){
  throw Error('Invalid workforce notification');
 }
 const identity=[requestId,subject,stage,...(recovery?[incident]:[])];
 const id=createHash('sha256').update(JSON.stringify(identity)).digest('hex');
 return {
  specversion:'1.0',source,id,type,datacontenttype:'application/json',
  data:{requestId,subject,stage,...(recovery?{incident}:{})}
 };
}

// An installation supplies the canonical Events client with its workload
// identity. No fallback is safe once custody may have changed transports.
export function createWorkNotificationPublisher(events){
 if(events?.capabilities?.contract!=='federation/1'||events.capabilities.durable!==true||
    typeof events.publish!=='function'){
  throw Error('Durable Federated Events transport required');
 }
 return async notification=>{
  const receipt=await events.publish(workforceNotificationEvent(notification));
  return receipt?.state==='stored'&&Number.isSafeInteger(receipt.sequence)&&receipt.sequence>0&&
    typeof receipt.stream==='string'&&receipt.stream.length>0&&typeof receipt.duplicate==='boolean';
 };
}

let running=false;
export function enqueueNotification(event,{socketPath='/run/atlas-communications-notifications.sock'}={}){
 return new Promise(resolve=>{
  const body=JSON.stringify(event);const req=request({socketPath,path:'/workforce-event',method:'POST',headers:{'content-type':'application/json','content-length':Buffer.byteLength(body)},timeout:5000},res=>{
   res.resume();res.on('end',()=>resolve(res.statusCode===202));res.on('error',()=>resolve(false));res.on('aborted',()=>resolve(false));
  });
  req.on('error',()=>resolve(false));req.on('timeout',()=>req.destroy());req.end(body);
 });
}
export async function publishWorkNotifications(ledger,send=enqueueNotification){
 if(running)return;running=true;
 try{for(const e of ledger.pendingNotifications()){if(!await send(e))break;ledger.acknowledgeNotification(e);}}
 finally{running=false;}
}
