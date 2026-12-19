// Metadata-only projection from the authenticated member's own broker.
// This is an observation journal, not a second execution or consent authority.
import {createHash} from 'node:crypto';
import {validTaskGraph,sameTaskGraph,canonicalTaskGraph} from './taskgraph-binding.mjs';
import {pulseBinding} from './pulse-projects.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const states=new Set(['pending','accepted','reconciliation_required','taskgraph_revision_changed','account_mismatch','effective_scope_mismatch','ordinary_blocked','spend_control_blocked','usage_unknown','unknown','unavailable','no_authorised_binding']);
const turns=new Set(['completed','failed','interrupted','cancelled','inProgress','in_progress','unknown','account_mismatch']);
const terminal=new Set(['completed','failed','interrupted','cancelled']);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
export function standaloneKey(c,requestId){
 return 'standalone:'+createHash('sha256').update(JSON.stringify([c.issuer,c.subject,requestId])).digest('hex');
}
export function createStandalonePublication({db,now=Date.now}){
 db.exec(`CREATE TABLE IF NOT EXISTS work_standalone_publication(
 publication_key TEXT PRIMARY KEY,request_id TEXT NOT NULL,binding TEXT NOT NULL,receipt TEXT NOT NULL
 );`);
 const read=db.prepare('SELECT * FROM work_standalone_publication WHERE publication_key=?');
 const write=db.prepare('INSERT INTO work_standalone_publication VALUES(?,?,?,?) ON CONFLICT(publication_key) DO UPDATE SET receipt=excluded.receipt');
 const append=db.prepare('INSERT INTO work_taskgraph_publication(request_id) VALUES(?)');
 return (c,params,out)=>{
  if(c?.runner||!['member_commission','member_resume','member_result'].includes(params.name))return null;
  const a=params.arguments??{},n=out?.structuredContent;
  if(n?.shareTaskGraphEvidence!==true)return null;
  if(!uuid.test(a.requestId??'')||n.requestId!==a.requestId||!validTaskGraph(n.taskgraph)||!pulseBinding(n.taskgraph)||!states.has(n.status)||!integer(n.taskgraphVerifiedAt))return {status:'awaiting_verified_task'};
  if(n.threadId!==null&&!uuid.test(n.threadId??'')||n.turnId!==null&&(!uuid.test(n.turnId??'')||!n.threadId))return {status:'unavailable'};
  const key=standaloneKey(c,n.requestId),binding=canonicalTaskGraph(n.taskgraph),old=read.get(key);
  const prior=old?JSON.parse(old.receipt):null;
  if(old&&(!sameTaskGraph(binding,JSON.parse(old.binding))||old.request_id!==n.requestId||prior.threadId&&prior.threadId!==n.threadId||prior.turnId&&prior.turnId!==n.turnId||prior.taskgraphVerifiedAt!==n.taskgraphVerifiedAt))return {status:'receipt_conflict'};
  // Do not replace a known terminal observation with a later unknown or
  // transient native read error. Keep the original exact receipt identifiers.
  const turnStatus=turns.has(n.turnStatus)?n.turnStatus:null;
  if(prior?.turnId&&(!n.turnId||terminal.has(prior.turnStatus)&&turnStatus!==prior.turnStatus))return {status:'recorded',reused:true};
  const receipt={requestId:n.requestId,taskgraph:binding,taskgraphVerifiedAt:n.taskgraphVerifiedAt,status:n.status,threadId:n.threadId,turnId:n.turnId,turnStatus:turnStatus??prior?.turnStatus??null,...(n.turnId?{firstTurnObservedAt:prior?.firstTurnObservedAt??now()}:{}),observedAt:now()};
  if(prior&&['status','threadId','turnId','turnStatus','taskgraphVerifiedAt'].every(k=>prior[k]===receipt[k]))return {status:'recorded',reused:true};
  db.exec('BEGIN IMMEDIATE');
  try{write.run(key,n.requestId,JSON.stringify(binding),JSON.stringify(receipt));append.run(key);db.exec('COMMIT');return {status:'recorded'};}
  catch(e){db.exec('ROLLBACK');throw e}
 };
}
