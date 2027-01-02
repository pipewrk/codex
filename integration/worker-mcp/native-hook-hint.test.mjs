import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readdir,readFile,stat,rm,chmod,mkdir,copyFile,symlink,writeFile} from 'node:fs/promises';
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


test('the enrolled CLI captures through an installed release directory alias',async t=>{
 const root=await mkdtemp(join(tmpdir(),'native-hook-alias-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const release=join(root,'release');
 const alias=join(root,'legacy-release');
 const state=join(root,'private-hints');
 await mkdir(release,{mode:0o700});
 await copyFile(new URL('./native-hook-hint.mjs',import.meta.url),join(release,'native-hook-hint.mjs'));
 await symlink(release,alias,'dir');
 const marker=join(state,'tracked',payload.session_id);
 await mkdir(marker,{mode:0o700,recursive:true});
 await writeFile(join(marker,randomUUID()+'.json'),'{}',{mode:0o600});
 const run=spawnSync(process.execPath,[join(alias,'native-hook-hint.mjs'),state,'--tracked-only'],{
  input:JSON.stringify(payload),encoding:'utf8',timeout:3000
 });
 assert.equal(run.status,0,run.stderr);
 assert.equal(run.stderr,'');
 assert.equal(run.stdout,'');
 const expected=nativeHookHint(payload);
 const captured=JSON.parse(await readFile(join(state,expected.id+'.json'),'utf8'));
 assert.equal(captured.id,expected.id);
 assert.equal(captured.threadId,expected.threadId);
 assert.equal(captured.turnId,expected.turnId);
 assert.equal(captured.boundary,'Stop');
 assert.ok(!JSON.stringify(captured).includes('PRIVATE'));
});
