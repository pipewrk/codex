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
if [[ ! -d "$work" ]]; then
    git -C "$repo" worktree add --detach "$work" "$revision"
else
    # Only the old disposable lock normalisation may differ; never discard edits.
    if ! git -C "$work" diff --quiet; then
        [[ $(git -C "$work" diff --name-only) == codex-rs/Cargo.lock ]]
        git -C "$repo" show "$revision:codex-rs/Cargo.lock" | cmp - "$work/codex-rs/Cargo.lock"
        # Exact bytes already exist in the merged commit. Clear only this
        # disposable working-copy difference before switching to that commit.
        git -C "$work" restore --source=HEAD --worktree -- codex-rs/Cargo.lock
    fi
    git -C "$work" switch --detach "$revision"
fi
test -z "$(git -C "$work" status --porcelain --untracked-files=no)"
exec bash "$work/integration/qualify-native-revision.sh" "$revision" "$root" "$state"
