#!/usr/bin/env bash
# Build a pinned integration revision once; publish only a tested complete package.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/.." && pwd)
root="${CODEX_DEV_ROOT:-$HOME/.local/share/codex-dev-toolchain}"
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state" "$root"
if [[ ${CODEX_QUALIFICATION_LOCKED:-} != 1 ]]; then
    exec flock -o "$state/qualification.lock" env CODEX_QUALIFICATION_LOCKED=1 "$0" "$@"
fi
unset CODEX_QUALIFICATION_LOCKED
revision=$(git -C "$repo" rev-parse "${1:-refs/heads/federated-workers}^{commit}")
work="$root/check-worktree"
bash "$here/prepare-qualification-source.sh" "$repo" "$work" "$revision"
exec bash "$work/integration/qualify-native-revision.sh" "$revision" "$root" "$state"
