#!/usr/bin/env bash
# Build as the authorised, unprivileged source owner; never activate here.
# Input is a published commit on the trusted integration ref. The exact
# staged adapter, native binary and fixture evidence are bound together.
set -euo pipefail
[[ $# == 3 ]] || { echo 'usage: stage-release.sh COMMIT NEW_OUTPUT_DIR NATIVE_BINARY' >&2; exit 2; }
[[ $(id -u) != 0 ]] || { echo 'build as the source owner, not root' >&2; exit 2; }
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
rev=$1; out=$2; binary=$(realpath -e -- "$3")
[[ $rev =~ ^[a-f0-9]{40}$ && -x $binary && $out == /* && ! -e $out && ! -L $out ]] || exit 2
# Fetch only the configured trusted integration ref; no checkout changes.
git -C "$repo" fetch --no-tags origin refs/heads/federated-workers:refs/remotes/origin/federated-workers
git -C "$repo" merge-base --is-ancestor "$rev" refs/remotes/origin/federated-workers
umask 077
mkdir -- "$out"
build="$out/build"; mkdir "$build"
git -C "$repo" archive "$rev" integration/worker-mcp integration/tests/member-work-native-smoke.mjs integration/tests/worker-mcp.test.mjs integration/package-manifest.sh | tar -xf - -C "$build"
adapter="$build/integration/worker-mcp"
# The lockfile defines all package versions and integrity. No lifecycle
# scripts, credentials, mutable checkout dependencies or live account calls.
(cd "$adapter"; npm ci --ignore-scripts --no-audit --no-fund; npm test) > "$out/adapter-tests.log" 2>&1
before=$(sha256sum "$binary" | cut -d' ' -f1)
node "$build/integration/tests/member-work-native-smoke.mjs" "$binary" > "$out/native-smoke.log" 2>&1
[[ $(sha256sum "$binary" | cut -d' ' -f1) == "$before" ]] || { echo 'native binary changed during qualification' >&2; exit 1; }
# Reuse the same exact payload identity as the native package publisher.
# The final installed release will be root-controlled; normalise access
# without changing executable bits or link targets before hashing.
mv "$adapter" "$out/release"
printf '%s\n' "$rev" > "$out/release/revision"
chmod -R a+rX,go-w "$out/release"
chmod 0755 "$out/release"
source "$build/integration/package-manifest.sh"
digest=$(package_sha256 "$out/release")
REV="$rev" DIGEST="$digest" NATIVE_SHA="$before" NATIVE_VERSION="$("$binary" --version)" NODE_VERSION="$(node --version)" NPM_VERSION="$(npm --version)" python3 - "$out" <<'PY'
import hashlib,json,os,pathlib,sys,datetime
p=pathlib.Path(sys.argv[1])
sha=lambda name:hashlib.sha256((p/name).read_bytes()).hexdigest()
receipt={'schemaVersion':1,'repository':'https://github.com/pipewrk/codex','releaseRef':'refs/heads/federated-workers','revision':os.environ['REV'],'payloadSha256':os.environ['DIGEST'],'nativeBinarySha256':os.environ['NATIVE_SHA'],'nativeVersion':os.environ['NATIVE_VERSION'],'nodeVersion':os.environ['NODE_VERSION'],'npmVersion':os.environ['NPM_VERSION'],'architecture':os.uname().machine,'qualification':'synthetic-provider-and-adapter-tests','evidence':{name:sha(name) for name in ['adapter-tests.log','native-smoke.log']},'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat()}
(p/'qualification.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt))
PY
# Retain the exact qualified payload, receipt and logs; no second build.
rm -rf -- "$build"
