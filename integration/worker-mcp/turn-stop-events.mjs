// The Stop hook is a wake hint. A private, account-bound native history
// read supplies the terminal status and the single user-visible message.
import {createHash} from 'node:crypto';

const source='urn:realtasia:codex:worker-turn';
const type='sg.realtasia.codex.worker.turn.ended.v1';
// Match the Events HTTP ingress limit for the complete JSON request body.
const withinBodyLimit=event=>Buffer.byteLength(JSON.stringify(event),'utf8')<=65_536;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const opaque=/^[a-zA-Z0-9_-]{1,100}$/;
const terminal=new Set(['completed','failed','interrupted','cancelled']);
const boundaries=new Set(['Stop','Interrupt','Completion','History']);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sensitive=/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+\S+|\bBasic\s+[A-Za-z0-9+/]{12,}={0,2}|\b(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-|tskey-)[A-Za-z0-9_-]{8,}|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|\b(?:password|passphrase|secret|access[_-]?token|api[_-]?key|authorization|cookie)\s*[:=]\s*\S/i;

function projection(value){
 if(typeof value!=='string'||!value.trim())return {messageState:'absent'};
 if(value.length>16000||sensitive.test(value))return {messageState:'withheld'};
 return {messageState:'visible',lastAssistantMessage:value};
}

export function stopTurnEvent(scope,receipt,hint,fact){
 if(!scope||!receipt||!hint||!fact||
    receipt.issuer!==scope.issuer||receipt.subject!==scope.subject||
    receipt.binding?.id!=='member-own'||receipt.binding.revision!=='1'||
    receipt.status!=='accepted'||receipt.workerEvidence?.ownerFingerprint!==scope.ownerFingerprint||
    !uuid.test(receipt.requestId??'')||!uuid.test(receipt.threadId??'')||
    !uuid.test(hint.turnId??'')||!boundaries.has(hint.boundary)||receipt.threadId!==hint.threadId||
    fact.readback!=='native_history_verified'||fact.threadId!==hint.threadId||fact.turnId!==hint.turnId||
    !terminal.has(fact.turnStatus)||(!receipt.nativeGoal&&hint.turnId!==receipt.turnId))return null;
 const id=digest([scope.issuer,scope.subject,scope.hostId,hint.threadId,hint.turnId]);
 const data={issuer:scope.issuer,subject:scope.subject,hostId:scope.hostId,inboxId:scope.inboxId,
  threadId:hint.threadId,turnId:hint.turnId,status:fact.turnStatus};
 const event={specversion:'1.0',source,id,type,datacontenttype:'application/json',
  data:{...data,...projection(fact.lastAssistantMessage)}};
 if(withinBodyLimit(event))return event;
 const withheld={...event,data:{...data,messageState:'withheld'}};
 return withinBodyLimit(withheld)?withheld:null;
}

export function createStopTurnReports({db,scope,events,verifyRoute}){
 if(!scope||![scope.issuer,scope.subject,scope.hostId].every(x=>typeof x==='string'&&x.length>0)||
    !opaque.test(scope.inboxId??'')||!/^[a-f0-9]{64}$/.test(scope.ownerFingerprint??'')||
    events?.capabilities?.contract!=='federation/1'||events.capabilities.durable!==true||
    typeof events.publish!=='function'||typeof verifyRoute!=='function')throw Error('Invalid worker turn reporting binding');
 const routeKey=digest([scope.issuer,scope.subject,scope.hostId,scope.ownerFingerprint,scope.inboxId]);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
  CREATE TABLE IF NOT EXISTS stop_turn_outbox(
   id TEXT PRIMARY KEY, route TEXT NOT NULL, fingerprint TEXT NOT NULL, event TEXT, sequence INTEGER);
  CREATE INDEX IF NOT EXISTS stop_turn_pending ON stop_turn_outbox(route,sequence);
 `);
 const insert=db.prepare('INSERT OR IGNORE INTO stop_turn_outbox(id,route,fingerprint,event) VALUES(?,?,?,?)');
 const lookup=db.prepare('SELECT route,fingerprint FROM stop_turn_outbox WHERE id=?');
 const pending=db.prepare('SELECT id,event FROM stop_turn_outbox WHERE route=? AND sequence IS NULL ORDER BY rowid LIMIT 1');
 const stored=db.prepare('UPDATE stop_turn_outbox SET sequence=?,event=NULL WHERE id=? AND route=? AND sequence IS NULL');
 let draining=false;
 return {
  async accept({receipt,hint,fact,checkAuthority}){
   const event=stopTurnEvent(scope,receipt,hint,fact);
   if(!event)return 'ignored';
   await checkAuthority();
   const payload=JSON.stringify(event);
   const fingerprint=digest(payload);
   const result=insert.run(event.id,routeKey,fingerprint,payload);
   const retained=lookup.get(event.id);
   if(retained?.route!==routeKey||retained.fingerprint!==fingerprint)return 'conflict';
   return result.changes?'recorded':'duplicate';
  },
  async flush(isCurrent){
   if(draining)return;
   draining=true;
   try{
    while(isCurrent()){
     // An overlapping flush can leave its new row to this active drain.
     const row=pending.get(routeKey);
     if(!row||!await verifyRoute(scope)||!isCurrent())break;
     const receipt=await events.publish(JSON.parse(row.event));
     if(receipt?.state!=='stored'||!Number.isSafeInteger(receipt.sequence)||receipt.sequence<1||
        typeof receipt.stream!=='string'||!receipt.stream||typeof receipt.duplicate!=='boolean'){
      throw Error('Events storage receipt unconfirmed');
     }
     stored.run(receipt.sequence,row.id,routeKey);
    }
   }finally{draining=false;}
  }
 };
}
