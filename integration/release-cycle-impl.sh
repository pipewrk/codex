#!/usr/bin/env bash
# Single release coordinator: native installer/package selection, native RPC
# checkpointing, independent host receipts, and retryable SSH delivery.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ ${1:-} == publish ]]; then
    shift
    exec "$here/publish-native-package.sh" "$@"
fi
state="$HOME/.local/state/codex-release"
mkdir -p -m700 "$state" "$state/packages"
profile="$here/features.toml"
live="$HOME/.codex/packages/app-server-daemon/current"
source "$here/package-manifest.sh"
reconcile_retention() {
    # The enclosing controller holds cycle.lock. An active qualification
    # wins immediately; the request survives for the next timer run.
    if ! flock -n -o "$state/qualification.lock" \
        python3 "$here/release-retention.py" prune "$state" /opt/codex --daily --sudo; then
        echo 'Release retention deferred to the next coordinator cycle' >&2
    fi
}
mode=${1:-automatic}
policy_input=''
if [[ "$mode" == policy ]]; then
    [[ $# == 2 ]] || { echo 'Usage: release-cycle.sh policy <feature-profile.toml>' >&2; exit 2; }
    policy_input=$(realpath "$2")
    mode=automatic
fi
allow_upstream=0
# A published qualified fork package becomes the desired release until explicitly
# replaced or returned to upstream. Do not silently install stock over a fork.
if [[ "$mode" == seed ]]; then
    [[ $# == 2 ]] || { echo "Usage: $0 seed <complete-package>" >&2; exit 2; }
    echo "Explicit operator seed; functional qualification is not implied"
    src=$(realpath "$2")
    test -x "$src/bin/codex"
    test -f "$src/codex-package.json"
    digest=$(package_sha256 "$src")
    retained="$state/packages/$digest"
    if [[ ! -d "$retained" ]]; then
        temp=$(mktemp -d "$state/packages/.incoming.XXXXXXXX")
        cp -a "$src/." "$temp/"
        mv -T "$temp" "$retained"
    fi
    candidate="$retained"
elif [[ "$mode" == upstream ]]; then
    allow_upstream=1
    rm -f "$state/desired-package"
    mode=automatic
elif [[ "$mode" != automatic ]]; then
    echo "Usage: $0 [automatic|policy <feature-profile.toml>|upstream|publish <package> <receipt|--operator-recovery>|seed <package>]" >&2; exit 2
fi
if [[ -z ${candidate:-} ]]; then
    if [[ -s "$state/desired-package" ]]; then
        reconcile_retention
        mapfile -t desired < "$state/desired-package"
        candidate=${desired[0]}
        if [[ -n ${desired[1]:-} ]]; then
            publication=${desired[1]}
            profile="$publication/features.toml"
            mode_receipt=$(python3 "$here/qualification-receipt.py" verify "$publication/qualification.json" "$(package_sha256 "$candidate")" "$profile")
            echo "Desired package publication: $mode_receipt"
        else
            echo "Existing legacy package selection (no structured qualification receipt)"
        fi
    else
        [[ "$allow_upstream" == 1 ]] || { echo 'No estate release selected; refusing implicit upstream fallback' >&2; exit 1; }
        # Native production installer runs in a private staging home, never the
        # live home, and only downloads when its selected release changes.
        stage="$state/upstream"
        mkdir -p -m700 "$stage/home" "$stage/bin"
        installer="$stage/install.sh"
        if curl -fsSL --connect-timeout 10 --max-time 60 https://chatgpt.com/codex/install.sh -o "$installer.new"; then
            mv "$installer.new" "$installer"
            CODEX_HOME="$stage/home" CODEX_INSTALL_DIR="$stage/bin" CODEX_INSTALL_DAEMON_ONLY=1 CODEX_NON_INTERACTIVE=1 sh "$installer" --release latest ||
                echo "Upstream discovery failed; retrying from the previously staged release" >&2
        else
            echo "Installer discovery failed; retrying from the previously staged release" >&2
        fi
        candidate=$(realpath "$stage/home/packages/app-server-daemon/current")
        test -x "$candidate/bin/codex"
    fi
fi
candidate=$(realpath "$candidate")
# The selected independent policy is validated against each qualified binary.
# Never rewrite the binary qualification receipt or its original baseline.
if [[ -n "$policy_input" || ( "$mode" == automatic && "$allow_upstream" == 0 && -s "$state/desired-policy" ) ]]; then
    [[ ${mode_receipt:-} == qualified ]] || { echo 'Policy requires qualified native publication' >&2; exit 1; }
    baseline="$profile"
    if [[ -n "$policy_input" ]]; then
        policy_digest=$(sha256sum "$policy_input" | cut -d' ' -f1)
        mkdir -p "$state/policies"
        policy_dir="$state/policies/$policy_digest"
        if [[ ! -d "$policy_dir" ]]; then
            staged_policy=$(mktemp -d "$state/policies/.incoming.XXXXXXXX")
            cp "$policy_input" "$staged_policy/features.toml"
            [[ $(sha256sum "$staged_policy/features.toml" | cut -d' ' -f1) == "$policy_digest" ]]
            mv -T "$staged_policy" "$policy_dir"
        fi
    else
        policy_digest=$(cat "$state/desired-policy")
        [[ "$policy_digest" =~ ^[a-f0-9]{64}$ ]]
        policy_dir="$state/policies/$policy_digest"
    fi
    profile="$policy_dir/features.toml"
    [[ $(sha256sum "$profile" | cut -d' ' -f1) == "$policy_digest" ]]
    python3 "$here/feature-policy.py" validate "$baseline" "$profile"
    # Strict native validation, unlike retired-switch reconciliation.
    python3 "$here/audit-features.py" "$candidate/bin/codex" "$profile" > "$policy_dir/native-audit.log.new"
    native_receipt="$publication/qualification.json"
    native_receipt_digest=$(sha256sum "$native_receipt" | cut -d' ' -f1)
    mv "$policy_dir/native-audit.log.new" "$policy_dir/$native_receipt_digest.audit.log"
    python3 "$here/feature-policy.py" receipt "$baseline" "$profile" "$native_receipt" "$policy_dir/$native_receipt_digest.audit.log" "$policy_dir/$native_receipt_digest.json.new"
    mv "$policy_dir/$native_receipt_digest.json.new" "$policy_dir/$native_receipt_digest.json"
    if [[ -n "$policy_input" ]]; then
        printf '%s\n' "$policy_digest" > "$state/desired-policy.new"
        mv "$state/desired-policy.new" "$state/desired-policy"
    fi
    echo "Qualified independent feature policy $policy_digest"
fi
version=$("$candidate/bin/codex" --version | awk '{print $NF}')
# Check actual feature registry before each release; no auto-enabling unrelated
# experiments. A changed reviewed profile is a release in its own right.
python3 "$here/audit-features.py" "$candidate/bin/codex" "$profile" --reconcile > "$state/features-$version.log"
payload_hash=$(package_payload_sha256 "$candidate")
profile_hash=$(sha256sum "$profile" | cut -d' ' -f1)
artifact_hash=$(package_sha256 "$candidate")
release="$version-${artifact_hash:0:16}-${profile_hash:0:12}"
echo "Desired release $release"
mkdir -p "$state/profiles"
[[ -e "$state/profiles/$release.toml" ]] || cp "$profile" "$state/profiles/$release.toml"
# Preserve the candidate across retries even if the upstream staging selection moves.
retained="$state/packages/$artifact_hash"
if [[ ! -d "$retained" ]]; then
    tmp=$(mktemp -d "$state/packages/.incoming.XXXXXXXX")
    cp -a "$candidate/." "$tmp/"
    mv -T "$tmp" "$retained"
fi
candidate="$retained"
socket="$HOME/.codex/app-server-control/app-server-control.sock"
forward_dir=''
cleanup_forward() {
    if [[ -n "$forward_dir" ]]; then
        ssh -S "$forward_dir/ssh" -O exit fedora >/dev/null 2>&1 || :
        rm -rf -- "$forward_dir"
        forward_dir=''
    fi
}
trap cleanup_forward EXIT
open_forward() {
    cleanup_forward
    forward_dir=$(mktemp -d "$state/.ssh.XXXXXXXX")
    remote_socket=$(ssh -o BatchMode=yes -o ConnectTimeout=8 fedora 'printf %s "$HOME/.codex/app-server-control/app-server-control.sock"')
    ssh -o BatchMode=yes -o ConnectTimeout=8 -o ExitOnForwardFailure=yes -M -S "$forward_dir/ssh" -fN -L "$forward_dir/rpc:$remote_socket" fedora
}
verify_runtime() {
    local host=$1 target_profile=$2 encoded
    encoded=$(base64 -w0 "$target_profile")
    if [[ "$host" == atlas ]]; then
        python3 "$here/verify-native-runtime.py" atlas "$encoded"
    else
        ssh -o BatchMode=yes -o ConnectTimeout=8 fedora "python3 - fedora '$encoded'" < "$here/verify-native-runtime.py"
    fi
}
same_policy() {
    local prior
    prior=$(cat "$state/$1.applied" 2>/dev/null) || return 1
    [[ "$prior" =~ ^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{16}-[a-f0-9]{12}$ ]] || return 1
    python3 - "$state/profiles/$prior.toml" "$profile" <<'PYSAME'
import sys,tomllib
from pathlib import Path
def effective(p):
    d=tomllib.loads(Path(p).read_text())
    return d["features"],d.get("maintenance",{}).get("shutdown_grace_seconds",300)
try: sys.exit(effective(sys.argv[1])!=effective(sys.argv[2]))
except (OSError,ValueError,KeyError): sys.exit(1)
PYSAME
}
record_pending() {
    local host=$1 history f old="$state/$1-$release.json"
    # Completed activations are historical evidence, not new rollback checkpoints.
    if [[ -e "$old" || -e "$old.activated" ]]; then
        mkdir -p "$state/activation-history"
        history=$(mktemp -d "$state/activation-history/$host.XXXXXXXX")
        for f in "$old" "$old.activated"; do
            [[ ! -e "$f" ]] || mv "$f" "$history/"
        done
    fi
    printf '%s\n%s\n' "$release" "$candidate" > "$state/$host.pending.new"
    mv "$state/$host.pending.new" "$state/$host.pending"
}
apply_atlas() (
    set -e
    # Finish an interrupted activation before accepting a different release.
    local target_release="$release" target_package="$candidate"
    if [[ -s "$state/atlas.pending" ]]; then
        mapfile -t pending < "$state/atlas.pending"
        target_release=${pending[0]}; target_package=${pending[1]}
    else
        if same_policy atlas &&
           [[ $(package_payload_sha256 "$live") == "$payload_hash" ]] &&
           verify_runtime atlas "$profile"; then
            printf '%s\n' "$release" > "$state/atlas.applied.new"
            mv "$state/atlas.applied.new" "$state/atlas.applied"
            echo "Atlas effective policy already current; no restart"; return 0
        fi
        record_pending atlas
    fi
    local journal="$state/atlas-$target_release.json" target_profile="$state/profiles/$target_release.toml"
    if [[ ! -e "$journal.activated" ]]; then
    node "$here/worker-drain.mjs" drain "$socket" "$journal" "$target_release"
    python3 "$here/apply-native-profile.py" "$target_package/bin/codex" "$target_profile"
    # A detached native daemon must not inherit the timer service cgroup.
    systemd-run --user --scope --quiet --collect --unit="codex-native-release-$BASHPID" \
        "$target_package/bin/codex" app-server daemon update --from-cli --yes
    "$live/bin/codex" app-server daemon version
    [[ $(package_payload_sha256 "$live") == $(package_payload_sha256 "$target_package") ]]
    touch "$journal.activated"
    fi
    # Recheck even when retrying an already activated journal.
    [[ $(package_payload_sha256 "$live") == $(package_payload_sha256 "$target_package") ]]
    verify_runtime atlas "$target_profile"
    node "$here/worker-drain.mjs" resume "$socket" "$journal" "$target_release"
    printf '%s\n' "$target_release" > "$state/atlas.applied"
    rm -f "$state/atlas.pending"
)
fedora_payload_hash() {
    { declare -f package_manifest package_sha256 package_payload_sha256
      printf '%s\n' 'package_payload_sha256 "$HOME/.codex/packages/app-server-daemon/current"'
    } | ssh -o BatchMode=yes -o ConnectTimeout=8 fedora bash -s
}
apply_fedora() (
    set -e
    local target_release="$release" target_package="$candidate"
    trap cleanup_forward EXIT
    local remote_hash
    remote_hash=$(fedora_payload_hash)
    if [[ -s "$state/fedora.pending" ]]; then
        mapfile -t pending < "$state/fedora.pending"
        target_release=${pending[0]}; target_package=${pending[1]}
    else
        if same_policy fedora && [[ "$remote_hash" == "$payload_hash" ]] &&
           verify_runtime fedora "$profile"; then
            printf '%s\n' "$release" > "$state/fedora.applied.new"
            mv "$state/fedora.applied.new" "$state/fedora.applied"
            echo "Fedora effective policy already current; no restart"; return 0
        fi
        record_pending fedora
    fi
    local journal="$state/fedora-$target_release.json" target_profile="$state/profiles/$target_release.toml"
    if [[ ! -e "$journal.activated" ]]; then
    # Transfer and qualify before asking workers to pause.
    output=$("$here/sync-native-package.sh" "$target_package" fedora)
    printf '%s\n' "$output"
    artifact=$(printf '%s\n' "$output" | sed -n 's/^qualified_artifact=//p')
    [[ "$artifact" =~ ^/[a-zA-Z0-9_./-]+/[a-f0-9]{64}$ ]]
    open_forward
    node "$here/worker-drain.mjs" drain "$forward_dir/rpc" "$journal" "$target_release"
    cleanup_forward
    # Deliver only reviewed integration files. Preserve Fedora-specific Desktop
    # environment, tool bridge, service unit and recovery helper.
    remote_dir=$(ssh -o BatchMode=yes fedora 'mkdir -m700 -p "$HOME/.local/share/codex-release-controller"; printf %s "$HOME/.local/share/codex-release-controller"')
    rsync -a -e 'ssh -o BatchMode=yes' "$here/apply-native-profile.py" "$target_profile" "$here/promote-fedora.sh" "fedora:$remote_dir/"
    ssh -o BatchMode=yes fedora "bash '$remote_dir/promote-fedora.sh' '$artifact' '$remote_dir/$(basename "$target_profile")'"
    [[ $(fedora_payload_hash) == $(package_payload_sha256 "$target_package") ]]
    touch "$journal.activated"
    fi
    [[ $(fedora_payload_hash) == $(package_payload_sha256 "$target_package") ]]
    verify_runtime fedora "$target_profile"
    open_forward
    node "$here/worker-drain.mjs" resume "$forward_dir/rpc" "$journal" "$target_release"
    cleanup_forward
    printf '%s\n' "$target_release" > "$state/fedora.applied"
    rm -f "$state/fedora.pending"
)
# Publish one qualified distribution for Atlas CLI users. Per-user native
# daemon state and authentication remain under the native package manager.
publish_atlas_cli() (
    set -euo pipefail
    local artifact="/opt/codex/releases/$release" stage expected current_path
    # The canonical receipt covers the original package, including modes.
    # The shared root-owned distribution copy normalises permissions for
    # member access. Verify all content and symlink targets independently.
    expected=$(package_content_sha256 "$candidate")
    current_path=$(readlink -f /opt/codex/current || :)
    if [[ "$current_path" == /opt/codex/releases/"$version-${artifact_hash:0:16}-"* && -d "$current_path" ]] &&
       [[ $(package_content_sha256 "$current_path") == "$expected" ]]; then
        artifact="$current_path"
    fi
    sudo -n install -d -m0755 /opt/codex/releases
    if ! sudo -n test -d "$artifact"; then
        stage=$(sudo -n mktemp -d /opt/codex/releases/.staging.XXXXXXXX)
        sudo -n cp -a --reflink=auto "$candidate/." "$stage/"
        sudo -n chown -hR root:root "$stage"
        sudo -n chmod -R a+rX,go-w "$stage"
        sudo -n mv -T "$stage" "$artifact"
    fi
    [[ $(package_content_sha256 "$artifact") == "$expected" ]]
    [[ $(readlink /usr/local/bin/codex) == /opt/codex/bin/codex ||
       $(readlink /usr/local/bin/codex) == /opt/codex/current/bin/codex ]]
    python3 "$here/release-retention.py" activate "$state" /opt/codex "$artifact" --sudo
    sudo -n ln -sfnT /opt/codex/current/bin/codex /usr/local/bin/codex.estate-new
    sudo -n mv -Tf /usr/local/bin/codex.estate-new /usr/local/bin/codex
    echo "Atlas canonical CLI: $release"
)
# Explicitly enrolled estate member. The existing owner administrator may
# install qualified public binaries and run maintenance as this Unix user.
# No new sudo grant, credential access, socket sharing or quota routing.
apply_chris() (
    set -euo pipefail
    local member=chris uid member_home artifact stage expected rc
    uid=$(id -u "$member")
    member_home=$(getent passwd "$member" | cut -d: -f6)
    [[ "$uid" == 1001 && "$member_home" == /home/chris ]]
    local -a as_member=(sudo -n -H -u "$member" env "XDG_RUNTIME_DIR=/run/user/$uid" "DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$uid/bus")
    expected=$(package_content_sha256 "$candidate")
    artifact=$(readlink -f /opt/codex/current)
    [[ "$artifact" == /opt/codex/releases/"$version-${artifact_hash:0:16}-"* && -d "$artifact" ]]
    # Small immutable controller snapshot delivered as the member, not via
    # a root write into a user-controlled directory.
    stage=$("${as_member[@]}" sh -c 'umask 077; mkdir -p "$HOME/.local/state/codex-release"; mktemp -d "$HOME/.local/state/codex-release/.controller.XXXXXXXX"')
    trap '"${as_member[@]}" rm -rf -- "$stage"' EXIT
    tar -C "$here" -cf - promote-estate-member.sh package-manifest.sh worker-drain.mjs apply-native-profile.py verify-native-runtime.py |
        "${as_member[@]}" tar -xf - -C "$stage"
    "${as_member[@]}" tee "$stage/features.toml" < "$profile" >/dev/null
    if same_policy chris; then
        "${as_member[@]}" touch "$stage/equivalent-policy"
    fi
    rc=0
    "${as_member[@]}" bash "$stage/promote-estate-member.sh" "$artifact" "$stage/features.toml" "$release" "$expected" || rc=$?
    if [[ "$rc" == 75 ]]; then
        echo 'Chris promotion deferred; next existing release cycle will retry'
        return 75
    fi
    [[ "$rc" == 0 ]]
    printf '%s\n' "$release" > "$state/chris.applied.new"
    mv "$state/chris.applied.new" "$state/chris.applied"
)
# Independent hosts: an offline Fedora must not hold Atlas back.
# Do not use 'if apply_atlas' here: Bash suppresses errexit inside conditionals.
set +e
apply_atlas
a=$?
apply_fedora
f=$?
p=1
c=1
if [[ "$a" == 0 && $(cat "$state/atlas.applied" 2>/dev/null || :) == "$release" ]]; then
    # Invoke outside a conditional so the function's errexit remains effective.
    publish_atlas_cli
    p=$?
fi
if [[ "$p" == 0 ]]; then
    apply_chris
    c=$?
fi
set -e
printf 'Release cycle results: Atlas=%s Fedora=%s CLI=%s Chris=%s\n' "$a" "$f" "$p" "$c"
# Publish only the operational evidence already collected by this cycle.
# A failed observation is never promoted to healthy; retain the last snapshot
# with its original timestamp if publication itself fails.
publish_inventory() (
    set -euo pipefail
    local staged rootstage
    staged=$(mktemp "$state/.inventory.XXXXXXXX")
    trap 'rm -f -- "$staged"' EXIT
    python3 "$here/runtime-inventory.py" "$state" "$release" "$a" "$f" "$c" "$(date +%s)" > "$staged"
    sudo -n install -d -o root -g root -m0755 /var/lib/atlas-codex
    rootstage=$(sudo -n mktemp /var/lib/atlas-codex/.runtimes.XXXXXXXX)
    sudo -n install -o root -g root -m0644 "$staged" "$rootstage"
    sudo -n mv -Tf "$rootstage" /var/lib/atlas-codex/runtimes.json
)
set +e
publish_inventory
inventory_rc=$?
set -e
if (( inventory_rc != 0 )); then echo 'Runtime inventory publication failed; prior observation retained' >&2; fi
reconcile_retention
(( a == 0 && f == 0 && p == 0 && (c == 0 || c == 75) ))
