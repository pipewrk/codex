#!/usr/bin/env bash
# Run each release cycle against one committed integration controller.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/.." && pwd)
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state"
if [[ ${1:-} == publish ]]; then
    shift
    exec "$here/publish-native-package.sh" "$@"
fi
if [[ ${CODEX_RELEASE_LOCKED:-} != 1 ]]; then
    exec flock -n -o "$state/cycle.lock" env CODEX_RELEASE_LOCKED=1 "$0" "$@"
fi
unset CODEX_RELEASE_LOCKED
revision=$(git -C "$repo" rev-parse 'refs/heads/federated-workers^{commit}')
snapshot=$(mktemp -d "$state/.cycle.XXXXXXXX")
trap 'rm -rf -- "$snapshot"' EXIT
git -C "$repo" archive "$revision" integration | tar -xf - -C "$snapshot"
printf 'Release controller revision %s\n' "$revision"
bash "$snapshot/integration/release-cycle-impl.sh" "$@"
