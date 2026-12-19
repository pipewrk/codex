// Read-only export for the existing private Project Pulse publisher.
// Only explicitly opted-in, verified Atlas/Codex task receipts are eligible.
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {realpathSync} from 'node:fs';
import {pulseBinding} from './pulse-projects.mjs';
import {validTaskGraph,taskGraphEvidence} from './taskgraph-binding.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const statuses=new Set(['accepted','completed','failed','cancelled']);
const nativeStates=new Set(['pending','accepted','reconciliation_required','taskgraph_revision_changed','account_mismatch','effective_scope_mismatch','ordinary_blocked','spend_control_blocked','usage_unknown','unknown','unavailable','no_authorised_binding']);
const turnStates=new Set(['completed','failed','interrupted','cancelled','inProgress','in_progress','unknown','account_mismatch']);
export async function exportPulsePage({databasePath,cursor=0,limit=100}){
 if(!integer(cursor)||!integer(limit)||limit<1||limit>100)throw Error('Invalid publication page');
 const db=new DatabaseSync(databasePath,{readOnly:true});
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000; BEGIN;');
  const events=db.prepare('SELECT sequence,request_id FROM work_taskgraph_publication WHERE sequence>? ORDER BY sequence LIMIT ?').all(cursor,limit);
  const records=[];
  const lookup=db.prepare(`SELECT b.binding,r.status,r.created_at,r.updated_at,root.status AS session_status,e.receipt
   FROM work_taskgraph_bindings b
   JOIN work_requests r ON r.request_id=b.request_id
   JOIN work_session_jobs j ON j.request_id=b.request_id
   JOIN work_requests root ON root.request_id=j.session_id
   JOIN work_session_pulse_consent p ON p.session_id=root.request_id
   JOIN work_request_decisions d ON d.request_id=root.request_id AND d.decision='accept' AND d.recipient=root.recipient AND d.issuer=root.issuer AND d.brief_digest=root.brief_digest
   JOIN work_request_execution e ON e.request_id=b.request_id
   WHERE b.request_id=?`);
  const standalone=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='work_standalone_publication'").get()?db.prepare('SELECT * FROM work_standalone_publication WHERE publication_key=?'):null;
  for(const e of events){
   const solo=/^standalone:[a-f0-9]{64}$/.test(e.request_id)?standalone?.get(e.request_id):null;
   const r=solo?{...solo,status:'accepted',session_status:'accepted'}:lookup.get(e.request_id);if(!r)continue;
   const b=JSON.parse(r.binding),receipt=JSON.parse(r.receipt);
   const requestId=solo?solo.request_id:e.request_id;
   if(!validTaskGraph(b)||!pulseBinding(b)||!uuid.test(requestId)||receipt.requestId!==requestId)continue;
   if(!statuses.has(r.status)||!nativeStates.has(receipt.status)||!integer(receipt.taskgraphVerifiedAt))continue;
   const evidence=await taskGraphEvidence(b,receipt,requestId,solo?{sourceId:'atlas-codex-standalone'}:{});
   if(!['verified','bound'].includes(evidence.status))continue;
   const turnStatus=turnStates.has(receipt.turnStatus)?receipt.turnStatus:null;
   const state=turnStatus==='completed'?'needs_review':r.status==='failed'||r.status==='cancelled'||r.session_status==='cancelled'||['failed','interrupted','cancelled','account_mismatch'].includes(turnStatus)||receipt.status!=='accepted'?'blocked':'in_progress';
   // Do not include a brief, report, prompt, subject, account, token,
   // workspace path, model output or private transcript.
   records.push({sequence:e.sequence,requestId,...(solo?{publicationKey:e.request_id}:{}),binding:b,state,nativeStatus:receipt.status,turnStatus,
    verifiedAt:new Date(receipt.taskgraphVerifiedAt).toISOString(),observedAt:new Date(integer(receipt.observedAt)?receipt.observedAt:receipt.taskgraphVerifiedAt).toISOString(),ledger:evidence.ledger,...(evidence.runReference?{runReference:evidence.runReference}:{})});
  }
  db.exec('COMMIT');
  return {schemaVersion:1,records,nextCursor:events.at(-1)?.sequence??cursor,more:events.length===limit};
 }finally{db.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
 const cursor=Number(process.argv[2]??0);
 const databasePath='/var/lib/private/atlas-codex-workforce/work-requests.sqlite';
 console.log(JSON.stringify(await exportPulsePage({databasePath,cursor})));
}
