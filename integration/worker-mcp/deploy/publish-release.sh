#!/usr/bin/env bash
# Service-specific delivery wrapper. Promotion itself is performed by the
# pinned estate-release-template helper under the non-root deploy identity.
set -euo pipefail
[[ $(id -u) != 0 ]] || { echo 'publisher must run as codex-release' >&2; exit 2; }
[[ $# == 1 && $1 =~ ^[a-f0-9]{40}$ ]] || { echo 'usage: publish-release.sh SOURCE_SHA' >&2; exit 2; }
id=$1
root=${CODEX_RELEASE_ROOT:-/srv/codex}
template=${CODEX_RELEASE_TEMPLATE:-/usr/local/libexec/estate-release-template/promote}
hookdir=${CODEX_RELEASE_HOOKS:-/usr/local/libexec/codex-worker-release}
incoming="$root/incoming/$id"
target="$root/releases/$id"
manifest="$(dirname "$0")/../../package-manifest.sh"
manifest=${CODEX_RELEASE_MANIFEST:-$manifest}
[[ -d $root/releases && ! -L $root/releases && -x $template ]] || { echo 'release authority is not installed' >&2; exit 2; }
[[ -d $incoming && ! -L $incoming ]] || { echo 'candidate is unavailable' >&2; exit 2; }
exec 9>"$root/.codex-publish.lock"
flock 9
snapshot="$root/.publish-input-$id-$$"
cp -a -- "$incoming" "$snapshot"
tmp=
cleanup() { if [[ -n ${tmp:-} && -e $tmp ]]; then rm -rf -- "$tmp"; fi; if [[ -n ${snapshot:-} && -e $snapshot ]]; then rm -rf -- "$snapshot"; fi; }
trap cleanup EXIT
incoming=$snapshot
release="$incoming/release"
receipt="$incoming/qualification.json"
[[ -d $release && ! -L $release && -f $release/revision && ! -L $release/revision && -f $receipt && ! -L $receipt ]] || { echo 'candidate layout is invalid' >&2; exit 2; }
[[ $(cat "$release/revision") == "$id" ]] || { echo 'candidate revision mismatch' >&2; exit 2; }
python3 - "$receipt" "$id" "$incoming" <<'PY'
import hashlib,json,pathlib,re,sys
p=pathlib.Path(sys.argv[1]); revision=sys.argv[2]; root=pathlib.Path(sys.argv[3])
try: r=json.loads(p.read_text())
except Exception: raise SystemExit('qualification receipt is invalid')
if r.get('schemaVersion')!=1 or r.get('repository')!='https://github.com/pipewrk/codex' or r.get('releaseRef')!='refs/heads/federated-workers' or r.get('revision')!=revision: raise SystemExit('qualification receipt binding mismatch')
if not re.fullmatch('[a-f0-9]{64}',str(r.get('payloadSha256',''))) or not re.fullmatch('[a-f0-9]{64}',str(r.get('nativeBinarySha256',''))): raise SystemExit('qualification digest is invalid')
for name in ('adapter-tests.log','native-smoke.log'):
 expected=r.get('evidence',{}).get(name)
 if not re.fullmatch('[a-f0-9]{64}',str(expected or '')) or hashlib.sha256((root/name).read_bytes()).hexdigest()!=expected: raise SystemExit('qualification evidence mismatch: '+name)
PY
safe_tree() {
 python3 - "$1" <<'PY'
import pathlib,sys
root=pathlib.Path(sys.argv[1]).resolve(strict=True)
for p in root.rglob('*'):
 if p.is_symlink():
  try: target=p.resolve(strict=True)
  except Exception: raise SystemExit('broken release symlink')
  if target!=root and root not in target.parents: raise SystemExit('release symlink escapes payload')
PY
}
safe_tree "$release"
payload() { source "$manifest"; package_sha256 "$1"; }
expected=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["payloadSha256"])' "$receipt")
[[ $(payload "$release") == "$expected" ]] || { echo 'candidate payload does not match qualification' >&2; exit 2; }
if [[ -e $target || -L $target ]]; then
 [[ -d $target && ! -L $target && -f $target/revision && $(cat "$target/revision") == "$id" && $(payload "$target") == "$expected" ]] || { echo 'existing release differs from candidate' >&2; exit 2; }
else
 tmp="$root/releases/.candidate-$id-$$"
 cp -a -- "$release" "$tmp"
 safe_tree "$tmp"
 [[ $(payload "$tmp") == "$expected" ]] || { echo 'copied payload does not match qualification' >&2; exit 2; }
 mv -- "$tmp" "$target"
 unset tmp
fi
evidence="$root/release-evidence"
mkdir -p -- "$evidence"
evidence_file="$evidence/$id.json"
if [[ -e $evidence_file ]]; then
 cmp -s -- "$receipt" "$evidence_file" || { echo 'existing release evidence differs' >&2; exit 2; }
else install -m 0444 -- "$receipt" "$evidence_file"; fi
exec "$template" "$root" "$id" "$hookdir/restart" "$hookdir/health" "$hookdir/stop"
