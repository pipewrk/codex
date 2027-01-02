import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createMemberThreadName,memberThreadRename} from './member-thread-name.mjs';
import {verifyNativeRolloutOwner} from './native-usage.mjs';

const owner={issuer:'https://id.fixture.invalid',subject:'member'};
const threadId='11111111-1111-4111-8111-111111111111';
const args={threadId,title:'Candidate name',operationId:'stable-rename'};
const call=(tools,a=args,c=owner)=>tools.callTool(c,{name:memberThreadRename,arguments:a});
async function fixture(t){
 const directory=await mkdtemp(join(tmpdir(),'atlas-native-title-'));
 t.after(()=>rm(directory,{force:true,recursive:true}));
 const home=join(directory,'.codex');
 await mkdir(join(home,'sessions'),{recursive:true});
 const path=join(home,'sessions','rollout-'+threadId+'.jsonl');
 await writeFile(path,JSON.stringify({type:'session_meta',payload:{
  id:threadId,creator_user_id:'user',creator_account_id:'workspace'
 }})+'\n');
 let nativeUser='user',thread={id:threadId,name:'Initial name',path,projectId:'project',ephemeral:false};
 let interrupt=false,allowed=true;
 const writes=[];
 const opts={directory,...owner,isCurrent:()=>allowed,store:{read:async()=>null},
  verifyOwner:input=>verifyNativeRolloutOwner({...input,home}),
  withRpc:fn=>fn(async (method,params)=>{
   switch(method){
    case 'account/read':return {account:{type:'chatgpt'},userId:nativeUser};
    case 'account/rateLimits/read':return {accountId:'workspace'};
    case 'thread/read':assert.deepEqual(params,{threadId,includeTurns:false});return {thread:{...thread}};
    case 'thread/name/set':
     writes.push(params);
     if(interrupt)throw Error('reply lost');
     thread.name=params.name;
     return {};
    default:assert.fail(method);
   }
  })
 };
 return {opts,writes,update:v=>{thread={...thread,...v}},account:v=>{nativeUser=v},
  interrupt:()=>{interrupt=true},revoke:()=>{allowed=false}};
}

test('sets the exact native title and returns verified readback, including a repeat after owner edits',async t=>{
 const f=await fixture(t);
 const first=await call(createMemberThreadName(f.opts));
 assert.deepEqual(first.structuredContent,{...args,kind:'codex',status:'verified'});
 assert.deepEqual(f.writes,[{threadId,name:args.title}]);
 f.update({name:'Newer owner title'});
 assert.equal((await call(createMemberThreadName(f.opts))).structuredContent.duplicate,true);
 assert.equal((await call(createMemberThreadName(f.opts),{...args,title:'different'})).structuredContent.status,'operation_conflict');
 assert.equal(f.writes.length,1);
});

test('lost transport remains fenced and later exact title reconciles without dispatch',async t=>{
 const f=await fixture(t);
 f.interrupt();
 assert.equal((await call(createMemberThreadName(f.opts))).structuredContent.status,'rename_outcome_unknown');
 assert.equal((await call(createMemberThreadName(f.opts))).structuredContent.status,'rename_outcome_unknown');
 f.update({name:args.title});
 assert.equal((await call(createMemberThreadName(f.opts))).structuredContent.status,'verified');
 assert.equal(f.writes.length,1);
});

test('rejects foreign native owner, wrong native ID and stale broker grant before dispatch',async t=>{
 const f=await fixture(t),tools=createMemberThreadName(f.opts);
 assert.equal((await call(tools,args,{...owner,runner:true})).structuredContent.status,'not_authorised');
 assert.equal((await call(tools,args,{...owner,subject:'different'})).structuredContent.status,'not_authorised');
 assert.equal((await call(tools,{...args,title:'\n'})).structuredContent.status,'invalid_request');
 f.account('other-owner');
 assert.equal((await call(tools)).structuredContent.status,'not_authorised');
 f.account('user');
 f.update({id:'wrong'});
 assert.equal((await call(tools)).structuredContent.status,'not_authorised');
 f.update({id:threadId});
 f.revoke();
 assert.equal((await call(tools)).structuredContent.status,'not_authorised');
 assert.deepEqual(f.writes,[]);
});

test('a saved thread without a creator can use only its own exact accepted commission receipt',async t=>{
 const f=await fixture(t);
 f.update({path:null});
 const ownerFingerprint=createHash('sha256').update(JSON.stringify(['user','workspace'])).digest('hex');
 const requestId='22222222-2222-4222-8222-222222222222';
 const row={...owner,threadId,status:'accepted',projectId:'project',
  binding:{id:'member-own',revision:'1'},workerEvidence:{ownerFingerprint}};
 const options={...f.opts,store:{read:async id=>{assert.equal(id,requestId);return row}}};
 assert.equal((await call(createMemberThreadName(options))).structuredContent.status,'not_authorised');
 row.projectId='other-project';
 assert.equal((await call(createMemberThreadName(options),{...args,requestId})).structuredContent.status,'not_authorised');
 row.projectId='project';
 assert.equal((await call(createMemberThreadName(options),{...args,requestId})).structuredContent.status,'verified');
 assert.equal(f.writes.length,1);
});
