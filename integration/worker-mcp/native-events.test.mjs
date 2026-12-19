import test from 'node:test';
import assert from 'node:assert/strict';
import {captureNativeWindow,eventProjection} from './native-events.mjs';
const threadId='thread-a',turnId='turn-a',projectId='project-a';
const visible=({turnId,item},includeOutput,delegated)=>({turnId,id:item.id,type:item.type,status:item.status,...(!delegated&&includeOutput?{output:item.aggregatedOutput}:{})});
const projection={threadId,turnId,visible};
const event=(method,params)=>({method,params:{threadId,turnId,...params}});
const started=event('item/started',{item:{type:'commandExecution',id:'command-1',status:'inProgress',aggregatedOutput:'PRIVATE OUTPUT'}});
test('native event projection is exact-thread, exact-turn and allowlisted',()=>{
 assert.equal(eventProjection(started,{...projection,delegated:true}).item.output,undefined);
 assert.equal(eventProjection(started,{...projection,includeOutput:true}).item.output,'PRIVATE OUTPUT');
 assert.equal(eventProjection(event('item/commandExecution/outputDelta',{itemId:'command-1',delta:'secret'}),{...projection,includeOutput:true,delegated:true}),null);
 assert.equal(eventProjection(event('item/agentMessage/delta',{itemId:'message',delta:'progress'}),projection).delta,'progress');
 for(const m of [event('item/started',{threadId:'other',item:started.params.item}),event('item/started',{turnId:'other',item:started.params.item}),event('item/started',{item:{id:'r',type:'reasoning',text:'private'}}),event('item/reasoning/textDelta',{itemId:'r',delta:'private'}),event('turn/completed',{turn:{id:'other',status:'completed'}})])assert.equal(eventProjection(m,projection),null);
});
function fixture({active=true,approval=false,fail=false,bulk=false}={}){
 let listener,closed=false,checks=0,removed=0;
 const calls=[];
 const notifications={listen:fn=>{listener=fn;return ()=>{removed++;listener=null}},closed:()=>closed};
 const rpc=async(method,args)=>{
  calls.push({method,args});
  if(method==='thread/read')return {thread:{id:threadId,projectId,status:{type:active?'active':'notLoaded',activeFlags:approval?['waitingOnApproval']:[]}}};
  if(method==='thread/turns/list')return {data:[{id:turnId,status:'inProgress'}]};
  if(method==='thread/resume'){
   listener(started);
   listener(event('item/agentMessage/delta',{itemId:'msg-1',delta:'working'}));
   if(bulk)for(let i=0;i<100;i++)listener(started);
   listener(event('turn/completed',{turn:{id:turnId,status:'completed'}}));
   return {thread:{id:threadId,projectId}};
  }
  if(method==='thread/unsubscribe')return {status:'unsubscribed'};
  throw Error(method);
 };
 const capture=opts=>captureNativeWindow({rpc,notifications,threadId,turnId,projectId,waitMs:500,visible,checkAuthority:async()=>{checks++;if(fail&&checks>1)throw Error('authority changed')},...opts});
 return {capture,calls,removed:()=>removed};
}
test('active native rejoin receives replay and live notifications without new turn or config overrides',async()=>{
 const f=fixture(),r=await f.capture({delegated:true});
 assert.equal(r.status,'turn_completed');assert.equal(r.events.length,3);assert.equal(r.events[0].item.status,'inProgress');assert.ok(!JSON.stringify(r).includes('PRIVATE OUTPUT'));
 assert.deepEqual(f.calls.find(x=>x.method==='thread/resume').args,{threadId,excludeTurns:true});
 assert.equal(f.calls.at(-1).method,'thread/unsubscribe');assert.equal(f.removed(),1);
 assert.ok(!f.calls.some(c=>c.method==='turn/start'));
});
test('idle, approval waiting and changed authority do not expose events; event buffer bounded',async()=>{
 for(const [options,status] of [[{active:false},'not_active'],[{approval:true},'approval_waiting'],[{fail:true},'native_events_unavailable']]){
  const f=fixture(options),r=await f.capture();assert.equal(r.status,status);assert.deepEqual(r.events,[]);assert.equal(f.removed(),1);
  if(!options.fail)assert.ok(!f.calls.some(c=>c.method==='thread/resume'));
 }
 const f=fixture({bulk:true}),r=await f.capture();assert.equal(r.truncated,true);assert.ok(r.events.length<=80);
});
