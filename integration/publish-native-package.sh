#!/usr/bin/env bash
# Publish a completed native package without competing for the live cycle lock.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 1 ]] || { echo "Usage: $0 <complete-native-package>" >&2; exit 2; }
source=$(realpath "$1")
for f in codex-package.json bin/codex bin/codex-exec-server bin/codex-code-mode-host; do test -f "$source/$f"; done
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state" "$state/packages"
python3 "$here/audit-features.py" "$source/bin/codex" "$here/features.toml" --reconcile
manifest() (
    cd "$1"; export LC_ALL=C
    find . -type f -print0 | sort -z | xargs -0 -r sha256sum
    find . -type l -printf 'link %p -> %l\n' | sort
    find . -printf 'mode %m %y %p\n' | sort
)
digest=$(manifest "$source" | sha256sum | cut -d' ' -f1)
retained="$state/packages/$digest"
tmp=$(mktemp -d "$state/packages/.publish.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
if [[ ! -d "$retained" ]]; then
    cp -a "$source/." "$tmp/"
    [[ $(manifest "$tmp" | sha256sum | cut -d' ' -f1) == "$digest" ]]
    if ! mv -T "$tmp" "$retained" 2>/dev/null; then
        [[ -d "$retained" ]]
    fi
fi
[[ $(manifest "$retained" | sha256sum | cut -d' ' -f1) == "$digest" ]]
pointer=$(mktemp "$state/.desired.XXXXXXXX")
printf '%s\n' "$retained" > "$pointer"
mv -T "$pointer" "$state/desired-package"
printf 'Published desired package %s\n' "$digest"
systemctl --user start --no-block codex-release-cycle.service
