import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,mkdir,writeFile,rename,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createWorkerProgress} from './worker-progress.mjs';
import {createMemberHookObserver} from './member-hook-observer.mjs';
import {appendNativeHookHint} from './native-hook-hint.mjs';

async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'worker-progress-'));
 const routes=join(directory,'progress-routes'),hints=join(directory,'native-hook-hints');
 for(const dir of [routes,hints])await mkdir(dir,{mode:0o700});
 const caller={issuer:'example',subject:'owner'};
 const b={...caller,request:randomUUID(),thread:randomUUID(),anchor:randomUUID(),senderThread:randomUUID(),
  from:'worker',to:'recipient',owner:'a'.repeat(64),project:'project',conversation:'test',epoch:'1',host:'fixture',recipientKind:'webhook'};
 const receipt={...caller,requestId:b.request,threadId:b.thread,turnId:b.anchor,projectId:b.project,
  status:'accepted',binding:{id:'member-own',revision:'1'},workerEvidence:{ownerFingerprint:b.owner,projectFingerprint:'b'.repeat(64)}};
 const observed={requestId:b.request,threadId:b.thread,turnId:b.anchor,turnStatus:'completed',readback:'native_history_verified'};
 const summary={criterion:'Review',evidence:'Private reference',gap:'Needs review',decision:'Inspect'};
 const errors=[],sent=[];
 const communications={route:async({inbox_id})=>({...caller,inbox_id,state:'active',delivery_kind:inbox_id===b.from?'native_codex':'webhook',thread_id:b.senderThread}),
  assistant_send:async m=>{sent.push(m)},assistant_history:async()=>({messages:[]}),close:async()=>{}};
 const state={...caller,directory,host:b.host,communications,store:{read:async()=>receipt},isCurrent:()=>true,
  worker:{result:async({checkAuthority})=>{await checkAuthority();return {...observed,commissionMatched:true,output:'never expose'}}},
  observer:{read:async()=>observed},onError:e=>errors.push(e)};
 const route=join(routes,b.request+'.json');
 const publish=async()=>{await writeFile(route+'.tmp',JSON.stringify({binding:b,summary}),{mode:0o600});await rename(route+'.tmp',route)};
 await publish();
 await mkdir(join(hints,'observed'),{mode:0o700});
 let active;
 t.after(async()=>{await active?.close();await rm(directory,{recursive:true,force:true})});
 const start=async()=>{await active?.close();active=await createWorkerProgress(state);await active.settled()};
 return {state,receipt,hints,route,sent,errors,b,publish,start};
}

test('real persisted Stop reaches one enrolled sender, no replay on restart',async t=>{
 const f=await fixture(t);
 const hooks=await createMemberHookObserver({...f.state,directory:f.hints,delays:[0]});
 t.after(()=>hooks.close());
 f.state.observer=hooks;
 await f.start();
 assert.equal(f.sent.length,0);
 await hooks.track({...f.receipt,status:'submitting'});
 await appendNativeHookHint(f.hints,{hook_event_name:'Stop',session_id:f.b.thread,turn_id:f.b.anchor},{trackedOnly:true});
 for(let i=0;i<100&&!f.sent.length;i++)await sleep(20);
 assert.equal(f.sent.length,1);
 assert.equal(f.sent[0].to_inbox,f.b.to);
 assert.doesNotMatch(f.sent[0].text,/never expose/);
 await f.start();
 assert.equal(f.sent.length,1);
 assert.deepEqual(f.errors,[]);
});

test('a missing commissioning match, revoked route or unprotected file prevents sending',async t=>{
 const f=await fixture(t);
 const worker=f.state.worker;
 f.state.worker={result:async args=>({...await worker.result(args),commissionMatched:false})};
 await f.start();
 f.state.worker=worker;
 await chmod(f.route,0o644);
 await f.start();
 assert.ok(f.errors.length>0&&f.errors.every(e=>e==='progress_reconciliation_unavailable'));
 await chmod(f.route,0o600);
 const original=f.state.communications.route;
 f.state.communications.route=async args=>({...await original(args),state:'retired'});
 await f.start();
 assert.equal(f.sent.length,0);
});

test('owner binding changed during remote lookup fences dispatch',async t=>{
 const f=await fixture(t);
 const original=f.state.communications.route;
 f.state.communications.route=async args=>{
   if(args.inbox_id===f.b.to)f.receipt.nextRequestId=randomUUID();
   return original(args);
 };
 f.state.store.read=async()=>structuredClone(f.receipt);
 await f.start();
 assert.equal(f.sent.length,0);
});
