#!/usr/bin/env bash
# Run under the qualification lock. Preserve the fixed build path and cache.
set -euo pipefail
umask 077
repo=$(realpath "$1")
work=$2
revision=$(git -C "$repo" rev-parse "$3^{commit}")
legacy="$work.legacy"
canonical=$(git -C "$repo" rev-parse --path-format=absolute --git-common-dir)

clean_source() {
    local path=$1
    # Preserve the previously qualified Cargo.lock normalization only when the
    # exact bytes already exist in the requested committed revision.
    if ! git -C "$path" diff --quiet; then
        [[ $(git -C "$path" diff --name-only) == codex-rs/Cargo.lock ]]
        git -C "$repo" show "$revision:codex-rs/Cargo.lock" | cmp - "$path/codex-rs/Cargo.lock"
        git -C "$path" restore --source=HEAD --worktree -- codex-rs/Cargo.lock
    fi
    test -z "$(git -C "$path" status --porcelain)"
}

check_legacy() {
    local path=$1 line
    [[ -f "$path/.git" ]]
    [[ $(git -C "$path" rev-parse --path-format=absolute --git-common-dir) == "$canonical" ]]
    if git -C "$path" symbolic-ref -q HEAD >/dev/null; then
        echo 'Qualification source must be detached' >&2; return 1
    fi
    clean_source "$path"
    while IFS= read -r line; do
        case "$line" in
            ''|'!! codex-rs/target/'|'!! integration/worker-mcp/node_modules/'|'!! codex-rs/scripts/__pycache__/'|'!! scripts/codex_package/__pycache__/') ;;
            *) echo "Unclassified qualification source material: $line" >&2; return 1 ;;
        esac
    done < <(git -C "$path" status --porcelain --ignored)
}

if [[ -f "$work/.git" ]]; then
    test ! -e "$legacy"
    check_legacy "$work"
    git -C "$repo" worktree move "$work" "$legacy"
fi

if [[ ! -e "$work" ]]; then
    # This is a managed publication input, not a linked Git worktree. Clone
    # locally; no remote credentials, floating revision or shared object store.
    stage=$(mktemp -d "$(dirname "$work")/.qualification-source.XXXXXXXX")
    trap 'rm -rf -- "$stage"' EXIT
    git clone --quiet --local --no-checkout -- "$repo" "$stage"
    git -C "$stage" fetch --quiet --no-tags "$repo" "$revision"
    git -C "$stage" switch --quiet --detach "$revision"
    mv -T "$stage" "$work"
    trap - EXIT
fi

[[ -d "$work/.git" && ! -L "$work/.git" ]]
[[ $(git -C "$work" rev-parse --path-format=absolute --git-common-dir) == "$work/.git" ]]
[[ $(git -C "$work" remote get-url origin) == "$repo" ]]
clean_source "$work"
git -C "$work" fetch --quiet --no-tags "$repo" "$revision"
git -C "$work" switch --quiet --detach "$revision"

# Resume an interrupted conversion without overwriting either cache. The old
# source remains registered and recoverable until the independent input is ready.
if [[ -e "$legacy" ]]; then
    check_legacy "$legacy"
    for cache in codex-rs/target integration/worker-mcp/node_modules; do
        if [[ -e "$legacy/$cache" || -L "$legacy/$cache" ]]; then
            test ! -e "$work/$cache" && test ! -L "$work/$cache"
            mkdir -p "$(dirname "$work/$cache")"
            mv -T "$legacy/$cache" "$work/$cache"
        fi
    done
    git -C "$repo" worktree remove "$legacy"
fi
[[ $(git -C "$work" rev-parse HEAD) == "$revision" ]]
test -z "$(git -C "$work" status --porcelain)"
