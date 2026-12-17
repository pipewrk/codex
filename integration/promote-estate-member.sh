#!/usr/bin/env bash
# Executed as the enrolled member, never root. Only release operations;
# no login, account selection, inference or access to another user's socket.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
artifact=$1
profile=$2
release=$3
expected=$4
[[ $(id -u) != 0 ]]
[[ "$release" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{16}-[a-f0-9]{12}$ ]]
source "$here/package-manifest.sh"
state="$HOME/.local/state/codex-release"
live="$HOME/.codex/packages/app-server-daemon/current"
socket="$HOME/.codex/app-server-control/app-server-control.sock"
mkdir -m700 -p "$state"
# The wrapper retains the lock; no child process inherits its descriptor.
if [[ ${CODEX_MEMBER_PROMOTION_LOCKED:-} != 1 ]]; then
    exec flock -n -E 75 -o "$state/member-promotion.lock" env CODEX_MEMBER_PROMOTION_LOCKED=1 "$0" "$@"
fi
unset CODEX_MEMBER_PROMOTION_LOCKED
verify() {
    [[ $(package_content_sha256 "$live") == "$expected" ]] &&
    python3 "$here/verify-native-runtime.py" atlas "$(base64 -w0 "$profile")"
}
if [[ $(cat "$state/member.applied" 2>/dev/null || :) == "$release" || -f "$here/equivalent-policy" ]] && verify; then
    printf '%s\n' "$release" > "$state/member.applied.new"
    mv "$state/member.applied.new" "$state/member.applied"
    echo 'Member effective policy already current; no restart'
    exit 0
fi
# Passive observation only. Never inject a checkpoint or resume prompt into
# a member's conversation. Unknown or active state defers promotion.
for sample in 1 2; do
    status=$(node "$here/worker-drain.mjs" status "$socket" "$state/member-$release.json" "$release")
    if ! python3 -c 'import json,sys; d=json.load(sys.stdin); s=d["statuses"]; sys.exit(not (isinstance(d["loaded"],int) and all(isinstance(v,int) and v>=0 for v in s.values()) and sum(s.values())==d["loaded"] and all(k in ("idle","notLoaded") for k,v in s.items() if v)))' <<< "$status"; then
        echo 'Member has active or unknown work; deferred'
        exit 75
    fi
    [[ "$sample" == 2 ]] || sleep 3
done
[[ $(package_content_sha256 "$artifact") == "$expected" ]]
python3 "$here/apply-native-profile.py" "$artifact/bin/codex" "$profile"
# Native updater owns graceful shutdown/recovery. No forced process kill.
# Run outside the coordinator's service cgroup, under the member's user manager.
systemd-run --user --scope --quiet --collect --unit="codex-member-release-$BASHPID" \
    "$artifact/bin/codex" app-server daemon update --from-cli --yes
verify
printf '%s\n' "$release" > "$state/member.applied.new"
mv "$state/member.applied.new" "$state/member.applied"
