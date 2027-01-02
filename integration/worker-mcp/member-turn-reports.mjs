import {DatabaseSync} from 'node:sqlite';
import {lstat,open,readFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {createClient} from '@geekist/federated-events';
import {createOwnCommunications} from './chatgpt/communications.mjs';
import {createStopTurnReports} from './turn-stop-events.mjs';

// Install only a reviewed per-member workload binding. A missing binding
// leaves the existing native hook observer in receipt-only mode.
export async function openMemberTurnReports({
 directory,issuer,subject,hostId,isCurrent,credentials=process.env.CREDENTIALS_DIRECTORY,
 communications=createOwnCommunications()
}){
 if(!credentials)return null;
 const binding=JSON.parse(await readFile(join(credentials,'worker-turn-events.json'),'utf8'));
 const {url,user,pass,inboxId,ownerFingerprint}=binding;
 if(Object.keys(binding).length!==5||(url!=='https://events.realtasia.sg'&&url!=='https://events.realtasia.sg/')||
    typeof user!=='string'||!/^codex-stop-[a-z0-9-]+\.publisher$/.test(user)||typeof pass!=='string'||!pass||
    typeof inboxId!=='string'||!/^sub_[a-f0-9]+$/.test(inboxId)||
    typeof ownerFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(ownerFingerprint)){
  throw Error('Invalid worker turn reporting credential');
 }
 const events=createClient({url,user,pass});
 const state=join(directory,'native-hook-hints');
 const privateEntry=info=>info.uid===process.getuid()&&(info.mode&0o077)===0;
 const root=await lstat(state);
 if(!root.isDirectory()||!privateEntry(root))throw Error('Invalid worker turn reporting state');
 const path=join(state,'turn-events.sqlite');
 const file=await open(path,constants.O_RDWR|constants.O_CREAT|constants.O_NOFOLLOW,0o600);
 try{
  const info=await file.stat();
  if(!info.isFile()||!privateEntry(info))throw Error('Invalid worker turn reporting journal');
 }finally{await file.close()}
 const db=new DatabaseSync(path);
 try{
  return createStopTurnReports({
   db,events,scope:{issuer,subject,hostId,inboxId,ownerFingerprint},
   verifyRoute:async()=>{
    if(!isCurrent())return false;
    const route=await communications.route({inbox_id:inboxId});
    return route.issuer===issuer&&route.subject===subject&&route.inbox_id===inboxId&&
      route.delivery_kind==='webhook'&&route.state==='active'&&isCurrent();
   }
  });
 }catch(error){db.close();throw error}
}
