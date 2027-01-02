import {createHash} from 'node:crypto';

const source='urn:realtasia:codex:atlas:account-usage';
const type='sg.realtasia.codex.usage.threshold.v1';
const digest=parts=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const durations=[['five_hour',300],['weekly',10080]];
const windowAt=(snapshot,minutes)=>[snapshot?.primary,snapshot?.secondary].find(w=>w?.windowDurationMins===minutes);

function windowsFrom(snapshot,previous=null){
 return Object.fromEntries(durations.map(([kind,minutes])=>{
  const incoming=windowAt(snapshot,minutes);
  if(!incoming)return [kind,previous?.[kind]??{state:'unavailable'}];
  if(!Number.isSafeInteger(incoming.usedPercent)||incoming.usedPercent<0)return [kind,{state:'unavailable'}];
  const resetsAt=Number.isSafeInteger(incoming.resetsAt)&&incoming.resetsAt>0?incoming.resetsAt:previous?.[kind]?.resetsAt??null;
  if(previous?.[kind]?.resetsAt&&resetsAt&&resetsAt<previous[kind].resetsAt)return [kind,previous[kind]];
  return [kind,{state:'available',usedPercent:incoming.usedPercent,resetsAt}];
 }));
}

// The member broker must supply its verified account binding. A native
// notification alone carries no account proof and cannot authorize a route.
export function createCodexUsageBridge({db,member,events,thresholds}){
 const {issuer,subject,ownerFingerprint}=member;
 if(typeof issuer!=='string'||!issuer||typeof subject!=='string'||!subject||
    typeof ownerFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(ownerFingerprint)||
    events?.capabilities?.contract!=='federation/1'||events.capabilities.durable!==true||
    typeof events.publish!=='function'||!Array.isArray(thresholds)||
    thresholds.some(n=>!Number.isInteger(n)||n<1||n>100)){
  throw Error('Invalid account usage bridge binding');
 }
 const policy=[...new Set(thresholds)].sort((a,b)=>a-b);
 const scope=digest([issuer,subject,ownerFingerprint]);
 const authorized=proof=>proof?.issuer===issuer&&proof.subject===subject&&proof.ownerFingerprint===ownerFingerprint;
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS codex_usage_outbox(
   id TEXT PRIMARY KEY, scope TEXT NOT NULL, kind TEXT NOT NULL, reset INTEGER NOT NULL,
   threshold INTEGER NOT NULL, event TEXT NOT NULL, stored INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS codex_usage_scope ON codex_usage_outbox(scope,kind,reset);
 `);
 const insert=db.prepare(`INSERT OR IGNORE INTO codex_usage_outbox(id,scope,kind,reset,threshold,event)
   SELECT ?,?,?,?,?,? WHERE NOT EXISTS(
     SELECT 1 FROM codex_usage_outbox WHERE scope=? AND kind=? AND reset=? AND threshold>=?
   )`);
 const pending=db.prepare('SELECT id,event FROM codex_usage_outbox WHERE scope=? AND stored=0 ORDER BY rowid');
 const accepted=db.prepare('UPDATE codex_usage_outbox SET stored=1 WHERE scope=? AND id=?');
 let current=null,draining=false;

 function observe(snapshot,sparse){
  const next=windowsFrom(snapshot,sparse?current:null);
  db.exec('BEGIN IMMEDIATE');
  try{
   for(const [window,view] of Object.entries(next)){
    if(view.state!=='available'||view.resetsAt===null)continue;
    const threshold=policy.findLast(candidate=>view.usedPercent>=candidate);
    if(threshold===undefined)continue;
    const id=digest([scope,window,view.resetsAt,threshold]);
    const event={specversion:'1.0',source,id,type,datacontenttype:'application/json',
     data:{issuer,subject,window,usedPercent:view.usedPercent,resetsAt:view.resetsAt,threshold}};
    insert.run(id,scope,window,view.resetsAt,threshold,JSON.stringify(event),scope,window,view.resetsAt,threshold);
   }
   db.exec('COMMIT');
  }catch(error){
   db.exec('ROLLBACK');
   throw error;
  }
  current=next;
  return structuredClone(current);
 }

 return {
  // A full native read on connect or reconnect establishes the baseline.
  read(response,proof){
   if(!authorized(proof))return null;
   const explicit=response?.rateLimitsByLimitId?.codex;
   const snapshot=explicit??(response?.rateLimits?.limitId==='codex'?response.rateLimits:null);
   return observe(snapshot,false);
  },
  update(frame,proof){
   if(!authorized(proof)||!current||frame?.method!=='account/rateLimits/updated'||
      frame.params?.rateLimits?.limitId!=='codex')return null;
   return observe(frame.params.rateLimits,true);
  },
  async flush(isCurrent){
   if(draining)return;
   draining=true;
   try{
    for(const row of pending.all(scope)){
     if(!await isCurrent())break;
     const receipt=await events.publish(JSON.parse(row.event));
     if(receipt?.state!=='stored'||!Number.isSafeInteger(receipt.sequence)||receipt.sequence<1||
        typeof receipt.stream!=='string'||!receipt.stream||typeof receipt.duplicate!=='boolean')break;
     accepted.run(scope,row.id);
    }
   }finally{draining=false;}
  }
 };
}

// Each invocation owns one already verified native connection. The caller
// reconnects through the existing native lifecycle and supplies a scoped
// notification iterator that was installed before reading the baseline.
export async function runCodexUsageFeed({connection,bridge,proof,isCurrent}){
 if(!await isCurrent())return;
 const result=await connection.request('account/rateLimits/read',{excludeResetCreditDetails:true});
 if(!await isCurrent()||!bridge.read(result,proof))return;
 await bridge.flush(isCurrent);
 for await(const frame of connection.notifications){
  if(frame?.method!=='account/rateLimits/updated')continue;
  if(!await isCurrent())return;
  if(bridge.update(frame,proof))await bridge.flush(isCurrent);
 }
}
