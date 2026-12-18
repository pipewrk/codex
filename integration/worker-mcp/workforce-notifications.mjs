// Only durable, already-recorded assignment events. Communications owns
// delivery. A lost acknowledgement is retried with the same semantic event.
import {request} from 'node:http';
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
