#!/usr/bin/env bash
# One supported build-and-qualification path; manual recovery is explicit.
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
exec "$here/qualify-and-publish.sh" "$@"
