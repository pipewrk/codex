import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readdir,readFile,stat,rm,chmod} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {nativeHookHint,appendNativeHookHint} from './native-hook-hint.mjs';
const payload={hook_event_name:'Stop',session_id:randomUUID(),turn_id:randomUUID(),last_assistant_message:'PRIVATE',transcript_path:'/PRIVATE',cwd:'/PRIVATE'};
test('native hook hint retains only exact thread/turn and stable boundary identity',()=>{
 const h=nativeHookHint(payload,()=>123);
 assert.equal(h.observedAt,123);assert.equal(h.threadId,payload.session_id);assert.equal(h.turnId,payload.turn_id);
 assert.equal(nativeHookHint({...payload,last_assistant_message:'different'}).id,h.id);
 assert.notEqual(nativeHookHint({...payload,hook_event_name:'Interrupt'}).id,h.id);
 assert.ok(!JSON.stringify(h).includes('PRIVATE'));
 assert.equal(nativeHookHint({...payload,turn_id:'bad'}),null);
 assert.equal(nativeHookHint({...payload,hook_event_name:'PostToolUse'}),null);
});
test('durable hints survive duplicate concurrent delivery; bounded and private',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'native-hook-hints-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const out=await Promise.all(Array.from({length:6},()=>appendNativeHookHint(dir,payload)));
 assert.equal(out.filter(x=>x.status==='recorded').length,1);
 const names=await readdir(dir);assert.equal(names.length,1);
 const file=join(dir,names[0]);assert.equal((await stat(file)).mode&0o777,0o600);
 assert.equal(JSON.parse(await readFile(file,'utf8')).turnId,payload.turn_id);
 assert.equal((await appendNativeHookHint(dir,{...payload,turn_id:randomUUID()},{maxEntries:1})).status,'capture_full');
 await chmod(dir,0o755);await assert.rejects(appendNativeHookHint(dir,payload),/private/);
});
