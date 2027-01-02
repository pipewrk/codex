import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createClient} from '@geekist/federated-events';
import {createWorkNotificationPublisher,enqueueNotification,publishWorkNotifications} from './workforce-notifications.mjs';

const credentialName='workforce-events-publisher.json';
const endpoint='https://events.realtasia.sg';
const publisher='codex-workforce-comms.publisher';

function eventsSender(directory,required,hostId){
 if(!directory){
  if(required)throw Error('missing_workforce_events_credential');
  return null;
 }
 let config;
 try{
  config=JSON.parse(readFileSync(join(directory,credentialName),'utf8'));
 }catch(error){
  if(error.code==='ENOENT'&&!required)return null;
  throw Error('invalid_workforce_events_credential');
 }
 if(hostId!=='atlas'||!config||Array.isArray(config)||Object.keys(config).length!==3||
    (config.url!==endpoint&&config.url!==endpoint+'/')||config.user!==publisher||
    typeof config.pass!=='string'||config.pass.length===0){
  throw Error('invalid_workforce_events_binding');
 }
 return createWorkNotificationPublisher(createClient(config));
}

// Select a transport once at ingress startup. A configured route keeps its
// pending ledger rows if credentials or broker custody cannot be confirmed.
export function createWorkNotificationDrain(ledger,{
 directory=process.env.CREDENTIALS_DIRECTORY,
 required=process.env.CODEX_WORKFORCE_EVENTS_REQUIRED==='1',
 hostId='atlas',
 legacySender=enqueueNotification,
 onStatus=()=>{}
}={}){
 let send;
 try{send=eventsSender(directory,required,hostId)}catch{
  onStatus('configuration_blocked');
  return null;
 }
 if(!send)return ()=>publishWorkNotifications(ledger,legacySender);
 let unconfirmed=false;
 return ()=>publishWorkNotifications(ledger,async notification=>{
  let stored=false;
  try{stored=await send(notification)}catch{}
  if(!stored&&!unconfirmed)onStatus('custody_unconfirmed');
  if(stored&&unconfirmed)onStatus('custody_recovered');
  unconfirmed=!stored;
  return stored;
 });
}
