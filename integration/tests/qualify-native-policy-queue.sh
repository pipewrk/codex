#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
binary=$(readlink -f "${1:-/usr/local/bin/codex}")
d=$(sudo -n mktemp -d /run/codex-policy-queue.XXXXXXXX)
trap 'sudo -n rm -rf -- "$d"' EXIT
sudo -n chmod 0755 "$d"
sudo -n install -d -m0755 "$d/tests" "$d/worker-mcp" "$d/managed"
sudo -n install -m0644 "$here/native-policy-queue-smoke.mjs" "$d/tests/"
sudo -n install -m0644 "$here/../worker-mcp/native-config.mjs" "$d/worker-mcp/"
printf '[features]\ndaemon_updates = false\n' | sudo -n tee "$d/managed/requirements.toml" >/dev/null
sudo -n systemd-run --quiet --wait --pipe --collect --unit="codex-policy-queue-fixture-$(date +%s)" \
  --property=DynamicUser=yes --property=PrivateNetwork=yes --property=PrivateDevices=yes \
  --property=ProtectHome=yes --property=ProtectSystem=strict --property=NoNewPrivileges=yes \
  --property="BindReadOnlyPaths=$d/managed:/etc/codex" \
  --property=RuntimeMaxSec=65s --property=TimeoutStopSec=3s --property=MemoryMax=768M --property=TasksMax=256 \
  /usr/bin/node "$d/tests/native-policy-queue-smoke.mjs" "$binary"
