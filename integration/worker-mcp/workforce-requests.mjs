// Work requests are voluntary, provider-neutral handoffs, not native execution
// grants. Session admission uses only the recipient’s own authenticated broker.
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createSessionTick} from './session-runner-tick.mjs';
import {validTaskGraph,canonicalTaskGraph,sameTaskGraph,taskGraphSchema,taskGraphEvidence} from './taskgraph-binding.mjs';
import {validExecutionMode,executionModeSchema} from './native-worker.mjs';
import {coordinatorInstructions} from './commissioning-contract.mjs';
import {createStandalonePublication} from './standalone-publication.mjs';
import {createWorkforceCollaboration,collaborationNotice,legacyCollaborationNotice} from './workforce-collaboration.mjs';
import {recoveryFor} from './session-recovery.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const bounded=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const result=(v,isError=false)=>({structuredContent:v,content:[{type:'text',text:JSON.stringify(v)}],isError});
const tool=(name,description,properties,required,readOnlyHint=false)=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint,idempotentHint:true,destructiveHint:false,openWorldHint:false}});
const id={type:'string',format:'uuid'};
const str=maxLength=>({type:'string',minLength:1,maxLength});
const admissionTtl=300000, admissionCooldown=30000;
const blockedReasons=new Set(['ordinary_blocked','spend_control_blocked','usageLimitExceeded','sessionBudgetExceeded','apiKeySpendLimitExceeded','projectSpendLimitExceeded','organizationSpendLimitExceeded','gatewaySpendLimitExceeded','rateLimitExceeded','account_mismatch','effective_scope_mismatch']);
const graphTerminal=new Set(['completed','failed','interrupted','cancelled']);
const graphPreflightTerminal=new Set(['taskgraph_revision_changed','account_mismatch','effective_scope_mismatch','ordinary_blocked','spend_control_blocked','usage_unknown','unknown','unavailable','no_authorised_binding']);
const implementationNotice='\n\nExecution mode: implement. The independently authorised recipient may carry out the requested assignment using the selected native project, subject to its existing permissions. No additional elevation or cross-account authority is granted.';
const publicationNotice='\n\nProject Pulse publication: this session may publish verified TaskGraph task/attempt references, native execution identifiers and status to the private Project Pulse dashboard. No briefs, reports, transcripts, credentials or personal account details are published.';
const runnerOps=new Set(['workforce_runner_activate','workforce_runner_tick']);
const definitions=[
 tool('workforce_runner_activate','Activate the exact independently confirmed session using its one-time Hub challenge. Dedicated delegated runner client only.',{sessionId:id,challenge:str(128)},['sessionId','challenge']),
 tool('workforce_runner_tick','Advance only your own explicitly activated session. Dedicated delegated runner client only.',{sessionId:id},['sessionId']),
 tool('workforce_recovery','Read the actionable recovery state of your existing work session. Capacity denials wait for the original worker; authorisation failures require the original recipient; uncertain results require reconciliation. No account selection.',{sessionId:id},['sessionId'],true),
 tool('workforce_session_finish','Stop adding jobs and finish this session once all its jobs have terminal results.',{sessionId:id},['sessionId']),
 tool('workforce_members','List current estate workforce member names for voluntary project work requests. No inference usage, account details or readiness inference.',{},[],true),
 tool('workforce_request','Open a durable project work session with an explicitly chosen colleague. Use the receiving account’s accessible repo:/absolute/path, taskgraph:<canonical project ID>, or exact native project ID. The brief defines the complete session objective. The recipient accepts once; subsequent jobs use workforce_session_job. Does not grant native access or execute anything. '+coordinatorInstructions,{requestId:id,recipient:str(32),projectRef:str(4096),brief:str(16000),executionMode:executionModeSchema,shareTaskGraphEvidence:{type:'boolean',description:'Include private Project Pulse metadata publication in the recipient consent brief; defaults to false.'},shareWorkerActivity:{type:'boolean',description:'Include bounded worker activity and sponsor active-turn steering through the existing recipient runner in the session acceptance; defaults to false.'}},['requestId','recipient','projectRef','brief']),
 tool('workforce_session_admission','Refresh availability for your own accepted session using your own authenticated native broker. Shares only the session admission outcome, not account usage or credentials.',{sessionId:id},['sessionId']),
 tool('workforce_task_withdraw','Withdraw a TaskGraph job that has never crossed the native dispatch boundary. Either participant may withdraw. Uncertain native work requires reconciliation.',{requestId:id},['requestId']),
 tool('workforce_task_evidence','Read TaskGraph-native attempt and run binding evidence from an existing participant-visible job. Does not mark the task done or grant authority.',{requestId:id},['requestId'],true),
 tool('workforce_session_job','Record a silent end-to-end assignment in an accepted session. Do not split an outcome into unnecessary isolated edits or end at a milestone. Trust the recipient worker to choose an appropriate approach, resolve related issues, verify and complete the agreed outcome. Availability and recovery affect dispatch, not recording the work. Retain the request ID; the original recipient can execute; the collaboration-authorised commissioner can continue existing work. Follow incomplete work on its original native thread using continueFrom; set nativeGoal only when this job should use the native Goal lifecycle.',{requestId:id,sessionId:id,brief:str(16000),taskgraph:taskGraphSchema,continueFrom:id,nativeGoal:{type:'boolean'}},['requestId','sessionId','brief']),
 tool('workforce_activity','Read bounded native worker activity and coordinator message receipts for an explicitly collaboration-enabled accepted session job. Refresh from the original member broker independently of unattended dispatch.',{requestId:id},['requestId'],true),
 tool('workforce_steer','Send context to the exact active turn of a collaboration-enabled accepted job through the original member broker. Retain messageId; no account switch or native replay.',{requestId:id,expectedTurnId:id,messageId:id,message:str(8000)},['requestId','expectedTurnId','messageId','message']),
 tool('workforce_session_read','Read a participant-visible work session and its job summaries, paginated.',{sessionId:id,offset:{type:'integer',minimum:0,maximum:1000000}},['sessionId'],true),
 tool('workforce_session_revoke','Close a pending or accepted session immediately to new jobs and commissioning. Either participant may revoke; existing native turns are not cancelled.',{sessionId:id},['sessionId']),
 tool('workforce_inbox','List your own work sessions and legacy requests, newest first. Use workforce_session_read for child jobs.',{},[],true),
 tool('workforce_read','Read a work request you sent or received, including voluntarily shared results.',{requestId:id},['requestId'],true),
 tool('workforce_accept','Personally accept or decline a work session addressed to you after confirming its objective and project permissions. Child jobs inherit session acceptance, not native access.',{requestId:id,decision:{type:'string',enum:['accept','decline']}},['requestId','decision']),
 tool('workforce_execute','Commission the exact accepted brief as recipient, or as sponsor continue an existing collaboration-authorised assignment on its original native thread. No account selection or substitution. Set nativeGoal only when this accepted job should continue through the native Goal lifecycle.',{requestId:id,nativeGoal:{type:'boolean'}},['requestId']),
 tool('workforce_execution','Retrieve original native execution evidence. An authorised collaboration sponsor can reconcile the exact assignment through the original member broker; private usage telemetry is not shared.',{requestId:id},['requestId'],true),
 tool('workforce_resume','Resume pending work, reactivate a retained Goal, or continue a stopped ordinary turn on its original native thread. Original project, brief, worker and native provider admission remain fixed.',{requestId:id},['requestId']),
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
 CREATE TABLE IF NOT EXISTS work_session_admission(
  session_id TEXT PRIMARY KEY, status TEXT NOT NULL, reason TEXT NOT NULL, observed_at INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS work_session_runner(
  session_id TEXT PRIMARY KEY, subject TEXT NOT NULL, brief_digest TEXT NOT NULL, enabled_at INTEGER NOT NULL, last_seen INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS work_session_activation(session_id TEXT PRIMARY KEY, activation_id TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS work_session_grant_failures(
  session_id TEXT NOT NULL, activation_id TEXT NOT NULL, subject TEXT NOT NULL, reason TEXT NOT NULL, observed_at INTEGER NOT NULL, acknowledged INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(session_id,activation_id)
 );
 CREATE TABLE IF NOT EXISTS work_session_runner_challenge(
  challenge_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, subject TEXT NOT NULL, brief_digest TEXT NOT NULL, expires_at INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS work_session_closure(session_id TEXT PRIMARY KEY, requested_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS work_session_jobs(request_id TEXT PRIMARY KEY,session_id TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS work_session_job_options(request_id TEXT PRIMARY KEY,native_goal INTEGER NOT NULL DEFAULT 0 CHECK(native_goal IN (0,1)));
 CREATE TABLE IF NOT EXISTS work_job_continuations(request_id TEXT PRIMARY KEY, predecessor_id TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS work_job_predecessors ON work_job_continuations(predecessor_id);
 CREATE TABLE IF NOT EXISTS work_taskgraph_bindings(request_id TEXT PRIMARY KEY, binding TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS work_taskgraph_claim_migration(singleton INTEGER PRIMARY KEY CHECK(singleton=1));
 CREATE TABLE IF NOT EXISTS work_taskgraph_claims(
  project_id TEXT NOT NULL,task_id TEXT NOT NULL,request_id TEXT NOT NULL UNIQUE,claimed_at INTEGER NOT NULL,
  dispatch_intent INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(project_id,task_id)
 );
 CREATE TABLE IF NOT EXISTS work_session_implementation(session_id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS work_session_pulse_consent(session_id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS work_taskgraph_publication(sequence INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS taskgraph_publication_execution_insert AFTER INSERT ON work_request_execution
 WHEN EXISTS(SELECT 1 FROM work_taskgraph_bindings b JOIN work_session_jobs j ON j.request_id=b.request_id JOIN work_session_pulse_consent p ON p.session_id=j.session_id WHERE b.request_id=NEW.request_id)
 BEGIN INSERT INTO work_taskgraph_publication(request_id) VALUES(NEW.request_id); END;
 CREATE TRIGGER IF NOT EXISTS taskgraph_publication_execution_update AFTER UPDATE ON work_request_execution
 WHEN OLD.receipt<>NEW.receipt AND EXISTS(SELECT 1 FROM work_taskgraph_bindings b JOIN work_session_jobs j ON j.request_id=b.request_id JOIN work_session_pulse_consent p ON p.session_id=j.session_id WHERE b.request_id=NEW.request_id)
 BEGIN INSERT INTO work_taskgraph_publication(request_id) VALUES(NEW.request_id); END;
 CREATE TRIGGER IF NOT EXISTS taskgraph_publication_status AFTER UPDATE OF status ON work_requests
 WHEN OLD.status<>NEW.status AND EXISTS(SELECT 1 FROM work_taskgraph_bindings b JOIN work_session_jobs j ON j.request_id=b.request_id JOIN work_session_pulse_consent p ON p.session_id=j.session_id WHERE b.request_id=NEW.request_id)
 BEGIN INSERT INTO work_taskgraph_publication(request_id) VALUES(NEW.request_id); END;
 CREATE TRIGGER IF NOT EXISTS taskgraph_publication_session_cancel AFTER UPDATE OF status ON work_requests
 WHEN NEW.status='cancelled' AND OLD.status<>NEW.status AND EXISTS(SELECT 1 FROM work_session_pulse_consent p WHERE p.session_id=NEW.request_id)
 BEGIN INSERT INTO work_taskgraph_publication(request_id) SELECT b.request_id FROM work_taskgraph_bindings b JOIN work_session_jobs j ON j.request_id=b.request_id WHERE j.session_id=NEW.request_id; END;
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
 db.exec('BEGIN IMMEDIATE');
 try{
  if(!db.prepare('SELECT 1 FROM work_taskgraph_claim_migration').get()){
  for(const row of db.prepare('SELECT b.request_id,b.binding FROM work_taskgraph_bindings b WHERE NOT EXISTS(SELECT 1 FROM work_taskgraph_claims c WHERE c.request_id=b.request_id)').all()){
   const b=JSON.parse(row.binding);
   if(!validTaskGraph(b))throw Error('Invalid retained TaskGraph binding');
   const receipt=db.prepare('SELECT receipt FROM work_request_execution WHERE request_id=?').get(row.request_id);
   const n=receipt?JSON.parse(receipt.receipt):null;
   if(n?.turnId&&graphTerminal.has(n.turnStatus)||n&&!n.threadId&&!n.turnId&&graphPreflightTerminal.has(n.status))continue;
   db.prepare('INSERT INTO work_taskgraph_claims VALUES(?,?,?,?,1)').run(b.projectId,b.taskId,row.request_id,now());
  }
  db.prepare('INSERT INTO work_taskgraph_claim_migration VALUES(1)').run();
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');db.close();throw e}
 const collaboration=createWorkforceCollaboration({db,now});
 const standalonePublication=createStandalonePublication({db,now});
 const bySubject=s=>policy.members.find(m=>m.subject===s);
 const byName=n=>policy.members.find(m=>m.username===n);
 const allowed=c=>c?.issuer===policy.issuer&&Boolean(bySubject(c.subject))&&isCurrent();
 const read=db.prepare('SELECT * FROM work_requests WHERE request_id=? AND issuer=?');
 const find=(c,r)=>{const row=read.get(r,policy.issuer);return row&&(row.sender===c.subject||row.recipient===c.subject)?row:null};
 const rootRead=db.prepare('SELECT session_id FROM work_sessions WHERE session_id=?');
 const jobRead=db.prepare('SELECT session_id FROM work_session_jobs WHERE request_id=?');
 const isSession=r=>Boolean(rootRead.get(r.request_id));
 const sessionOf=r=>jobRead.get(r.request_id)?.session_id??null;
 const graphRead=db.prepare('SELECT binding FROM work_taskgraph_bindings WHERE request_id=?');
 const graphFor=r=>{const row=graphRead.get(r.request_id);return row?JSON.parse(row.binding):null};
 const claimFor=id=>db.prepare('SELECT * FROM work_taskgraph_claims WHERE request_id=?').get(id);
 const releaseClaim=id=>db.prepare('DELETE FROM work_taskgraph_claims WHERE request_id=?').run(id);
 const pulseConsent=id=>Boolean(db.prepare('SELECT 1 FROM work_session_pulse_consent WHERE session_id=?').get(id));
 const sessionMode=id=>db.prepare('SELECT 1 FROM work_session_implementation WHERE session_id=?').get(id)?'implement':'review';
 const continuationFor=id=>db.prepare('SELECT predecessor_id FROM work_job_continuations WHERE request_id=?').get(id)?.predecessor_id??null;
 const successorFor=id=>{
   const children=db.prepare('SELECT c.request_id,r.status,e.receipt FROM work_job_continuations c JOIN work_requests r ON r.request_id=c.request_id LEFT JOIN work_request_execution e ON e.request_id=c.request_id WHERE c.predecessor_id=? ORDER BY r.created_at DESC,c.rowid DESC').all(id);
   return children.find(child=>{
     const n=child.receipt?JSON.parse(child.receipt):null;
     return !(child.status==='cancelled'&&!n||child.status==='failed'&&n&&!n.threadId&&!n.turnId&&['taskgraph_revision_changed','effective_scope_mismatch','no_authorised_binding'].includes(n.status));
   })?.request_id??null;
 };
 const summary=r=>({requestId:r.request_id,kind:isSession(r)?'session':sessionOf(r)?'job':'legacy',sessionId:isSession(r)?r.request_id:sessionOf(r),projectRef:r.project_ref,...(continuationFor(r.request_id)?{continueFrom:continuationFor(r.request_id)}:{}),...(successorFor(r.request_id)?{nextRequestId:successorFor(r.request_id)}:{}),executionMode:sessionMode(sessionOf(r)??r.request_id),...(graphFor(r)?{taskgraph:graphFor(r),taskgraphClaim:claimFor(r.request_id)?(claimFor(r.request_id).dispatch_intent?'held_after_dispatch':'queued'):'released'}:{}),...(isSession(r)?{shareTaskGraphEvidence:pulseConsent(r.request_id),shareWorkerActivity:collaboration.shared(r.request_id)}:{}),sender:bySubject(r.sender)?.username??'former-member',recipient:bySubject(r.recipient)?.username??'former-member',status:r.status,createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()});
 const decisionRead=db.prepare('SELECT * FROM work_request_decisions WHERE request_id=?');
 const executionRead=db.prepare('SELECT receipt FROM work_request_execution WHERE request_id=?');
 const executionWrite=db.prepare('INSERT INTO work_request_execution VALUES(?,?) ON CONFLICT(request_id) DO UPDATE SET receipt=excluded.receipt');
 const executionFor=r=>{const e=executionRead.get(r.request_id);return e?JSON.parse(e.receipt):null;};
 const runnerRead=db.prepare('SELECT * FROM work_session_runner WHERE session_id=?');
 const closingRead=db.prepare('SELECT 1 FROM work_session_closure WHERE session_id=?');
 const runnerEnabled=r=>{const grant=runnerRead.get(r.request_id);return Boolean(grant&&grant.subject===r.recipient&&grant.brief_digest===r.brief_digest);};
 const activationRead=db.prepare('SELECT activation_id FROM work_session_activation WHERE session_id=?');
 const grantFailureFor=root=>db.prepare('SELECT * FROM work_session_grant_failures WHERE session_id=? AND activation_id=?').get(root.request_id,activationRead.get(root.request_id)?.activation_id??'');
 const admissionRead=db.prepare('SELECT * FROM work_session_admission WHERE session_id=?');
 const admissionWrite=db.prepare('INSERT INTO work_session_admission VALUES(?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,observed_at=excluded.observed_at');
 const admissionFor=id=>{
   const a=admissionRead.get(id);
   if(!a)return {status:'unknown',reason:'admission_required',observedAt:null};
   const status=a.status==='available'&&now()-a.observed_at>=admissionTtl?'stale':a.status;
   return {status,reason:status==='stale'?'admission_refresh_required':a.reason,observedAt:new Date(a.observed_at).toISOString()};
 };
 const recovery=root=>recoveryFor({status:root.status,admission:admissionFor(root.request_id),grantFailure:grantFailureFor(root),runnerEnabled:runnerEnabled(root),runnerLastSeen:runnerRead.get(root.request_id)?.last_seen,closing:Boolean(closingRead.get(root.request_id))},now());
 const recoveryView=root=>({...recovery(root),sessionId:root.request_id,recipient:bySubject(root.recipient)?.username??'former-member',sessionUrl:'https://hub.realtasia.sg/resources/workforce/'+root.request_id});
 // A durable accepted job is not an execution grant. The queue is visible
 // even when the original recipient is offline or needs to renew consent.
 const jobProgress=r=>{
   const parent=sessionOf(r),root=parent?read.get(parent,policy.issuer):null;
   if(!root)return {};
   const receipt=executionFor(r),admission=admissionFor(parent),state=recoveryView(root);
   const dispatchState=r.status!=='accepted'?'terminal':receipt?.turnId?'native_receipt':root.status!=='accepted'?'session_closed':['ready','draining'].includes(state.state)?'queued':'waiting';
   return {admission,recovery:state,dispatchState};
 };
 function recordGrantFailure(e){
   if(!exact(e,['sessionId','activationId','subject','reason'])||!uuid(e.sessionId)||!uuid(e.activationId)||!bounded(e.subject,255)||e.reason!=='delegated_grant_rejected')return {accepted:false};
   if(!isCurrent())throw Error('identity_policy_changed');
   const root=read.get(e.sessionId,policy.issuer);
   if(!root||!isSession(root)||root.status!=='accepted'||root.recipient!==e.subject||!bySubject(e.subject)||activationRead.get(root.request_id)?.activation_id!==e.activationId)return {accepted:false,obsolete:true};
   db.exec('BEGIN IMMEDIATE');
   try{
     db.prepare('INSERT OR IGNORE INTO work_session_grant_failures VALUES(?,?,?,?,?,0)').run(e.sessionId,e.activationId,e.subject,e.reason,now());
     db.prepare("INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage) VALUES(?,?,'pending')").run(root.request_id,root.sender);
     db.exec('COMMIT');return {accepted:true};
   }catch(err){db.exec('ROLLBACK');throw err}
 }
 function recordAdmission(root,status,reason){
   db.exec('BEGIN IMMEDIATE');
   try{
     admissionWrite.run(root.request_id,status,reason,now());
     if(status==='blocked')db.prepare("INSERT OR IGNORE INTO work_notification_outbox(request_id,subject,stage) VALUES(?,?,'pending')").run(root.request_id,root.sender);
     db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
 }
 const view=r=>{const d=decisionRead.get(r.request_id);return {...summary(r),brief:r.brief,briefDigest:r.brief_digest,report:r.report,executionReceipt:executionFor(r),...jobProgress(r),...(isSession(r)?{admission:admissionFor(r.request_id),recovery:recoveryView(r),runnerEnabled:runnerEnabled(r),runnerLastSeen:runnerEnabled(r)?new Date(runnerRead.get(r.request_id).last_seen).toISOString():null,closing:Boolean(closingRead.get(r.request_id))}:{}),
   decisionReceipt:d?{requestId:d.request_id,issuer:d.issuer,subject:d.recipient,briefDigest:d.brief_digest,decision:d.decision,method:d.method,decidedAt:new Date(d.decided_at).toISOString()}:null};};
 const err=status=>result({status},true);
 const collaborationAllowed=root=>{
   if(!root||!collaboration.shared(root.request_id)||!['accepted','completed','failed'].includes(root.status))return false;
   const d=decisionRead.get(root.request_id);
   return Boolean(d&&d.issuer===root.issuer&&d.recipient===root.recipient&&d.decision==='accept'&&d.brief_digest===root.brief_digest);
 };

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
 const busy=new Set(), admissionBusy=new Set();
 async function refreshAdmission(c,root,own){
   if(root.recipient!==c.subject||root.status!=='accepted'||!own?.callTool)return err('not_authorised');
   const d=decisionRead.get(root.request_id);
   if(!d||d.decision!=='accept'||d.recipient!==c.subject||d.issuer!==c.issuer||d.brief_digest!==root.brief_digest)return err('not_authorised');
   const prior=admissionRead.get(root.request_id);
   if(prior&&now()-prior.observed_at<admissionCooldown)return result({sessionId:root.request_id,admission:admissionFor(root.request_id)},prior.status!=='available');
   if(admissionBusy.has(root.request_id))return err('admission_in_progress');
   admissionBusy.add(root.request_id);
   try{
     let status='unknown',reason='admission_unavailable';
     try{
       const response=await own.callTool(c,c.runner?{name:'member_runner_admission',arguments:{sessionId:root.request_id,projectId:root.project_ref}}:{name:'account_usage',arguments:{}});
       const n=response?.structuredContent;
       if(n?.available===true&&n.accountIdentified===true){
         if(!response?.isError&&n.status==='ordinary_allowed'){status='available';reason='native_admitted';}
         else if(blockedReasons.has(n.status)){status='blocked';reason=n.status;}
       }
     }catch{}
     if(!allowed(c)||find(c,root.request_id)?.status!=='accepted')return err('session_not_active');
     // A native failure observed during this async probe wins over its result.
     const current=admissionRead.get(root.request_id);
     if(current?.observed_at!==prior?.observed_at)return result({sessionId:root.request_id,admission:admissionFor(root.request_id)},current?.status!=='available');
     recordAdmission(root,status,reason);
     return result({sessionId:root.request_id,admission:admissionFor(root.request_id)},status!=='available');
   }finally{admissionBusy.delete(root.request_id);}
 }
 async function executeOwn(c,r,name,own,nativeGoal=false){
   if(!allowed(c)||!['accepted','completed','failed'].includes(r.status)||!own)return err('not_authorised');
   if(isSession(r))return err('session_requires_job');
   const sessionId=sessionOf(r),session=sessionId?find(c,sessionId):null;
   if(sessionId&&(!session||!isSession(session)||session.sender!==r.sender||session.recipient!==r.recipient||session.project_ref!==r.project_ref))return err('not_authorised');
   const previous=executionFor(r),predecessor=continuationFor(r.request_id);
   const anchor=name==='workforce_execute'||!previous?.threadId?(predecessor&&find(c,predecessor)):r;
   const anchorReceipt=anchor&&executionFor(anchor);
   const delegated=!c.runner&&session?.status==='accepted'&&anchor&&sessionOf(anchor)===sessionId&&anchorReceipt?.threadId&&anchorReceipt?.turnId&&anchorReceipt.executor?.accountRef&&typeof own.collaborate==='function'&&(r.recipient===c.subject||collaborationAllowed(session));
   if(!delegated&&(r.recipient!==c.subject||!own.callTool))return err('not_authorised');
   if(c.runner&&(!session||!runnerEnabled(session)))return err('not_authorised');
   if(c.runner&&session&&grantFailureFor(session))return result({status:'reauthorisation_required',sessionId,recovery:recoveryView(session)},true);
   if(session&&name!=='workforce_execution'&&session.status!=='accepted')return err('session_not_active');
   const authority=session??r,decision=decisionRead.get(authority.request_id);
   if(!decision||decision.decision!=='accept'||decision.recipient!==r.recipient||decision.brief_digest!==authority.brief_digest||decision.issuer!==c.issuer)return err('not_authorised');
   // Match the accepted repository-reference contract used by intake and pins.
   if(r.project_ref.length>4096)return err('native_project_id_required');
   if(name==='workforce_execute'&&!previous&&r.status!=='accepted')return err('invalid_transition');
   if(busy.has(r.request_id))return err('execution_in_progress');
   busy.add(r.request_id);
   try {
     if(name==='workforce_execute'&&previous)return result(previous,!['accepted','pending'].includes(previous.status));
     if(name!=='workforce_execute'&&!previous&&!(name==='workforce_execution'&&(claimFor(r.request_id)?.dispatch_intent||delegated&&continuationFor(r.request_id))))return err('execution_not_commissioned');
     const op=name==='workforce_execute'?'member_commission':name==='workforce_resume'?'member_resume':'member_result';
     const binding=graphFor(r);
     const mode=session?sessionMode(sessionId):'review';
     const goalSelected=nativeGoal||Boolean(db.prepare('SELECT native_goal FROM work_session_job_options WHERE request_id=?').get(r.request_id)?.native_goal);
     const args=op==='member_commission'?{requestId:r.request_id,projectId:r.project_ref,brief:r.brief,...(goalSelected?{nativeGoal:true}:{}),...(predecessor?{continueFrom:predecessor}:{}),...(mode==='implement'?{executionMode:mode}:{}),...(binding?{taskgraph:binding}:{})}:{requestId:r.request_id};
     if(!allowed(c))return err('not_authorised');
     if(sessionId&&name!=='workforce_execution'&&find(c,sessionId)?.status!=='accepted')return err('session_not_active');
     if(binding&&name!=='workforce_execution'){
       if(!claimFor(r.request_id))return err('taskgraph_claim_unavailable');
       // Persist intent before crossing the native process boundary. Even a
       // transport timeout or restart cannot free this claim for another worker.
       db.prepare('UPDATE work_taskgraph_claims SET dispatch_intent=1 WHERE request_id=?').run(r.request_id);
     }
     const out=delegated?await own.collaborate(r.recipient,{authority:{sessionId,requestId:anchor.request_id,sender:r.sender,recipient:r.recipient,projectRef:r.project_ref,threadId:anchorReceipt.threadId,turnId:anchorReceipt.turnId,accountRef:anchorReceipt.executor.accountRef},operation:op==='member_commission'?'continue':op==='member_resume'?'resume':'result',arguments:args}):await own.callTool(c,c.runner?{name:op==='member_commission'?'member_runner_commission':op==='member_resume'?'member_runner_resume':'member_runner_result',arguments:{...args,sessionId}}:{name:op,arguments:args});
     const n=out?.structuredContent;
     if(!n||n.requestId!==r.request_id||n.projectId!==r.project_ref||typeof n.status!=='string')return err('native_execution_unavailable');
     if(!allowed(c)||delegated&&(find(c,sessionId)?.status!=='accepted'||r.recipient!==c.subject&&!collaborationAllowed(find(c,sessionId))))return err('not_authorised');
     // Native broker independently validates the original recipient's bearer and
     // project access. Store only native receipt identifiers/status; the full
     // result remains private until the recipient explicitly reports it.
     const member=bySubject(r.recipient)?.username;
     if(n.executor?.member&&n.executor.member!=='unlabelled'&&n.executor.member!==member)return err('native_executor_conflict');
     if(n.executionMode&&n.executionMode!==mode)return err('native_execution_mode_conflict');
     if(predecessor){
       const prior=executionFor(find(c,predecessor));
       if(n.continueFrom!==predecessor||!prior?.threadId||n.threadId&&n.threadId!==prior.threadId||n.turnId&&n.turnId===prior.turnId)return err('native_continuation_conflict');
     }
     const executor={member:member??'former-member',...(n.executor?.provider==='chatgpt'&&/^codex-[a-f0-9]{12}$/.test(n.executor.accountRef??'')?{provider:'chatgpt',accountRef:n.executor.accountRef,accountEvidence:n.turnId?'retained_native_dispatch':'native_owner_observed'}:{accountEvidence:'not_observed'})};
     if(previous?.executor?.accountRef&&executor.accountRef!==previous.executor.accountRef)return err('native_executor_conflict');
     const evidence=n.executionEvidence;
     const executionEvidence=evidence&&['commandCount','successfulCommands','failedCommands','fileChangeCount'].every(k=>Number.isSafeInteger(evidence[k])&&evidence[k]>=0)?Object.fromEntries(['commandCount','successfulCommands','failedCommands','fileChangeCount'].map(k=>[k,evidence[k]])):null;
     const receipt={requestId:n.requestId,...(predecessor?{continueFrom:predecessor}:{}),...(executionEvidence?{executionEvidence}:{}),projectId:n.projectId,...(typeof n.nativeProjectId==='string'&&n.nativeProjectId.length<=128?{nativeProjectId:n.nativeProjectId}:{}),status:n.status,executionMode:mode,executor,...(n.nativeGoal===true?{nativeGoal:true}:{}),...(typeof n.goalStatus==='string'?{goalStatus:n.goalStatus}:{}),...(typeof n.assignmentStatus==='string'?{assignmentStatus:n.assignmentStatus}:{}),...(typeof n.completionTurnId==='string'?{completionTurnId:n.completionTurnId}:{}),...(Array.isArray(n.goalTurnIds)&&n.goalTurnIds.every(x=>typeof x==='string')?{goalTurnIds:n.goalTurnIds.slice(0,128)}:{}),...(n.assignmentStatus==='complete'?{deliveryStatus:'needs_review'}:n.turnStatus==='completed'?{deliveryStatus:'needs_review'}:{}),...(typeof n.readback==='string'?{readback:n.readback}:{}),threadId:n.threadId??null,turnId:n.turnId??null,...(typeof n.turnStatus==='string'?{turnStatus:n.turnStatus}:{}),...(blockedReasons.has(n.failureCode)?{failureCode:n.failureCode}:{}),...(n.status==='pending'?{reason:n.reason??null,resumable:n.resumable===true}:{})};
     if(previous?.nativeProjectId&&receipt.nativeProjectId!==previous.nativeProjectId)return err('native_project_binding_conflict');
     if(previous?.threadId&&receipt.threadId!==previous.threadId||previous?.turnId&&receipt.turnId!==previous.turnId)return err('native_receipt_conflict');
     if(binding){
       if(!sameTaskGraph(binding,n.taskgraph))return err('native_taskgraph_binding_conflict');
       receipt.taskgraph=binding;
       if(Number.isSafeInteger(n.taskgraphVerifiedAt))receipt.taskgraphVerifiedAt=previous?.taskgraphVerifiedAt??n.taskgraphVerifiedAt;
       if(n.turnId&&Number.isSafeInteger(receipt.taskgraphVerifiedAt))receipt.firstTurnObservedAt=previous?.firstTurnObservedAt??now();
     }
     if(binding) {
       const sameObservation=previous&&['status','threadId','turnId','turnStatus','reason','failureCode','resumable','taskgraphVerifiedAt','goalStatus','assignmentStatus','completionTurnId'].every(k=>receipt[k]===previous[k])&&JSON.stringify(receipt.goalTurnIds??[])===JSON.stringify(previous.goalTurnIds??[]);
       receipt.observedAt=sameObservation&&Number.isSafeInteger(previous.observedAt)?previous.observedAt:now();
     }
     db.exec('BEGIN IMMEDIATE');
     try{
       executionWrite.run(r.request_id,JSON.stringify(receipt));
       if(delegated&&name==='workforce_execution'&&receipt.readback==='native_history_verified'&&graphTerminal.has(receipt.turnStatus)&&r.status==='accepted'){
        // Terminal native execution is not product/human acceptance.
        const outcome=receipt.turnStatus==='completed'?'completed':'failed';
        change.run(outcome,'Native turn '+receipt.turnStatus+'; delivery review remains with the commissioner.',now(),r.request_id,r.issuer,'accepted',r.sender,r.recipient);
        collaboration.finish(r.request_id);
       }
       if(binding&&(receipt.nativeGoal&&receipt.assignmentStatus==='complete'||receipt.turnId&&graphTerminal.has(receipt.turnStatus)||!receipt.threadId&&!receipt.turnId&&graphPreflightTerminal.has(receipt.status)))releaseClaim(r.request_id);
       db.exec('COMMIT');
     }catch(e){db.exec('ROLLBACK');throw e}

     const reason=blockedReasons.has(n.failureCode)?n.failureCode:blockedReasons.has(n.reason)?n.reason:blockedReasons.has(n.status)?n.status:blockedReasons.has(n.turnStatus)?n.turnStatus:null;
     if(session&&reason&&find(c,sessionId)?.status==='accepted')recordAdmission(session,'blocked',reason);
     else if(session&&receipt.turnId&&receipt.readback==='native_history_verified'&&['native_reconciliation_required','native_observation_unavailable','native_dispatch_unavailable'].includes(admissionFor(sessionId).reason)&&find(c,sessionId)?.status==='accepted')
       recordAdmission(session,'unknown','admission_refresh_required');
     // Native admission already checked the actual worker; a successful start
     // or resume refreshes the session observation without a third RPC.
     else if(session&&['workforce_execute','workforce_resume'].includes(name)&&n.status==='accepted'&&n.turnId&&find(c,sessionId)?.status==='accepted'&&admissionFor(sessionId).status!=='blocked')recordAdmission(session,'available','native_admitted');
     return result({...receipt,...(session?{admission:admissionFor(sessionId),recovery:recoveryView(find(c,sessionId)??session)}:{}),...(name==='workforce_execution'&&typeof n.output==='string'?{output:n.output}:{})},out.isError===true||Boolean(reason)||n.turnStatus==='failed'||n.turnStatus==='interrupted');
   }catch{return err('native_execution_unavailable');}finally{busy.delete(r.request_id);}
 }
 const runnerBusy=new Set(),tick=createSessionTick({now});
 function createRunnerChallenge(c,sessionId){
   const root=find(c,sessionId);
   if(!allowed(c)||c.runner||!root||!isSession(root)||root.status!=='accepted'||root.recipient!==c.subject)return err('not_authorised');
   const d=decisionRead.get(root.request_id);
   if(!d||d.decision!=='accept'||d.recipient!==c.subject||d.brief_digest!==root.brief_digest)return err('not_authorised');
   const challenge=randomBytes(32).toString('base64url');
   db.prepare('DELETE FROM work_session_runner_challenge WHERE expires_at<=? OR (session_id=? AND subject=?)').run(now(),sessionId,c.subject);
   db.prepare('INSERT INTO work_session_runner_challenge VALUES(?,?,?,?,?)').run(digest(challenge),sessionId,c.subject,root.brief_digest,now()+600000);
   return result({sessionId,challenge,subject:c.subject});
 }
 async function activateRunner(c,root,challenge,own){
   if(!c.runner||root.recipient!==c.subject||root.status!=='accepted'||!own?.callTool||typeof challenge!=='string')return err('not_authorised');
   const key=digest(challenge);
   const ch=db.prepare('SELECT * FROM work_session_runner_challenge WHERE challenge_hash=?').get(key);
   if(!ch||ch.session_id!==root.request_id||ch.subject!==c.subject||ch.brief_digest!==root.brief_digest||ch.expires_at<=now())return err('not_authorised');
   if(!runnerEnabled(root)&&db.prepare('SELECT 1 FROM work_session_jobs j JOIN work_request_execution e ON e.request_id=j.request_id WHERE j.session_id=? LIMIT 1').get(root.request_id))return err('manual_execution_already_started');
   // Pin the member's actual native owner and exact project locally.
   const native=await own.callTool(c,{name:'member_runner_pin',arguments:{sessionId:root.request_id,projectId:root.project_ref}});
   if(native?.isError||native?.structuredContent?.pinned!==true){
     if(!allowed(c)||find(c,root.request_id)?.status!=='accepted')return err('session_not_active');
     const reason=native?.structuredContent?.status;
     if(!grantFailureFor(root)&&!['native_reconciliation_required','native_dispatch_unavailable','native_observation_unavailable'].includes(admissionFor(root.request_id).reason))
       recordAdmission(root,'blocked',['account_mismatch','effective_scope_mismatch'].includes(reason)?reason:'native_project_or_owner_unavailable');
     return result({status:'native_project_or_owner_unavailable',recovery:recoveryView(root)},true);
   }
   if(!allowed(c)||find(c,root.request_id)?.status!=='accepted')return err('session_not_active');
   const activationId=randomUUID();
   db.exec('BEGIN IMMEDIATE');
   try{
     if(db.prepare('DELETE FROM work_session_runner_challenge WHERE challenge_hash=? AND expires_at>?').run(key,now()).changes!==1){db.exec('ROLLBACK');return err('not_authorised');}
     db.prepare('INSERT INTO work_session_runner VALUES(?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET subject=excluded.subject,brief_digest=excluded.brief_digest,enabled_at=excluded.enabled_at,last_seen=excluded.last_seen').run(root.request_id,c.subject,root.brief_digest,now(),now());
     db.prepare('INSERT INTO work_session_activation VALUES(?,?) ON CONFLICT(session_id) DO UPDATE SET activation_id=excluded.activation_id').run(root.request_id,activationId);
     db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
   const status=native.structuredContent.status;
   if(['native_reconciliation_required','native_dispatch_unavailable','native_observation_unavailable'].includes(admissionFor(root.request_id).reason)){}
   else if(status==='ordinary_allowed')recordAdmission(root,'available','native_admitted');
   else if(blockedReasons.has(status))recordAdmission(root,'blocked',status);
   else recordAdmission(root,'unknown','admission_unavailable');
   return result({sessionId:root.request_id,activated:true,activationId});
 }
 async function runnerTick(c,root,own){
   if(!c.runner||root.recipient!==c.subject||!runnerEnabled(root)||!own?.callTool)return err('not_authorised');
   if(root.status!=='accepted')return result({status:'closed',nextDelayMs:null});
   if(runnerBusy.has(root.request_id))return result({status:'busy',nextDelayMs:5000});
   runnerBusy.add(root.request_id);
   try{
   if(grantFailureFor(root)){
     // This call already passed current resource-specific Pocket ID
     // authentication. A prior token failure is an observation, not a second
     // consent gate. Recheck the original native pin before resuming.
     const observed=await own.callTool(c,{name:'member_runner_admission',arguments:{sessionId:root.request_id,projectId:root.project_ref}});
     if(observed?.isError||observed?.structuredContent?.pinned!==true){
       recordAdmission(root,'blocked',observed?.structuredContent?.status==='account_mismatch'?'account_mismatch':'native_project_or_owner_unavailable');
       return result({status:'binding_unavailable',nextDelayMs:30000},true);
     }
     if(!allowed(c)||find(c,root.request_id)?.status!=='accepted')return err('session_not_active');
     db.prepare('UPDATE work_session_activation SET activation_id=? WHERE session_id=?').run(randomUUID(),root.request_id);
   }
     db.prepare('UPDATE work_session_runner SET last_seen=? WHERE session_id=?').run(now(),root.request_id);
     const live=()=>allowed(c)&&find(c,root.request_id)?.status==='accepted'&&runnerEnabled(root)&&!grantFailureFor(root);
     const row=j=>find(c,j.requestId);
     const act=(j,n)=>live()&&row(j)?executeOwn(c,row(j),n,own):err('session_not_active');
     const collaborative=collaborationAllowed(root);
     const currentJobs=()=>db.prepare("SELECT r.* FROM work_requests r JOIN work_session_jobs j ON j.request_id=r.request_id WHERE j.session_id=? AND r.status='accepted' ORDER BY r.created_at,r.request_id").all(root.request_id);
     if(collaborative){
       const candidate=currentJobs().find(r=>collaboration.due(r.request_id,executionFor(r)));
       if(candidate){
         const relay=await collaboration.relay({requestId:candidate.request_id,sessionId:root.request_id,receipt:executionFor(candidate),live,call:(name,args)=>own.callTool(c,{name,arguments:args})});
         if(relay.status!=='activity_unavailable')return result({...relay,nextDelayMs:1000,activationId:activationRead.get(root.request_id)?.activation_id});
       }
     }
     const out=await tick({
       session:view(root),
       readJobs:()=>currentJobs().map(r=>({...summary(r),executionReceipt:executionFor(r),dispatchIntent:Boolean(claimFor(r.request_id)?.dispatch_intent)})),
       refresh:()=>live()?refreshAdmission(c,root,own):err('session_not_active'),
       execute:j=>act(j,'workforce_execute'),observe:j=>act(j,'workforce_execution'),resume:j=>act(j,'workforce_resume'),
       finishJob:(j,outcome,report)=>{const r=row(j);if(live()&&r?.status==='accepted'){change.run(outcome,report,now(),r.request_id,r.issuer,'accepted',r.sender,r.recipient);if(collaborative)collaboration.finish(r.request_id);}},
       finishSession:()=>{
         if(!live()||!closingRead.get(root.request_id))return;
         const counts=db.prepare("SELECT r.status,count(*) n FROM work_requests r JOIN work_session_jobs j ON j.request_id=r.request_id WHERE j.session_id=? GROUP BY r.status").all(root.request_id);
         if(counts.some(r=>r.status==='accepted'))return;
         const report='Native session finished. '+(counts.map(r=>r.n+' '+r.status).join(', ')||'No jobs.')+'. Read individual job reports for details.';
         change.run(counts.some(r=>r.status==='failed')?'failed':'completed',report,now(),root.request_id,root.issuer,'accepted',root.sender,root.recipient);
       }
     });
     return result({...out,...(collaborative&&out.nextDelayMs!==null&&currentJobs().some(r=>executionFor(r)?.turnId&&!graphTerminal.has(executionFor(r)?.turnStatus))?{nextDelayMs:Math.min(out.nextDelayMs??30000,5000)}:{}),activationId:activationRead.get(root.request_id)?.activation_id});
   }finally{runnerBusy.delete(root.request_id);}
 }
 const names=new Set(definitions.map(t=>t.name));
 return {
  names,close:()=>db.close(),recordGrantFailure,
  recordStandalone(c,params,out){return allowed(c)?standalonePublication(c,params,out):null},
  pendingNotifications(){
    if(!isCurrent())return [];
    const recovery=db.prepare("SELECT f.session_id AS requestId,f.subject,'reauthorise' AS stage,f.activation_id AS incident FROM work_session_grant_failures f JOIN work_session_activation a ON a.session_id=f.session_id AND a.activation_id=f.activation_id JOIN work_requests r ON r.request_id=f.session_id WHERE f.acknowledged=0 AND r.status='accepted' ORDER BY f.observed_at").all().filter(e=>bySubject(e.subject)).slice(0,16);
    const other=db.prepare('SELECT request_id AS requestId,subject,stage FROM work_notification_outbox WHERE acknowledged=0 AND EXISTS(SELECT 1 FROM work_sessions s WHERE s.session_id=work_notification_outbox.request_id) ORDER BY rowid').all().filter(e=>bySubject(e.subject)).slice(0,32-recovery.length);
    return [...recovery,...other].map(e=>({...e}));
  },
  acknowledgeNotification(e){
    if(e.stage==='reauthorise')db.prepare('UPDATE work_session_grant_failures SET acknowledged=1 WHERE session_id=? AND subject=? AND activation_id=?').run(e.requestId,e.subject,e.incident);
    else db.prepare('UPDATE work_notification_outbox SET acknowledged=1 WHERE request_id=? AND subject=? AND stage=?').run(e.requestId,e.subject,e.stage);
  },
  createRunnerChallenge,
  decideInBrowser:(c,args)=>decide(c,args,'browser'),
  async listTools(c){return {tools:allowed(c)?definitions.filter(t=>c.runner?runnerOps.has(t.name):!runnerOps.has(t.name)):[]}},
  async callTool(c,{name,arguments:a={}}={},own=null){
   if(!allowed(c)||!names.has(name)||Boolean(c.runner)!==runnerOps.has(name))return err('not_authorised');
   if(['workforce_execute','workforce_session_job'].includes(name)?Object.hasOwn(a,'nativeGoal')&&typeof a.nativeGoal!=='boolean':Object.hasOwn(a,'nativeGoal'))return err('invalid_request');
   try{
    if(name==='workforce_runner_activate'&&exact(a,['sessionId','challenge'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);return root&&isSession(root)?activateRunner(c,root,a.challenge,own):err('not_found');
    }
    if(name==='workforce_runner_tick'&&exact(a,['sessionId'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);return root&&isSession(root)?runnerTick(c,root,own):err('not_found');
    }
    if(name==='workforce_recovery'&&exact(a,['sessionId'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);return root&&isSession(root)?result(recoveryView(root)):err('not_found');
    }
    if(name==='workforce_session_finish'&&exact(a,['sessionId'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);
      if(!root||!isSession(root)||root.status!=='accepted')return err('not_authorised');
      db.prepare('INSERT OR IGNORE INTO work_session_closure VALUES(?,?)').run(root.request_id,now());
      return result(view(root));
    }
    if(name==='workforce_members'&&exact(a,[]))return result({members:policy.members.map(m=>({username:m.username,isYou:m.subject===c.subject}))});
    if(name==='workforce_inbox'&&exact(a,[])){
      const rows=db.prepare('SELECT * FROM work_requests WHERE issuer=? AND (sender=? OR recipient=?) AND NOT EXISTS(SELECT 1 FROM work_session_jobs j WHERE j.request_id=work_requests.request_id) ORDER BY updated_at DESC, request_id LIMIT 101').all(policy.issuer,c.subject,c.subject);
      return result({requests:rows.slice(0,100).map(summary),more:rows.length>100});
    }
    if(name==='workforce_request'){
      if((!['requestId','recipient','projectRef','brief'].every(k=>Object.hasOwn(a,k))||Object.keys(a).some(k=>!['requestId','recipient','projectRef','brief','shareTaskGraphEvidence','shareWorkerActivity','executionMode'].includes(k))||Object.hasOwn(a,'shareTaskGraphEvidence')&&typeof a.shareTaskGraphEvidence!=='boolean'||Object.hasOwn(a,'shareWorkerActivity')&&typeof a.shareWorkerActivity!=='boolean'||Object.hasOwn(a,'executionMode')&&!validExecutionMode(a.executionMode))||!uuid(a.requestId)||!bounded(a.recipient,32)||!bounded(a.projectRef,4096)||!bounded(a.brief,16000))return err('invalid_request');
      const target=byName(a.recipient);
      if(!target||target.subject===c.subject)return err('recipient_unavailable');
      const mode=a.executionMode??'review';
      const brief=a.brief+(mode==='implement'?implementationNotice:'')+(a.shareTaskGraphEvidence?publicationNotice:'')+(a.shareWorkerActivity?collaborationNotice:'');
      if(brief.length>16000)return err('invalid_request');
      const h=digest([a.projectRef,brief,target.subject]),at=now();
      const legacyHash=a.shareWorkerActivity?digest([a.projectRef,brief.slice(0,-collaborationNotice.length)+legacyCollaborationNotice,target.subject]):h;
      const sameBrief=r=>r.brief_digest===h||r.brief_digest===legacyHash;
      // The original workforce_request shape now opens a session, not a job.
      // A session root never commissions a native turn.
      db.exec('BEGIN IMMEDIATE');
      try{
        const previous=read.get(a.requestId,policy.issuer);
        if(!previous){
          const active=db.prepare("SELECT r.* FROM work_requests r JOIN work_sessions s ON s.session_id=r.request_id WHERE r.issuer=? AND r.sender=? AND r.recipient=? AND r.project_ref=? AND r.status IN ('pending','accepted')").all(policy.issuer,c.subject,target.subject,a.projectRef);
          const existing=active.find(r=>sameBrief(r)&&sessionMode(r.request_id)===mode&&pulseConsent(r.request_id)===Boolean(a.shareTaskGraphEvidence)&&collaboration.shared(r.request_id)===Boolean(a.shareWorkerActivity));
          if(existing){db.exec('COMMIT');return result({...view(existing),reused:true});}
          // An independent objective may have its own acceptance. Routine
          // in-scope child work continues to reuse the existing acceptance.
          db.prepare('INSERT INTO work_sessions VALUES(?)').run(a.requestId);
          db.prepare("INSERT INTO work_requests VALUES(?,?,?,?,?,?,?,'pending',NULL,?,?)").run(a.requestId,policy.issuer,c.subject,target.subject,a.projectRef,brief,h,at,at);
          if(mode==='implement')db.prepare('INSERT INTO work_session_implementation VALUES(?)').run(a.requestId);
          if(a.shareTaskGraphEvidence)db.prepare('INSERT INTO work_session_pulse_consent VALUES(?)').run(a.requestId);
          if(a.shareWorkerActivity)collaboration.enable(a.requestId);
        }
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      const r=find(c,a.requestId);
      return r&&isSession(r)&&r.sender===c.subject&&r.recipient===target.subject&&sameBrief(r)&&sessionMode(r.request_id)===mode&&pulseConsent(r.request_id)===Boolean(a.shareTaskGraphEvidence)&&collaboration.shared(r.request_id)===Boolean(a.shareWorkerActivity)?result(view(r)):err('request_conflict');
    }
    if(name==='workforce_session_read'&&(exact(a,['sessionId'])||exact(a,['sessionId','offset'])&&Number.isSafeInteger(a.offset)&&a.offset>=0&&a.offset<=1000000)&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);if(!root||!isSession(root))return err('not_found');
      const rows=db.prepare('SELECT r.* FROM work_requests r JOIN work_session_jobs j ON j.request_id=r.request_id WHERE j.session_id=? ORDER BY r.created_at,r.request_id LIMIT 101 OFFSET ?').all(root.request_id,a.offset??0);
      return result({...view(root),jobs:rows.slice(0,100).map(r=>({...summary(r),executionReceipt:executionFor(r),...jobProgress(r)})),more:rows.length>100,nextOffset:rows.length>100?(a.offset??0)+100:null});
    }
    if(name==='workforce_session_admission'&&exact(a,['sessionId'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);
      if(!root||!isSession(root))return err('not_found');
      return refreshAdmission(c,root,own);
    }
    if(name==='workforce_session_revoke'&&exact(a,['sessionId'])&&uuid(a.sessionId)){
      const root=find(c,a.sessionId);if(!root||!isSession(root))return err('not_found');
      if(root.status==='cancelled')return result(view(root));
      if(!['pending','accepted'].includes(root.status))return err('invalid_transition');
      db.exec('BEGIN IMMEDIATE');
      try{
        if(change.run('cancelled',null,now(),root.request_id,root.issuer,root.status,root.sender,root.recipient).changes!==1){db.exec('ROLLBACK');return err('request_changed');}
        db.prepare("UPDATE work_requests SET status='cancelled',updated_at=? WHERE status='accepted' AND request_id IN (SELECT c.request_id FROM work_taskgraph_claims c JOIN work_session_jobs j ON j.request_id=c.request_id WHERE j.session_id=? AND c.dispatch_intent=0)").run(now(),root.request_id);
        db.prepare('DELETE FROM work_taskgraph_claims WHERE dispatch_intent=0 AND request_id IN (SELECT request_id FROM work_session_jobs WHERE session_id=?)').run(root.request_id);
        collaboration.finishSession(root.request_id);
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e}

      return result(view(find(c,a.sessionId)));
    }
    if(name==='workforce_session_job'&&['requestId','sessionId','brief'].every(k=>Object.hasOwn(a,k))&&!Object.keys(a).some(k=>!['requestId','sessionId','brief','taskgraph','continueFrom','nativeGoal'].includes(k))&&(!Object.hasOwn(a,'nativeGoal')||typeof a.nativeGoal==='boolean')&&(!Object.hasOwn(a,'taskgraph')||validTaskGraph(a.taskgraph))&&(!Object.hasOwn(a,'continueFrom')||uuid(a.continueFrom)&&a.continueFrom!==a.requestId)&&uuid(a.requestId)&&uuid(a.sessionId)&&bounded(a.brief,16000)){
      const root=find(c,a.sessionId);
      const parent=a.continueFrom&&find(c,a.continueFrom);
      if(!root||!isSession(root)||root.sender!==c.subject&&!(root.recipient===c.subject&&parent?.brief===a.brief&&sessionOf(parent)===root.request_id))return err('not_authorised');
      const binding=a.taskgraph?canonicalTaskGraph(a.taskgraph):null;
      if(root.status==='accepted'&&parent&&sessionOf(parent)===root.request_id&&executionFor(parent)?.threadId&&!graphTerminal.has(executionFor(parent).turnStatus))await executeOwn(c,parent,'workforce_execution',own);
      if(find(c,a.sessionId)?.status!=='accepted')return err('session_not_active');
      const h=digest([root.project_ref,a.brief,root.recipient,...(binding?[binding]:[]),...(a.continueFrom?[{continueFrom:a.continueFrom}]:[]),...(a.nativeGoal===true?[{nativeGoal:true}]:[])]),at=now();
      db.exec('BEGIN IMMEDIATE');
      try{
        const previous=read.get(a.requestId,policy.issuer);
        if(!previous){
          if(closingRead.get(root.request_id)){db.exec('ROLLBACK');return err('session_closing');}
          if(a.continueFrom){
            const parent=find(c,a.continueFrom),prior=parent&&executionFor(parent),priorGraph=parent&&graphFor(parent);
            if(!parent||sessionOf(parent)!==root.request_id||!prior?.threadId||!prior.turnId||Boolean(priorGraph)!==Boolean(binding)||priorGraph&&(priorGraph.projectId!==binding.projectId||priorGraph.taskId!==binding.taskId)){db.exec('ROLLBACK');return err('continuation_binding_mismatch');}
            const existing=successorFor(parent.request_id);
            if(existing){db.exec('ROLLBACK');return result({status:'continuation_exists',requestId:existing},true);}
            db.prepare('INSERT INTO work_job_continuations VALUES(?,?)').run(a.requestId,parent.request_id);
          }
          // The session decision authorises recording routine work. Native
          // admission, provider limits and recovery still govern execution.
          // A stale observation must not force the commissioner to resubmit.
          if(binding){
            const existing=db.prepare('SELECT request_id FROM work_taskgraph_claims WHERE project_id=? AND task_id=?').get(binding.projectId,binding.taskId);
            if(existing){db.exec('ROLLBACK');return err('taskgraph_attempt_active');}
            db.prepare('INSERT INTO work_taskgraph_bindings VALUES(?,?)').run(a.requestId,JSON.stringify(binding));
            db.prepare('INSERT INTO work_taskgraph_claims VALUES(?,?,?,?,0)').run(binding.projectId,binding.taskId,a.requestId,at);
          }
          db.prepare('INSERT INTO work_session_jobs VALUES(?,?)').run(a.requestId,root.request_id);
          db.prepare('INSERT INTO work_session_job_options VALUES(?,?)').run(a.requestId,a.nativeGoal===true?1:0);
          db.prepare("INSERT INTO work_requests VALUES(?,?,?,?,?,?,?,'accepted',NULL,?,?)").run(a.requestId,root.issuer,root.sender,root.recipient,root.project_ref,a.brief,h,at,at);
        }
        const r=find(c,a.requestId);
        if(!r||sessionOf(r)!==root.request_id||r.brief_digest!==h||(continuationFor(r.request_id)??null)!==(a.continueFrom??null)||!sameTaskGraph(binding,graphFor(r))){db.exec('ROLLBACK');return err('request_conflict');}
        db.exec('COMMIT');return result(view(r));
      }catch(e){db.exec('ROLLBACK');throw e;}
    }
    if(!uuid(a?.requestId))return err('invalid_request');
    const r=find(c,a.requestId);
    if(!r)return err('not_found');
    if(name==='workforce_task_withdraw'&&exact(a,['requestId'])){
      if(!graphFor(r)||!sessionOf(r))return err('taskgraph_job_required');
      if(r.status==='cancelled')return result(view(r));
      if(r.status!=='accepted'||claimFor(r.request_id)?.dispatch_intent||executionFor(r)||busy.has(r.request_id))return err('taskgraph_native_reconciliation_required');
      db.exec('BEGIN IMMEDIATE');
      try{
        if(change.run('cancelled',null,now(),r.request_id,r.issuer,'accepted',r.sender,r.recipient).changes!==1){db.exec('ROLLBACK');return err('request_changed')}
        releaseClaim(r.request_id);db.exec('COMMIT');
        return result(view(find(c,r.request_id)));
      }catch(e){db.exec('ROLLBACK');throw e}
    }
    if(name==='workforce_activity'||name==='workforce_steer'){
      const sid=sessionOf(r),root=sid?find(c,sid):null;
      if(!collaborationAllowed(root))return err('not_authorised');
      const receipt=executionFor(r);
      const live=()=>allowed(c)&&collaborationAllowed(find(c,sid))&&find(c,sid)?.status==='accepted';
      const direct=typeof own?.collaborate==='function'&&receipt?.threadId&&receipt?.turnId&&receipt?.executor?.accountRef;
      const relay=(options={})=>collaboration.relay({requestId:r.request_id,sessionId:sid,receipt,live,...options,call:(op,args)=>{
       const {sessionId,...arguments_}=args;
       return own.collaborate(root.recipient,{authority:{sessionId:sid,requestId:r.request_id,sender:root.sender,recipient:root.recipient,projectRef:r.project_ref,threadId:receipt.threadId,turnId:receipt.turnId,accountRef:receipt.executor.accountRef},operation:op==='member_runner_activity'?'activity':'steer',arguments:arguments_});
      }});
      if(name==='workforce_activity'&&exact(a,['requestId'])){
       if(direct&&live()&&collaboration.due(r.request_id,receipt))await relay({observeOnly:true});
       if(direct&&live()&&r.status==='accepted'&&graphTerminal.has(collaboration.view(r.request_id).activity?.latestTurnStatus))await executeOwn(c,r,'workforce_execution',own);
       if(!collaborationAllowed(find(c,sid)))return err('not_authorised');
       return result({requestId:r.request_id,sessionId:sid,executionReceipt:executionFor(r),...collaboration.view(r.request_id),runnerEnabled:runnerEnabled(root),recovery:recoveryView(root)});
      }
      if(name!=='workforce_steer'||!exact(a,['requestId','expectedTurnId','messageId','message'])||!uuid(a.expectedTurnId)||!uuid(a.messageId)||!bounded(a.message,8000)||root.status!=='accepted'||r.status!=='accepted'||root.recipient===c.subject&&!direct)return err('not_authorised');
      const q=collaboration.queue(r.request_id,receipt,a);
      if(direct&&q.status==='queued')await relay({messageId:a.messageId});
      const observed=direct&&q.status==='queued'?collaboration.view(r.request_id).interventions.find(m=>m.messageId===a.messageId):null;
      return result(observed??q,!['queued','accepted','dispatching_or_unconfirmed','unconfirmed','not_delivered'].includes((observed??q).status));
    }
    if(name==='workforce_task_evidence'&&exact(a,['requestId']))return result(await taskGraphEvidence(graphFor(r),executionFor(r),r.request_id));
    if(name==='workforce_read'&&exact(a,['requestId']))return result(view(r));
    if(name==='workforce_resume'&&exact(a,['requestId'])&&sessionOf(r)&&executionFor(r)?.turnId&&!executionFor(r).nativeGoal){
      let next=successorFor(r.request_id);
      if(!next){
        const observed=await executeOwn(c,r,'workforce_execution',own),n=observed.structuredContent;
        if(!graphTerminal.has(n?.turnStatus)||n.readback!=='native_history_verified')return observed;
        const binding=graphFor(r),created=await this.callTool(c,{name:'workforce_session_job',arguments:{requestId:randomUUID(),sessionId:sessionOf(r),brief:r.brief,continueFrom:r.request_id,...(binding?{taskgraph:binding}:{})}},own);
        next=successorFor(r.request_id);if(!next)return created;
      }
      const child=find(c,next);return executeOwn(c,child,executionFor(child)?.status==='pending'?'workforce_resume':'workforce_execute',own);
    }
    if(nativeOps.has(name)&&(name==='workforce_execute'?exact(a,['requestId'])||exact(a,['requestId','nativeGoal']):exact(a,['requestId'])))return executeOwn(c,r,name,own,a.nativeGoal===true);
    let next,report=null,from;
    if(name==='workforce_accept'&&exact(a,['requestId','decision'])&&['accept','decline'].includes(a.decision)){
      return decide(c,a,'mcp');
    }else if(name==='workforce_report'&&exact(a,['requestId','outcome','report'])&&['completed','failed'].includes(a.outcome)&&bounded(a.report,16000)){
      if(r.recipient!==c.subject)return err('not_authorised');
      if(isSession(r)&&db.prepare("SELECT 1 FROM work_session_jobs j JOIN work_requests r ON r.request_id=j.request_id WHERE j.session_id=? AND r.status='accepted' LIMIT 1").get(r.request_id))return err('session_has_open_jobs');
      if(claimFor(r.request_id)?.dispatch_intent)return err('taskgraph_native_reconciliation_required');
      next=a.outcome;report=a.report;from='accepted';
    }else if(name==='workforce_cancel'&&exact(a,['requestId'])){
      if(r.sender!==c.subject)return err('not_authorised');
      next='cancelled';from='pending';
    }else return err('invalid_request');
    if(r.status===next&&r.report===report)return result(view(r));
    if(r.status!==from||!isCurrent())return err('invalid_transition');
    db.exec('BEGIN IMMEDIATE');
    try{
      if(change.run(next,report,now(),r.request_id,r.issuer,from,r.sender,r.recipient).changes!==1){db.exec('ROLLBACK');return err('request_changed');}
      db.prepare('DELETE FROM work_taskgraph_claims WHERE request_id=? AND dispatch_intent=0').run(r.request_id);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}

    return result(view(find(c,a.requestId)));
   }catch{return err('work_request_unavailable')}
  }
 };
}
