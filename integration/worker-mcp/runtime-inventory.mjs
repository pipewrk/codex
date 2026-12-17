// Operational observations only, written by the existing release controller.
// No account state, user IDs, credentials or private native socket access.
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync} from 'node:fs';
const release=/^\d+\.\d+\.\d+-[a-f0-9]{16}-[a-f0-9]{12}$/;
export function parseRuntimeInventory(bytes,now=Date.now()) {
  const d=JSON.parse(bytes),stamp=Date.parse(d?.observedAt);
  if(d?.schemaVersion!==1||!Number.isFinite(stamp)||stamp>now+30000||
     typeof d.desiredRelease!=='string'||!release.test(d.desiredRelease)||
     !Array.isArray(d.runtimes)||d.runtimes.length>128)throw Error('Invalid runtime inventory');
  const seen=new Set();
  const runtimes=d.runtimes.map(r=>{
    if(!r||typeof r.runtimeId!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(r.runtimeId)||seen.has(r.runtimeId)||
       typeof r.host!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(r.host)||
       !['verified','deferred','unverified'].includes(r.verification)||
       !(r.appliedRelease===null||typeof r.appliedRelease==='string'&&release.test(r.appliedRelease)))
       throw Error('Invalid runtime inventory entry');
    seen.add(r.runtimeId);
    return {runtimeId:r.runtimeId,host:r.host,appliedRelease:r.appliedRelease,verification:r.verification,
      version:r.appliedRelease?.split('-')[0]??null,
      converged:r.verification==='verified'&&r.appliedRelease===d.desiredRelease};
  });
  return {observedAt:new Date(stamp).toISOString(),stale:now-stamp>30*60*1000,
    desiredRelease:d.desiredRelease,runtimes};
}
export function readRuntimeInventory() {
  const dir=lstatSync('/var/lib/atlas-codex');
  if(!dir.isDirectory()||dir.uid!==0||(dir.mode&0o022))throw Error('Untrusted inventory directory');
  const fd=openSync('/var/lib/atlas-codex/runtimes.json',constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const st=fstatSync(fd);
    if(!st.isFile()||st.uid!==0||(st.mode&0o022)||st.size>65536)throw Error('Untrusted inventory');
    const bytes=readFileSync(fd);
    if(bytes.length>65536)throw Error('Inventory too large');
    return parseRuntimeInventory(bytes);
  }finally{closeSync(fd)}
}
