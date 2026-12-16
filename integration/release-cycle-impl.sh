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
mode=${1:-automatic}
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
    rm -f "$state/desired-package"
    mode=automatic
elif [[ "$mode" != automatic ]]; then
    echo "Usage: $0 [automatic|upstream|publish <package> <receipt|--operator-recovery>|seed <package>]" >&2; exit 2
fi
if [[ -z ${candidate:-} ]]; then
    if [[ -s "$state/desired-package" ]]; then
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
record_pending() {
    local host=$1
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
        if [[ $(cat "$state/atlas.applied" 2>/dev/null || :) == "$release" ]] &&
           [[ $(package_payload_sha256 "$live") == "$payload_hash" ]] &&
           verify_runtime atlas "$profile"; then
            echo "Atlas already current"; return 0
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
        if [[ $(cat "$state/fedora.applied" 2>/dev/null || :) == "$release" && "$remote_hash" == "$payload_hash" ]] &&
           verify_runtime fedora "$profile"; then
            echo "Fedora already current"; return 0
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
# Independent hosts: an offline Fedora must not hold Atlas back.
# Do not use 'if apply_atlas' here: Bash suppresses errexit inside conditionals.
set +e
apply_atlas
a=$?
apply_fedora
f=$?
set -e
printf 'Release cycle results: Atlas=%s Fedora=%s\n' "$a" "$f"
(( a == 0 && f == 0 ))
