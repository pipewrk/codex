#!/usr/bin/env bash
# Publish a completed native package without waiting for the live cycle lock.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 2 ]] || { echo "Usage: $0 <complete-native-package> <qualification.json|--operator-recovery>" >&2; exit 2; }
source=$(realpath "$1")
receipt=$2
for f in codex-package.json bin/codex bin/codex-exec-server bin/codex-code-mode-host; do test -f "$source/$f"; done
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state" "$state/packages" "$state/publications"
if [[ ${CODEX_QUALIFICATION_LOCKED:-} != 1 ]]; then
    exec flock -o "$state/qualification.lock" env CODEX_QUALIFICATION_LOCKED=1 "$0" "$@"
fi
unset CODEX_QUALIFICATION_LOCKED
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
if [[ ! -d "$retained" ]] &&
   ! python3 "$here/release-retention.py" retain-build "$state" "$source" "$digest"; then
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
touch "$state/retention-requested"
mv -T "$pointer" "$state/desired-package"
printf 'Published desired package %s (%s)\n' "$digest" "$mode"
# Both complete payloads were verified above. Canonicalise an existing
# duplicate in this build even if the coordinator is busy.
if ! python3 "$here/release-retention.py" compact-build "$state" "$source" "$digest"; then
    echo 'Build package compaction deferred to retention' >&2
fi
# Qualification holds its existing lock here. Do not wait on a live cycle.
if ! flock -n -o "$state/cycle.lock" python3 "$here/release-retention.py" prune "$state" /opt/codex --sudo; then
    echo 'Release retention deferred to the coordinator' >&2
fi
if ! systemctl --user start --no-block codex-release-cycle.service; then
    echo 'Package published; activation will retry on the existing timer' >&2
fi
