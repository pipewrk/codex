#!/usr/bin/env bash
# Publish a completed native package without competing for the live cycle lock.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 2 ]] || { echo "Usage: $0 <complete-native-package> <qualification.json|--operator-recovery>" >&2; exit 2; }
source=$(realpath "$1")
receipt=$2
for f in codex-package.json bin/codex bin/codex-exec-server bin/codex-code-mode-host; do test -f "$source/$f"; done
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state" "$state/packages" "$state/publications"
source "$here/package-manifest.sh"
digest=$(package_sha256 "$source")
publication=$(mktemp -d "$state/publications/.incoming.XXXXXXXX")
tmp=$(mktemp -d "$state/packages/.publish.XXXXXXXX")
trap 'rm -rf -- "$tmp" "$publication"' EXIT
if [[ "$receipt" == --operator-recovery ]]; then
    cp "$here/features.toml" "$publication/features.toml"
    python3 "$here/qualification-receipt.py" recovery "$digest" "$publication/features.toml" "$publication/qualification.json"
else
    cp "$receipt" "$publication/qualification.json"
    cp "$(dirname -- "$receipt")/features.toml" "$publication/features.toml"
fi
mode=$(python3 "$here/qualification-receipt.py" verify "$publication/qualification.json" "$digest" "$publication/features.toml")
python3 "$here/audit-features.py" "$source/bin/codex" "$publication/features.toml" --reconcile
retained="$state/packages/$digest"
if [[ ! -d "$retained" ]]; then
    cp -a "$source/." "$tmp/"
    [[ $(package_sha256 "$tmp") == "$digest" ]]
    if ! mv -T "$tmp" "$retained" 2>/dev/null; then
        [[ -d "$retained" ]]
    fi
fi
[[ $(package_sha256 "$retained") == "$digest" ]]
receipt_hash=$(sha256sum "$publication/qualification.json" | cut -d' ' -f1)
published="$state/publications/$digest-$receipt_hash"
if ! mv -T "$publication" "$published" 2>/dev/null; then
    cmp "$publication/qualification.json" "$published/qualification.json"
    cmp "$publication/features.toml" "$published/features.toml"
fi
pointer=$(mktemp "$state/.desired.XXXXXXXX")
printf '%s\n%s\n' "$retained" "$published" > "$pointer"
mv -T "$pointer" "$state/desired-package"
printf 'Published desired package %s (%s)\n' "$digest" "$mode"
systemctl --user start --no-block codex-release-cycle.service
