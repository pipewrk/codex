#!/usr/bin/env bash
# Use the native builder; successful complete builds enter the release cycle.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/.." && pwd)
cd "$repo"
export CODEX_REPO_ROOT="$repo"
state="$HOME/.local/state/codex-release/builds"
mkdir -p -m700 "$state"
revision=$(git rev-parse HEAD)
build=$(mktemp -d "$state/${revision:0:12}.XXXXXXXX")
printf '%s\n' "$revision" > "$build/source-revision"
git status --porcelain > "$build/source-status"
python3 scripts/build_codex_package.py --target x86_64-unknown-linux-musl --cargo-profile release --package-dir "$build/package" "$@"
"$here/publish-native-package.sh" "$build/package"
