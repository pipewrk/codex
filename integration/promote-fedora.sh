#!/usr/bin/env bash
# Preserve Fedora's existing direct-launch supervisor and Desktop integration.
set -euo pipefail
umask 077
artifact=$1
profile=$2
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state"
if [[ ${CODEX_FEDORA_PROMOTION_LOCKED:-} != 1 ]]; then
    exec flock -n -o "$state/promote.lock" env CODEX_FEDORA_PROMOTION_LOCKED=1 "$0" "$@"
fi
unset CODEX_FEDORA_PROMOTION_LOCKED
test -x "$artifact/bin/codex"
# Existing launcher selects npm for administration; preserve explicit remote
# and alternate CODEX_HOME semantics but use the same selected binary.
launcher=/srv/codex-remote/bin/codex-shared-cli
if grep -q 'binary=npm_cli' "$launcher"; then
    cp -an "$launcher" "$state/codex-shared-cli.before" || :
    python3 - "$launcher" <<'PY'
import os,pathlib,sys,tempfile
p=pathlib.Path(sys.argv[1]);s=p.read_text()
old="binary=managed\nif command in admin or config_home!=home/'.codex':\n    binary=npm_cli\nelif not any(a.split('=',1)[0] in explicit for a in argv):"
new="binary=managed\nif command not in admin and config_home==home/'.codex' and not any(a.split('=',1)[0] in explicit for a in argv):"
if old not in s: raise SystemExit("Unexpected Fedora CLI launcher; preserve it for review")
s=s.replace(old,new)
with tempfile.NamedTemporaryFile(mode='w',dir=p.parent,delete=False) as f:
    os.fchmod(f.fileno(),p.stat().st_mode&0o777);f.write(s);name=f.name
os.replace(name,p)
PY
fi
# Native update rejects the direct-launch daemon as unmanaged. Stop the
# existing service only after the coordinator confirms native idle.
restore_service() { systemctl --user start codex-remote.service || :; }
trap restore_service EXIT
systemctl --user stop codex-remote.service
python3 "$here/apply-native-profile.py" "$artifact/bin/codex" "$profile"
"$artifact/bin/codex" app-server daemon update --from-cli --yes
systemctl --user start codex-remote.service
for attempt in {1..45}; do
    if "$HOME/.codex/packages/app-server-daemon/current/bin/codex" app-server daemon version > "$state/daemon-version.json.new" 2>/dev/null; then
        python3 - "$state/daemon-version.json.new" "$artifact/bin/codex" <<'PY'
import json,subprocess,sys
d=json.load(open(sys.argv[1]));version=subprocess.check_output([sys.argv[2],'--version'],text=True).split()[-1]
assert d['status']=='running' and d['appServerVersion']==version and d['managedCodexVersion']==version
print(json.dumps(d))
PY
        mv "$state/daemon-version.json.new" "$state/daemon-version.json"
        trap - EXIT
        exit 0
    fi
    sleep 2
done
echo "Fedora daemon readiness not confirmed; supervisor retained" >&2
exit 1
