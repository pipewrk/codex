import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createWorkforceRequests} from './workforce-requests.mjs';
import {exportPulsePage} from './taskgraph-pulse-export.mjs';
import {projectWork,publishPage,publishWork} from './taskgraph-pulse-import.mjs';
const installed=await access('/opt/taskgraph/current/dist/src/empirical-work/public.js').then(()=>true,()=>false);
test('consented, recipient-verified task evidence publishes through CAS without private content or acceptance fabrication',{skip:!installed},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'tg-pulse-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const databasePath=join(dir,'requests.sqlite'),issuer='fixture',a={issuer,subject:'a'},b={issuer,subject:'b'},runner={...b,runner:true},policy={issuer,members:[a,b].map(v=>({username:v.subject,subject:v.subject}))};
 const ref={projectId:'atlas-estate',taskId:'atlas-estate/test-fixture',taskRevision:'a'.repeat(64),repositoryRevision:'b'.repeat(40)};
 const threadId=randomUUID(),turnId=randomUUID();
 let outcome='inProgress';
 const own={callTool:async(_c,p)=>{
  if(p.name==='member_runner_pin')return {structuredContent:{pinned:true,status:'ordinary_allowed'}};
  return {structuredContent:{requestId:p.arguments.requestId,projectId:'native-project',status:'accepted',threadId,turnId,taskgraph:ref,taskgraphVerifiedAt:1000,...(p.name==='member_runner_result'?{turnStatus:outcome,output:'PRIVATE NATIVE OUTPUT'}:{})}};
 }};
 const w=createWorkforceRequests({databasePath,policy,isCurrent:()=>true});
 const call=(actor,name,args={})=>w.callTool(actor,{name,arguments:args},actor.runner?own:null);
 const session=async share=>{
  const sessionId=randomUUID();
  const offer={requestId:sessionId,recipient:'b',projectRef:'native-project',brief:'PRIVATE BRIEF',...(share?{shareTaskGraphEvidence:true}:{})};
  const o=(await call(a,'workforce_request',offer)).structuredContent;
  assert.equal(o.shareTaskGraphEvidence,share);if(share)assert.match(o.brief,/Project Pulse publication/);
  assert.equal((await call(a,'workforce_request',{...offer,shareTaskGraphEvidence:!share})).isError,true);
  await call(b,'workforce_accept',{requestId:sessionId,decision:'accept'});
  const challenge=w.createRunnerChallenge(b,sessionId).structuredContent.challenge;
  assert.equal((await call(runner,'workforce_runner_activate',{sessionId,challenge})).structuredContent.activated,true);
  return sessionId;
 };
 try{
  const s1=await session(true),requestId=randomUUID();
  await call(a,'workforce_session_job',{sessionId:s1,requestId,brief:'PRIVATE JOB',taskgraph:ref});
  assert.equal((await exportPulsePage({databasePath})).records.length,0);
  await call(runner,'workforce_runner_tick',{sessionId:s1});
  const page=await exportPulsePage({databasePath});
  assert.equal(page.records.length,1);assert.equal(page.records[0].state,'in_progress');
  assert.equal(page.records[0].runReference.attempt.attemptId,requestId);
  assert.ok(!JSON.stringify(page).includes('PRIVATE'));
  let stored=null,writes=0;
  const publish=r=>publishWork(r,{get:async()=>stored,put:async(_url,opts)=>{
   const body=JSON.parse(opts.body);assert.equal(body.expectedRevision,stored?.revision);
   stored={revision:String(++writes),work:body.work};return {workId:body.work.id,revision:stored.revision};
  }});
  let cursor=await publishPage(page,{cursor:0,publish});assert.equal(writes,1);
  await publishPage(page,{cursor:0,publish});assert.equal(writes,1);
  outcome='completed';await call(runner,'workforce_runner_tick',{sessionId:s1});
  const final=await exportPulsePage({databasePath,cursor});
  cursor=await publishPage(final,{cursor,publish});
  assert.equal(stored.work.state,'needs_review');
  assert.ok(!JSON.stringify(stored).includes('PRIVATE'));
  assert.ok(!JSON.stringify(stored).includes('acceptance.recorded'));
  assert.equal(stored.work.artifacts.length,1);
  await call(a,'workforce_session_finish',{sessionId:s1});await call(runner,'workforce_runner_tick',{sessionId:s1});
  const s2=await session(false);await call(a,'workforce_session_job',{sessionId:s2,requestId:randomUUID(),brief:'Not shared',taskgraph:ref});
  await call(runner,'workforce_runner_tick',{sessionId:s2});
  assert.equal((await exportPulsePage({databasePath,cursor})).records.length,0);
  assert.throws(()=>projectWork({...page.records[0],binding:{...ref,projectId:'unconfigured'}},null));
 }finally{w.close()}
});
