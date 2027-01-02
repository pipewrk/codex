import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,chmod,rm,readlink,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url));
const publisher=join(here,'publish-release.sh');
const manifest=join(here,'../../package-manifest.sh');
const template='/home/jasonnathan/Repos/@theGeekist/estate-release-template/bin/promote';
const id='d'.repeat(40);
const sha=s=>createHash('sha256').update(s).digest('hex');
async function fixture(t,{rollback=false}={}){
 const base=await mkdtemp(join(tmpdir(),'codex-release-integration-'));t.after(()=>rm(base,{recursive:true,force:true}));
 const root=join(base,'service');await mkdir(join(root,'incoming',id),{recursive:true});await mkdir(join(root,'releases'));await mkdir(join(root,'release-evidence'));
 const old='e'.repeat(40);if(rollback){await mkdir(join(root,'releases',old));await writeFile(join(root,'releases',old,'revision'),old+'\n');await writeFile(join(root,'releases',old,'payload.mjs'),'previous compatible release\n');await import('node:fs/promises').then(fs=>fs.symlink(`releases/${old}`,join(root,'current')))}
 const incoming=join(root,'incoming',id),release=join(incoming,'release');await mkdir(release);await writeFile(join(release,'payload.mjs'),'qualified bytes\n');await writeFile(join(release,'revision'),id+'\n');await chmod(release,0o755);
 await writeFile(join(incoming,'adapter-tests.log'),'119/119 passed\n');await writeFile(join(incoming,'native-smoke.log'),'native synthetic goal passed\n');
 const hash=spawnSync('bash',['-c','source "$1"; package_sha256 "$2"','_',manifest,release],{encoding:'utf8'});assert.equal(hash.status,0,hash.stderr);
 const receipt={schemaVersion:1,repository:'https://github.com/pipewrk/codex',releaseRef:'refs/heads/federated-workers',revision:id,payloadSha256:hash.stdout.trim(),nativeBinarySha256:'a'.repeat(64),evidence:{'adapter-tests.log':sha(await readFile(join(incoming,'adapter-tests.log'))),'native-smoke.log':sha(await readFile(join(incoming,'native-smoke.log')))}};
 await writeFile(join(incoming,'qualification.json'),JSON.stringify(receipt));
 const calls=join(base,'hooks.log');
 for(const name of ['restart','health','stop']){const hook=join(base,name);await writeFile(hook,`#!/bin/sh\nprintf '%s %s %s\\n' '${name}' "$1" "$2" >> '${calls}'\n${name==='health'?`[ "\${FAIL_HEALTH_ID:-}" != "$2" ]\n`:''}`);await chmod(hook,0o755)}
 const helper=join(base,'promote');await writeFile(helper,`#!/bin/sh\nexec '${template}' "$@"\n`);await chmod(helper,0o755);
 const env={...process.env,CODEX_RELEASE_ROOT:root,CODEX_RELEASE_TEMPLATE:helper,CODEX_RELEASE_HOOKS:base,CODEX_RELEASE_MANIFEST:manifest,...(rollback?{FAIL_HEALTH_ID:id}:{})};
 return {base,root,incoming,release,calls,env};
}
function publish(f){return spawnSync('bash',[publisher,id],{encoding:'utf8',env:f.env,timeout:10000})}

test('publisher verifies staged receipt and exact bytes, then delegates atomic promotion to estate template',async t=>{
 const f=await fixture(t),r=publish(f);assert.equal(r.status,0,r.stderr);assert.equal(await readlink(join(f.root,'current')),`releases/${id}`);
 assert.equal(await readFile(join(f.root,'release-evidence',`${id}.json`),'utf8'),await readFile(join(f.incoming,'qualification.json'),'utf8'));
 assert.match(await readFile(f.calls,'utf8'),/restart .*d{40}/);assert.match(await readFile(f.calls,'utf8'),/health .*d{40}/);
 const actual=spawnSync('bash',['-c','source "$1"; package_sha256 "$2"','_',manifest,join(f.root,'releases',id)],{encoding:'utf8'});assert.equal(actual.status,0,actual.stderr);assert.equal(actual.stdout.trim(),JSON.parse(await readFile(join(f.root,'release-evidence',`${id}.json`),'utf8')).payloadSha256);
});

test('publisher rejects tampered evidence before creating an installed release',async t=>{
 const f=await fixture(t);await writeFile(join(f.incoming,'native-smoke.log'),'changed\n');const r=publish(f);assert.notEqual(r.status,0);assert.match(r.stderr,/qualification evidence mismatch/);assert.equal(await access(join(f.root,'current')).then(()=>true,()=>false),false);assert.equal(await access(join(f.root,'releases',id)).then(()=>true,()=>false),false);
});

test('publisher refuses release payload that escaped its receipt digest',async t=>{
 const f=await fixture(t);await writeFile(join(f.release,'payload.mjs'),'modified bytes\n');const r=publish(f);assert.notEqual(r.status,0);assert.match(r.stderr,/payload does not match qualification/);assert.equal(await access(join(f.root,'current')).then(()=>true,()=>false),false);
});

test('template rollback restores the previous service pointer after adapter health failure',async t=>{
 const f=await fixture(t,{rollback:true}),old='e'.repeat(40),r=publish(f);assert.notEqual(r.status,0);assert.match(r.stderr,/Activation failed/);
 assert.equal(await readlink(join(f.root,'current')),`releases/${old}`);
 const calls=(await readFile(f.calls,'utf8')).trim().split('\n');
 // Newer estate templates check the rollback target before activation.
 const activation=calls[0]===`health ${f.root} ${old}`?calls.slice(1):calls;
 assert.deepEqual(activation,[
  `restart ${f.root} ${id}`,`health ${f.root} ${id}`,
  `restart ${f.root} ${old}`,`health ${f.root} ${old}`
 ]);
});
