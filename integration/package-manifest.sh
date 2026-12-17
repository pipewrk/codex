# Shared native-package identity. Preserve the deployed transport digest format.
package_manifest() (
    set -euo pipefail
    cd "$1"
    export LC_ALL=C
    find . -type f -print0 | sort -z | xargs -0 -r sha256sum
    find . -type l -printf 'link %p -> %l\n' | sort
    find . -printf 'mode %m %y %p\n' | sort
)
package_sha256() (
    set -euo pipefail
    package_manifest "$1" | sha256sum | cut -d' ' -f1
)
# Native installation may add this one compatibility link. Verify its exact
# target before excluding it from the installed-payload comparison.
package_payload_sha256() (
    set -euo pipefail
    cd "$1"
    if [[ -L codex ]]; then
        [[ $(readlink codex) == bin/codex ]] || { echo "Unexpected native launcher link" >&2; exit 1; }
        package_manifest . | sed -e '/^link \.\/codex -> bin\/codex$/d' -e '/^mode [0-9]* l \.\/codex$/d' | sha256sum | cut -d' ' -f1
    else
        package_sha256 .
    fi
)

# Content-only identity for root-owned shared distribution with normalised
# permissions. The original qualification still verifies the full manifest.
package_content_sha256() (
    set -euo pipefail
    cd "$1"
    if [[ -L codex ]]; then
        [[ $(readlink codex) == bin/codex ]] || exit 1
    fi
    package_manifest . | sed -e '/^mode /d' -e '/^link \.\/codex -> bin\/codex$/d' | sha256sum | cut -d' ' -f1
)
