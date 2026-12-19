#!/usr/bin/env bash
# Disposable native execution qualification; no real account or host access.
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
node --test "$here/project-context.test.mjs" "$here/lease.test.mjs" "$here/../mcp-authority/assignment.test.mjs"
d=$(sudo -n mktemp -d /run/atlas-project-fixture.XXXXXXXX)
trap 'sudo -n rm -rf -- "$d"' EXIT
sudo -n chmod 0755 "$d"
sudo -n install -d -m0755 "$d/codex-delegation" "$d/mcp-authority"
printf '%s\n' 'OUTSIDE-FIXTURE-PROTECTED-VALUE' | sudo -n tee "$d/protected.txt" >/dev/null
sudo -n chmod 0600 "$d/protected.txt"
sudo -n install -m0644 "$here/lease.mjs" "$here/project-context.mjs" "$here/delegated-command-probe.mjs" "$d/codex-delegation/"
sudo -n install -m0644 "$here/../mcp-authority/assignment.mjs" "$d/mcp-authority/"
sudo -n systemd-run --quiet --wait --pipe --collect \
  --unit="atlas-project-fixture-$(date +%s)" \
  --property=DynamicUser=yes --property=PrivateNetwork=yes \
  --property=PrivateDevices=yes --property=ProtectHome=yes \
  --property=ProtectSystem=strict --property=NoNewPrivileges=yes \
  --property=RuntimeMaxSec=45s --property=TimeoutStopSec=3s \
  --property=MemoryMax=768M --property=TasksMax=256 \
  /usr/bin/node "$d/codex-delegation/delegated-command-probe.mjs" "$d/protected.txt"
