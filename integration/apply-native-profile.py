#!/usr/bin/env python3
"""Merge a qualified feature profile, preserving unrelated native configuration."""
import json, os, pathlib, re, shutil, subprocess, sys, tempfile, tomllib
binary,profile=map(pathlib.Path,sys.argv[1:3])
home=pathlib.Path.home()/'.codex'
policy=tomllib.loads(profile.read_text())
requested=policy['features']
grace=policy.get('maintenance',{}).get('shutdown_grace_seconds',300)
if type(grace) is not int or not 0 <= grace <= 300: raise SystemExit('Invalid native shutdown grace')
desired=requested.copy()
raw=subprocess.check_output([str(binary),'features','list'],text=True,env=dict(os.environ,CODEX_HOME=str(home)))
registry={}
for line in raw.splitlines():
    key,rest=line.split(maxsplit=1);stage,value=rest.rsplit(maxsplit=1);registry[key]=stage.strip()
# Preserve a private copy of configuration, not credentials, before mutation.
backup=home/'config-backups'/'coordinated-release'
backup.mkdir(mode=0o700,parents=True,exist_ok=True)
for src,name in [(home/'config.toml','config.toml'),(home/'app-server-daemon/settings.json','daemon-settings.json')]:
    if src.exists() and not (backup/name).exists():
        shutil.copyfile(src,backup/name);os.chmod(backup/name,0o600)
# Remove only simple, explicitly managed retired feature assignments. Validate
# that the surgical edit changes no other TOML values.
retired={k for k in requested if k not in registry or registry[k] in ('removed','deprecated')}
config=home/'config.toml'
if retired and config.exists():
    raw_config=config.read_text();before=tomllib.loads(raw_config);section='';lines=[]
    for line in raw_config.splitlines(keepends=True):
        match=re.match(r'^\s*\[([^\]]+)\]',line)
        if match:section=match.group(1).strip()
        key=re.match(r'^\s*([A-Za-z0-9_-]+)\s*=\s*(true|false)\s*(?:#.*)?$',line.rstrip('\n'))
        if section=='features' and key and key.group(1) in retired:continue
        lines.append(line)
    updated=''.join(lines)
    for key in retired:before.get('features',{}).pop(key,None)
    if tomllib.loads(updated)!=before:raise SystemExit('Retired feature configuration needs reconciliation')
    if updated!=raw_config:
        with tempfile.NamedTemporaryFile(mode='w',dir=config.parent,delete=False) as f:
            os.fchmod(f.fileno(),config.stat().st_mode&0o777);f.write(updated);name=f.name
        os.replace(name,config)
# Only change the explicitly maintained profile; preserve host-specific overrides.
desired={k:v for k,v in desired.items() if k in registry and registry[k] not in ('removed','deprecated')}
for k in desired:
    subprocess.run([str(binary),'features','enable' if desired[k] else 'disable',k],check=True,env=dict(os.environ,CODEX_HOME=str(home)),stdout=subprocess.DEVNULL)
# Settings preserve launch/host features; the release coordinator owns scheduling.
p=home/'app-server-daemon/settings.json'
p.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
d=json.loads(p.read_text()) if p.exists() else {}
d.setdefault('updater',{})['autoUpdateEnabled']=False
d['shutdownGraceSeconds']=grace
overrides=d.setdefault('featureOverrides',{})
# The native config is authoritative for managed flags, not duplicated daemon
# settings. Preserve launch overrides unrelated to this integration.
for k in set(requested)|{'apps','code_mode_host'}:
    overrides.pop(k,None)
with tempfile.NamedTemporaryFile(mode='w',dir=p.parent,delete=False) as f:
    os.chmod(f.name,0o600);json.dump(d,f,indent=2);f.write('\n');name=f.name
os.replace(name,p)
assert all(tomllib.loads((home/'config.toml').read_text()).get('features',{}).get(k)==v for k,v in desired.items())
print(f'Applied {len(desired)} reviewed overrides; coordinated updates enabled; native grace {grace} seconds')
