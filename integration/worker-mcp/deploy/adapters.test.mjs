import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const helper=fileURLToPath(new URL('./adapters.py',import.meta.url));
function units(members,native){
 const program="import importlib.util,json,sys,types\nspec=importlib.util.spec_from_file_location('adapters',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\nv=json.load(sys.stdin)\ndef lookup(name):\n row=v['native'][name];return types.SimpleNamespace(pw_name=name,pw_uid=row)\nprint(json.dumps(m.adapter_units({'schemaVersion':1,'members':v['members']},lookup)))";
 return spawnSync('python3',['-B','-I','-c',program,helper],{input:JSON.stringify({members,native}),encoding:'utf8'});
}
test('release hooks select every projected member adapter and never a native runtime',()=>{
 const members=Array.from({length:8},(_,i)=>({username:'member'+i,uid:1000+i}));
 const out=units(members,Object.fromEntries(members.map(m=>[m.username,m.uid])));
 assert.equal(out.status,0,out.stderr);
 const selected=JSON.parse(out.stdout);
 assert.equal(selected.length,10);
 assert.ok(selected.every(x=>x.startsWith('atlas-codex-')));
 assert.equal(selected.some(x=>x.includes('codex-remote')||x.includes('desktop')),false);
});
test('release authority rejects root, changed UIDs, duplicates and arbitrary unit names',()=>{
 for(const members of [
  [{username:'root',uid:0}],[{username:'member',uid:1002}],
  [{username:'member',uid:1001},{username:'member',uid:1001}],
  [{username:'../root',uid:1001}],[{username:'other.service',uid:1001}]
 ])assert.notEqual(units(members,{member:1001}).status,0);
});

test('adapter health requires every projected adapter to be active',()=>{
 const program="import importlib.util,sys,types\nspec=importlib.util.spec_from_file_location('adapters',sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)\ndef run(args,check):\n return types.SimpleNamespace(returncode=1 if args[-1]=='failed.service' else 0)\nassert m.execute('health',['active.service','failed.service'],run)==1\nassert m.execute('health',['active.service'],run)==0";
 const out=spawnSync('python3',['-B','-I','-c',program,helper],{encoding:'utf8'});
 assert.equal(out.status,0,out.stderr);
});
