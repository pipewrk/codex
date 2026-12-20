// Run as the consenting member, not root or another user's service.
// Creates only an absent native hook file; never overwrites existing hooks.
import {userInfo,homedir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {lstat,mkdir,open,unlink,realpath,readFile} from 'node:fs/promises';
import {openOwnRpc} from './native-worker.mjs';
const user=userInfo();
if(user.uid===0||user.homedir!==homedir())throw Error('run as the actual enrolled member');
const state=join('/var/lib/atlas-codex-members',user.username),directory=join(state,'native-hook-hints');
const info=await lstat(state);
if(!info.isDirectory()||info.uid!==user.uid||info.mode&0o077)throw Error('member private state unavailable');
await mkdir(directory,{mode:0o700});
const path=join(homedir(),'.codex/hooks.json');
const capture=await realpath(join(dirname(fileURLToPath(import.meta.url)),'native-hook-hint.mjs'));
// Fixed installed release and member-owned path, no hook input controls command.
const releaseDirectory=dirname(capture),releaseRoot=dirname(releaseDirectory);
// Existing hook commands retain their exact trusted spelling; new enrolments
// may resolve to the canonical estate release directory after relocation.
if(!['/srv/codex/releases','/srv/codex-remote/releases','/opt/codex/worker-mcp/releases'].includes(releaseRoot)||!/^[a-f0-9]{40}$/.test(releaseDirectory.split('/').at(-1))||capture.split('/').at(-1)!=='native-hook-hint.mjs')throw Error('immutable installed hook required');
for(const path of [releaseRoot,releaseDirectory,capture]){
 const entry=await lstat(path);
 if(entry.uid!==0||entry.mode&0o022)throw Error('untrusted installed hook release');
}
const command='/usr/bin/node '+capture+' '+directory+' --tracked-only';
const declaration={hooks:Object.fromEntries(['Stop','Interrupt'].map(event=>[event,[{hooks:[{type:'command',command,timeout:3,onFailure:'continue'}]}]]))};
let created=false;
try{
 const f=await open(path,'wx',0o600);created=true;
 try{await f.writeFile(JSON.stringify(declaration,null,2)+'\n');await f.sync()}finally{await f.close()}
 await openOwnRpc({respondToApprovals:false})(async rpc=>{
  const get=async()=> (await rpc('hooks/list',{cwds:[process.cwd()]})).data.flatMap(d=>d.hooks).filter(h=>h.command===command&&h.sourcePath===path);
  const hooks=await get();
  if(hooks.length!==2||hooks.some(h=>!h.key||!h.currentHash)||new Set(hooks.map(h=>h.eventName)).size!==2)throw Error('native hook discovery mismatch');
  await rpc('config/batchWrite',{edits:[{keyPath:'hooks.state',value:Object.fromEntries(hooks.map(h=>[h.key,{trusted_hash:h.currentHash}])),mergeStrategy:'upsert'}],reloadUserConfig:false});
  const verified=await get();
  if(verified.length!==2||verified.some(h=>h.trustStatus!=='trusted'||!h.enabled))throw Error('native hook trust readback failed');
  console.log(JSON.stringify({member:user.username,hooks:verified.map(h=>({event:h.eventName,trust:h.trustStatus,enabled:h.enabled})),release:capture.split('/').at(-2)}));
 });
}catch(error){
 if(created)await unlink(path).catch(()=>{});
 // The new empty enrolment directory is safe to retain; no existing hook
 // file or native permission was overwritten.
 throw error;
}
