// Work requests are voluntary, provider-neutral handoffs, not native execution
// grants. No inference, capacity/entitlement observations or account routing.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const bounded=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
const tool=(name,description,properties,required,readOnlyHint=false)=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint,idempotentHint:true,destructiveHint:false,openWorldHint:false}});
const id={type:'string',format:'uuid'};
const str=maxLength=>({type:'string',minLength:1,maxLength});
const definitions=[
 tool('workforce_members','List enrolled workforce member names for voluntary project work requests. No inference usage, account details or readiness inference.',{},[],true),
 tool('workforce_request','Open a durable read-only project work session with an explicitly chosen colleague. The brief defines the session objective. The recipient accepts once; subsequent jobs use workforce_session_job. Does not grant native access or execute anything.',{requestId:id,recipient:str(32),projectRef:str(128),brief:str(16000)},['requestId','recipient','projectRef','brief']),
 tool('workforce_session_job','Add a silent job to an accepted work session. The session fixes the participants and native project. The recipient still controls execution.',{requestId:id,sessionId:id,brief:str(16000)},['requestId','sessionId','brief']),
 tool('workforce_session_read','Read a participant-visible work session and its job summaries, paginated.',{sessionId:id,offset:{type:'integer',minimum:0,maximum:1000000}},['sessionId'],true),
 tool('workforce_session_revoke','Close a pending or accepted session immediately to new jobs and commissioning. Either participant may revoke; existing native turns are not cancelled.',{sessionId:id},['sessionId']),
 tool('workforce_inbox','List your own work sessions and legacy requests, newest first. Use workforce_session_read for child jobs.',{},[],true),
 tool('workforce_read','Read a work request you sent or received, including voluntarily shared results.',{requestId:id},['requestId'],true),
 tool('workforce_accept','Personally accept or decline a work session addressed to you after confirming its objective and project permissions. Child jobs inherit session acceptance, not native access.',{requestId:id,decision:{type:'string',enum:['accept','decline']}},['requestId','decision']),
 tool('workforce_execute','As the accepting recipient, personally commission the exact accepted brief in your own authorised native project. No other member can execute it and no account is selected or switched.',{requestId:id},['requestId']),
 tool('workforce_execution','As the accepting recipient, retrieve the original native execution status and output. Only status and native receipt identifiers are shared with the request sender.',{requestId:id},['requestId'],true),
 tool('workforce_resume','As the accepting recipient, resume your own previously pending native execution. The original project, brief and worker remain fixed.',{requestId:id},['requestId']),
 tool('workforce_report','As the accepting colleague, publish a terminal result or failure for your own accepted work. This is your report, not a native execution receipt. No reassignment.',{requestId:id,outcome:{type:'string',enum:['completed','failed']},report:str(16000)},['requestId','outcome','report']),
 tool('workforce_cancel','Withdraw your own unaccepted request. Accepted assignments remain bound to their accepting colleague.',{requestId:id},['requestId'])
];
export function createWorkforceRequests({databasePath,policy,isCurrent,now=Date.now}){
 if(typeof isCurrent!=='function'||!policy?.issuer||!Array.isArray(policy.members))throw Error('workforce authority unavailable');
 const db=new DatabaseSync(databasePath);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS work_requests(
  request_id TEXT PRIMARY KEY, issuer TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL,
  project_ref TEXT NOT NULL, brief TEXT NOT NULL, brief_digest TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined','completed','failed','cancelled')),
  report TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS work_request_decisions(
  request_id TEXT PRIMARY KEY REFERENCES work_requests(request_id), issuer TEXT NOT NULL,
  recipient TEXT NOT NULL, brief_digest TEXT NOT NULL, decision TEXT NOT NULL CHECK(decision IN ('accept','decline')),
  method TEXT NOT NULL CHECK(method IN ('mcp','browser')), decided_at INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS work_request_execution(
  request_id TEXT PRIMARY KEY REFERENCES work_requests(request_id), receipt TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS work_notification_outbox(
  request_id TEXT NOT NULL, subject TEXT NOT NULL, stage TEXT NOT NULL, acknowledged INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(request_id,subject,stage)
 );
 CREATE TABLE IF NOT EXISTS work_sessions(session_id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS work_session_jobs(request_id TEXT PRIMARY KEY,session_id TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS work_session_children ON work_session_jobs(session_id);
 DROP TRIGGER IF EXISTS workforce_notify_offer;
 DROP TRIGGER IF EXISTS workforce_notify_decision;
 DROP TRIGGER IF EXISTS workforce_notify_execution_insert;
 DROP TRIGGER IF EXISTS workforce_notify_execution_update;
 CREATE TRIGGER workforce_notify_offer AFTER INSERT ON work_requests WHEN EXISTS(SELECT 1 FROM work_sessions WHERE session_id=NEW.request_id)
 BEGIN INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage) VALUES(NEW.request_id,NEW.recipient,'offered'); END;
 CREATE TRIGGER workforce_notify_decision AFTER UPDATE OF status ON work_requests
 WHEN EXISTS(SELECT 1 FROM work_sessions WHERE session_id=NEW.request_id) AND OLD.status<>NEW.status AND NEW.status IN ('accepted','declined','cancelled','completed','failed')
 BEGIN
 INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage) VALUES(NEW.request_id,
 NEW.sender,
 NEW.status);
 INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage)
 SELECT NEW.request_id,NEW.recipient,'cancelled' WHERE NEW.status='cancelled';
 END;
 CREATE TRIGGER workforce_notify_execution_insert AFTER INSERT ON work_request_execution
 WHEN json_extract(NEW.receipt,'$.status')='pending'
 BEGIN INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage)
 SELECT j.session_id,s.sender,'pending' FROM work_session_jobs j JOIN work_requests s ON s.request_id=j.session_id
 WHERE j.request_id=NEW.request_id AND s.status='accepted'; END;
 CREATE TRIGGER workforce_notify_execution_update AFTER UPDATE OF receipt ON work_request_execution
 WHEN json_extract(NEW.receipt,'$.status')='pending'
 BEGIN INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage)
 SELECT j.session_id,s.sender,'pending' FROM work_session_jobs j JOIN work_requests s ON s.request_id=j.session_id
 WHERE j.request_id=NEW.request_id AND s.status='accepted'; END;
 CREATE INDEX IF NOT EXISTS request_sender ON work_requests(issuer,sender,updated_at);
 CREATE INDEX IF NOT EXISTS request_recipient ON work_requests(issuer,recipient,updated_at);`);
 const bySubject=s=>policy.members.find(m=>m.subject===s);
 const byName=n=>policy.members.find(m=>m.username===n);
 const allowed=c=>c?.issuer===policy.issuer&&Boolean(bySubject(c.subject))&&isCurrent();
 const read=db.prepare('SELECT * FROM work_requests WHERE request_id=? AND issuer=?');
 const find=(c,r)=>{const row=read.get(r,policy.issuer);return row&&(row.sender===c.subject||row.recipient===c.subject)?row:null};
 const rootRead=db.prepare('SELECT session_id FROM work_sessions WHERE session_id=?');
 const jobRead=db.prepare('SELECT session_id FROM work_session_jobs WHERE request_id=?');
 const isSession=r=>Boolean(rootRead.get(r.request_id));
 const sessionOf=r=>jobRead.get(r.request_id)?.session_id??null;
 const summary=r=>({requestId:r.request_id,kind:isSession(r)?'session':sessionOf(r)?'job':'legacy',sessionId:isSession(r)?r.request_id:sessionOf(r),projectRef:r.project_ref,sender:bySubject(r.sender)?.username??'former-member',recipient:bySubject(r.recipient)?.username??'former-member',status:r.status,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()});
 const decisionRead=db.prepare('SELECT * FROM work_request_decisions WHERE request_id=?');
 const executionRead=db.prepare('SELECT receipt FROM work_request_execution WHERE request_id=?');
 const executionWrite=db.prepare('INSERT INTO work_request_execution VALUES(?,?) ON CONFLICT(request_id) DO UPDATE SET receipt=excluded.receipt');
 const executionFor=r=>{const e=executionRead.get(r.request_id);return e?JSON.parse(e.receipt):null;};
 const view=r=>{const d=decisionRead.get(r.request_id);return {...summary(r),brief:r.brief,briefDigest:r.brief_digest,report:r.report,executionReceipt:executionFor(r),
   decisionReceipt:d?{requestId:d.request_id,issuer:d.issuer,subject:d.recipient,briefDigest:d.brief_digest,decision:d.decision,method:d.method,decidedAt:new Date(d.decided_at).toISOString()}:null};};
 const err=status=>result({status},true);
 const change=db.prepare('UPDATE work_requests SET status=?,report=?,updated_at=? WHERE request_id=? AND issuer=? AND status=? AND sender=? AND recipient=?');
 function decide(c,{requestId,decision,briefDigest},method){
   if(!allowed(c)||!uuid(requestId)||!['accept','decline'].includes(decision))return err('not_authorised');
   if(!['mcp','browser'].includes(method))return err('invalid_request');
   const next=decision==='accept'?'accepted':'declined';
   db.exec('BEGIN IMMEDIATE');
   try {
     const r=find(c,requestId);
     if(!r||sessionOf(r)||r.recipient!==c.subject||(method==='browser'&&briefDigest!==r.brief_digest)){
       db.exec('ROLLBACK');return err('not_authorised');
     }
     if(r.status===next){db.exec('COMMIT');return result(view(r));}
     if(r.status!=='pending'||!isCurrent()){db.exec('ROLLBACK');return err('invalid_transition');}
     const at=now();
     if(change.run(next,null,at,r.request_id,r.issuer,'pending',r.sender,r.recipient).changes!==1)throw Error('request changed');
     db.prepare('INSERT INTO work_request_decisions VALUES(?,?,?,?,?,?,?)').run(r.request_id,r.issuer,r.recipient,r.brief_digest,decision,method,at);
     db.exec('COMMIT');return result(view(find(c,requestId)));
   }catch{db.exec('ROLLBACK');return err('work_request_unavailable');}
 }
 const nativeOps=new Set(['workforce_execute','workforce_execution','workforce_resume']);
 const busy=new Set();
 async function executeOwn(c,r,name,own){
   if(!allowed(c)||r.recipient!==c.subject||!['accepted','completed','failed'].includes(r.status)||!own?.callTool)return err('not_authorised');
   if(isSession(r))return err('session_requires_job');
   const sessionId=sessionOf(r),session=sessionId?find(c,sessionId):null;
   if(sessionId&&(!session||!isSession(session)||session.sender!==r.sender||session.recipient!==r.recipient||session.project_ref!==r.project_ref))return err('not_authorised');
   if(session&&name!=='workforce_execution'&&session.status!=='accepted')return err('session_not_active');
   const authority=session??r,decision=decisionRead.get(authority.request_id);
   if(!decision||decision.decision!=='accept'||decision.recipient!==c.subject||decision.brief_digest!==authority.brief_digest||decision.issuer!==c.issuer)return err('not_authorised');
   if(r.project_ref.length>128)return err('native_project_id_required');
   if(name!=='workforce_execution'&&r.status!=='accepted')return err('invalid_transition');
   if(busy.has(r.request_id))return err('execution_in_progress');
   busy.add(r.request_id);
   try {
     const previous=executionFor(r);
     if(name==='workforce_execute'&&previous)return result(previous,!['accepted','pending'].includes(previous.status));
     if(name!=='workforce_execute'&&!previous)return err('execution_not_commissioned');
     if(name==='workforce_resume'&&previous.status!=='pending')return err('not_pending');
     const op=name==='workforce_execute'?'member_commission':name==='workforce_resume'?'member_resume':'member_result';
     const args=op==='member_commission'?{requestId:r.request_id,projectId:r.project_ref,brief:r.brief}:{requestId:r.request_id};
     if(!allowed(c))return err('not_authorised');
     if(sessionId&&name!=='workforce_execution'&&find(c,sessionId)?.status!=='accepted')return err('session_not_active');
     const out=await own.callTool(c,{name:op,arguments:args});
     const n=out?.structuredContent;
     if(!n||n.requestId!==r.request_id||n.projectId!==r.project_ref||typeof n.status!=='string')return err('native_execution_unavailable');
     if(!allowed(c))return err('not_authorised');
     // Native broker independently validates the original recipient's bearer and
     // project access. Store only native receipt identifiers/status; the full
     // result remains private until the recipient explicitly reports it.
     const receipt={requestId:n.requestId,projectId:n.projectId,status:n.status,threadId:n.threadId??null,turnId:n.turnId??null,...(typeof n.turnStatus==='string'?{turnStatus:n.turnStatus}:{}),...(n.status==='pending'?{reason:n.reason??null,resumable:n.resumable===true}:{})};
     if(previous?.threadId&&receipt.threadId!==previous.threadId||previous?.turnId&&receipt.turnId!==previous.turnId)return err('native_receipt_conflict');
     executionWrite.run(r.request_id,JSON.stringify(receipt));
     return result({...receipt,...(name==='workforce_execution'&&typeof n.output==='string'?{output:n.output}:{})},out.isError===true);
   }catch{return err('native_execution_unavailable');}finally{busy.delete(r.request_id);}
 }
 const names=new Set(definitions.map(t=>t.name));
 return {
  names,close:()=>db.close(),
  pendingNotifications(){if(!isCurrent())return [];return db.prepare('SELECT request_id AS requestId,subject,stage FROM work_notification_outbox WHERE acknowledged=0 AND EXISTS(SELECT 1 FROM work_sessions s WHERE s.session_id=work_notification_outbox.request_id) ORDER BY rowid LIMIT 32').all().filter(e=>bySubject(e.subject)).map(e=>({...e}));},
  acknowledgeNotification(e){db.prepare('UPDATE work_notification_outbox SET acknowledged=1 WHERE request_id=? AND subject=? AND stage=?').run(e.requestId,e.subject,e.stage);},
  decideInBrowser:(c,args)=>decide(c,args,'browser'),
  async listTools(c){return {tools:allowed(c)?definitions:[]}},
  async callTool(c,{name,arguments:a={}}={},own=null){
   if(!allowed(c)||!names.has(name))return err('not_authorised');
   try{
    if(name==='workforce_members'&&exact(a,[]))return result({members:policy.members.map(m=>({username:m.username,isYou:m.subject===c.subject}))});
    if(name==='workforce_inbox'&&exact(a,[])){
      const rows=db.prepare('SELECT * FROM work_requests WHERE issuer=? AND (sender=? OR recipient=?) AND NOT EXISTS(SELECT 1 FROM work_session_jobs j WHERE j.request_id=work_requests.request_id) ORDER BY updated_at DESC, request_id LIMIT 101').all(policy.issuer,c.subject,c.subject);
      return result({requests:rows.slice(0,100).map(summary),more:rows.length>100});
    }
    if(name==='workforce_request'){
      if(!exact(a,['requestId','recipient','projectRef','brief'])||!uuid(a.requestId)||!bounded(a.recipient,32)||!bounded(a.projectRef,128)||!bounded(a.brief,16000))return err('invalid_request');
      const target=byName(a.recipient);
      if(!target||target.subject===c.subject)return err('recipient_unavailable');
      const h=digest([a.projectRef,a.brief,target.subject]),at=now();
      // The original workforce_request shape now opens a session, not a job.
      // A session root never commissions a native turn.
      db.exec('BEGIN IMMEDIATE');
      try{
        const previous=read.get(a.requestId,policy.issuer);
        if(!previous){
          const active=db.prepare("SELECT r.request_id FROM work_requests r JOIN work_sessions s ON s.session_id=r.request_id WHERE r.issuer=? AND r.sender=? AND r.recipient=? AND r.project_ref=? AND r.status IN ('pending','accepted') LIMIT 1").get(policy.issuer,c.subject,target.subject,a.projectRef);
          if(active){db.exec('ROLLBACK');return result({status:'active_session_exists',sessionId:active.request_id},true);}
          db.prepare('INSERT INTO work_sessions VALUES(?)').run(a.requestId);
          db.prepare("INSERT INTO work_requests VALUES(?,?,?,?,?,?,?,'pending',NULL,?,?)").run(a.requestId,policy.issuer,c.subject,target.subject,a.projectRef,a.brief,h,at,at);
        }
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      const r=find(c,a.requestId);
      return r&&isSession(r)&&r.sender===c.subject&&r.recipient===target.subject&&r.brief_digest===h?result(view(r)):err('request_conflict');
    }
    if(name==='workforce_session_read'&&(exact(a,['sessionId'])||exact(a,['sessionId','offset'])&&Number.isSafeInteger(a.offset)&&a.offset>=0&&a.offset<=1000000)&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);if(!root||!isSession(root))return err('not_found');
      const rows=db.prepare('SELECT r.* FROM work_requests r JOIN work_session_jobs j ON j.request_id=r.request_id WHERE j.session_id=? ORDER BY r.created_at,r.request_id LIMIT 101 OFFSET ?').all(root.request_id,a.offset??0);
      return result({...view(root),jobs:rows.slice(0,100).map(r=>({...summary(r),executionReceipt:executionFor(r)})),more:rows.length>100,nextOffset:rows.length>100?(a.offset??0)+100:null});
    }
    if(name==='workforce_session_revoke'&&exact(a,['sessionId'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);if(!root||!isSession(root))return err('not_found');
      if(root.status==='cancelled')return result(view(root));
      if(!['pending','accepted'].includes(root.status))return err('invalid_transition');
      if(change.run('cancelled',null,now(),root.request_id,root.issuer,root.status,root.sender,root.recipient).changes!==1)return err('request_changed');
      return result(view(find(c,a.sessionId)));
    }
    if(name==='workforce_session_job'&&exact(a,['requestId','sessionId','brief'])&&uuid(a.requestId)&&uuid(a.sessionId)&&bounded(a.brief,16000)){
      const root=find(c,a.sessionId);
      if(!root||!isSession(root)||root.sender!==c.subject)return err('not_authorised');
      if(root.status!=='accepted')return err('session_not_active');
      const h=digest([root.project_ref,a.brief,root.recipient]),at=now();
      db.exec('BEGIN IMMEDIATE');
      try{
        const previous=read.get(a.requestId,policy.issuer);
        if(!previous){
          db.prepare('INSERT INTO work_session_jobs VALUES(?,?)').run(a.requestId,root.request_id);
          db.prepare("INSERT INTO work_requests VALUES(?,?,?,?,?,?,?,'accepted',NULL,?,?)").run(a.requestId,root.issuer,root.sender,root.recipient,root.project_ref,a.brief,h,at,at);
        }
        const r=find(c,a.requestId);
        if(!r||sessionOf(r)!==root.request_id||r.brief_digest!==h){db.exec('ROLLBACK');return err('request_conflict');}
        db.exec('COMMIT');return result(view(r));
      }catch(e){db.exec('ROLLBACK');throw e;}
    }
    if(!uuid(a?.requestId))return err('invalid_request');
    const r=find(c,a.requestId);
    if(!r)return err('not_found');
    if(name==='workforce_read'&&exact(a,['requestId']))return result(view(r));
    if(nativeOps.has(name)&&exact(a,['requestId']))return executeOwn(c,r,name,own);
    let next,report=null,from;
    if(name==='workforce_accept'&&exact(a,['requestId','decision'])&&['accept','decline'].includes(a.decision)){
      return decide(c,a,'mcp');
    }else if(name==='workforce_report'&&exact(a,['requestId','outcome','report'])&&['completed','failed'].includes(a.outcome)&&bounded(a.report,16000)){
      if(r.recipient!==c.subject)return err('not_authorised');
      if(isSession(r)&&db.prepare("SELECT 1 FROM work_session_jobs j JOIN work_requests r ON r.request_id=j.request_id WHERE j.session_id=? AND r.status='accepted' LIMIT 1").get(r.request_id))return err('session_has_open_jobs');
      next=a.outcome;report=a.report;from='accepted';
    }else if(name==='workforce_cancel'&&exact(a,['requestId'])){
      if(r.sender!==c.subject)return err('not_authorised');
      next='cancelled';from='pending';
    }else return err('invalid_request');
    if(r.status===next&&r.report===report)return result(view(r));
    if(r.status!==from||!isCurrent())return err('invalid_transition');
    if(change.run(next,report,now(),r.request_id,r.issuer,from,r.sender,r.recipient).changes!==1)return err('request_changed');
    return result(view(find(c,a.requestId)));
   }catch{return err('work_request_unavailable')}
  }
 };
}
