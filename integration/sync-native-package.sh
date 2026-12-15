#!/usr/bin/env bash
# Transport a complete Codex package over SSH; leave live activation to native lifecycle.
set -euo pipefail
umask 077
if [[ $# != 2 ]]; then
    echo "Usage: $0 <complete-package-directory> <ssh-host-alias>" >&2
    exit 2
fi
source_package=$(realpath "$1")
host=$2
[[ "$host" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || { echo "Use an SSH host alias" >&2; exit 2; }
for file in codex-package.json bin/codex bin/codex-exec-server bin/codex-code-mode-host; do
    test -f "$source_package/$file"
done
# The native package manifest names the target; this pipeline currently transports
# Linux x86_64 packages between compatible hosts, not platform-specific credentials.
target=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["target"])' "$source_package/codex-package.json")
[[ "$target" =~ ^x86_64-unknown-linux-(musl|gnu)$ ]] || { echo "Unsupported package target: $target" >&2; exit 2; }
[[ $(ssh -o BatchMode=yes "$host" 'uname -s; uname -m') == $'Linux\nx86_64' ]] || { echo "Destination platform mismatch" >&2; exit 2; }
manifest() (
    cd "$1"
    export LC_ALL=C
    find . -type f -print0 | sort -z | xargs -0 -r sha256sum
    find . -type l -printf 'link %p -> %l\n' | sort
    find . -printf 'mode %m %y %p\n' | sort
)
digest=$(manifest "$source_package" | sha256sum | cut -d' ' -f1)
stage=$(ssh -o BatchMode=yes "$host" 'umask 077; mkdir -p "$HOME/.local/share/codex-package-artifacts"; mktemp -d "$HOME/.local/share/codex-package-artifacts/.incoming.XXXXXXXX"')
[[ "$stage" =~ ^/[a-zA-Z0-9_./-]+/\.incoming\.[a-zA-Z0-9]+$ ]] || { echo "Unexpected remote staging path" >&2; exit 1; }
cleanup() { ssh -o BatchMode=yes "$host" "rm -rf -- '$stage'" || true; }
trap cleanup EXIT
rsync -a --safe-links --no-owner --no-group -e 'ssh -o BatchMode=yes' "$source_package/" "$host:$stage/"
# Reuse the exact manifest implementation remotely; verify the staged bytes and
# exercise native package pinning in an empty home without starting a daemon.
{
    declare -f manifest
    cat <<'REMOTE'
set -euo pipefail
umask 077
stage=$1
expected=$2
actual=$(manifest "$stage" | sha256sum | cut -d' ' -f1)
[[ "$actual" == "$expected" ]] || { echo "Package digest mismatch" >&2; exit 1; }
root="$HOME/.local/share/codex-package-artifacts"
artifact="$root/$expected"
if [[ -e "$artifact" ]]; then
    [[ $(manifest "$artifact" | sha256sum | cut -d' ' -f1) == "$expected" ]]
else
    mv -T -- "$stage" "$artifact"
fi
q=$(mktemp -d "$root/.qualify.XXXXXXXX")
trap 'rm -rf -- "$q"' EXIT
mkdir -m 700 "$q/home"
export CODEX_HOME="$q/home"
unset OPENAI_API_KEY CODEX_API_KEY
"$artifact/bin/codex" --version
"$artifact/bin/codex" app-server daemon update --from-cli --yes
"$CODEX_HOME/packages/app-server-daemon/current/bin/codex" --version
test ! -e "$CODEX_HOME/auth.json"
test ! -e "$CODEX_HOME/packages/app-server-daemon/auto-update-version"
printf 'qualified_artifact=%s\npackage_sha256=%s\n' "$artifact" "$expected"
REMOTE
} | ssh -o BatchMode=yes "$host" "bash -s -- '$stage' '$digest'"
