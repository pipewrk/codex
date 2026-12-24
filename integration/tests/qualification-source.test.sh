#!/usr/bin/env bash
# Disposable local fixture; no production checkout, build or publication.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")/.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
repo="$tmp/repo"
work="$tmp/check-worktree"
git init -q -b main "$repo"
mkdir -p "$repo/codex-rs" "$repo/integration/worker-mcp"
printf '/codex-rs/target/\n/integration/worker-mcp/node_modules/\n' > "$repo/.gitignore"
printf 'original\n' > "$repo/codex-rs/Cargo.lock"
printf 'fixture\n' > "$repo/integration/worker-mcp/README.md"
git -C "$repo" add .
git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm first
first=$(git -C "$repo" rev-parse HEAD)
git -C "$repo" worktree add --quiet --detach "$work" "$first"
mkdir -p "$work/codex-rs/target" "$work/integration/worker-mcp/node_modules"
printf 'native cache\n' > "$work/codex-rs/target/fixture"
printf 'adapter cache\n' > "$work/integration/worker-mcp/node_modules/fixture"
printf 'accepted\n' > "$repo/codex-rs/Cargo.lock"
git -C "$repo" add .
git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm second
second=$(git -C "$repo" rev-parse HEAD)
bash "$here/prepare-qualification-source.sh" "$repo" "$work" "$second"
[[ $(git -C "$repo" worktree list --porcelain | grep -c '^worktree ') == 1 ]]
[[ -d "$work/.git" && ! -e "$work.legacy" ]]
[[ $(git -C "$work" rev-parse HEAD) == "$second" ]]
grep -qx 'native cache' "$work/codex-rs/target/fixture"
grep -qx 'adapter cache' "$work/integration/worker-mcp/node_modules/fixture"
bash "$here/prepare-qualification-source.sh" "$repo" "$work" "$first"
[[ $(git -C "$work" rev-parse HEAD) == "$first" ]]
grep -qx 'native cache' "$work/codex-rs/target/fixture"
printf 'unpublished\n' > "$work/integration/worker-mcp/README.md"
if bash "$here/prepare-qualification-source.sh" "$repo" "$work" "$second"; then
    echo 'Unexpected dirty source accepted' >&2; exit 1
fi
grep -qx 'unpublished' "$work/integration/worker-mcp/README.md"
echo 'PASS independent pinned qualification source, legacy cache migration and dirty-source preservation'
