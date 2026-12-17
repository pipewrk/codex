#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
reader=$(readlink -f "$1")
binary=$(readlink -f "${2:-/usr/local/bin/codex}")
d=$(sudo -n mktemp -d /run/codex-remote-client.XXXXXXXX)
trap 'sudo -n rm -rf -- "$d"' EXIT
sudo -n chmod 0755 "$d"
sudo -n install -m0755 "$reader" "$d/estate-read"
sudo -n install -m0644 "$here/native-remote-client-smoke.mjs" "$d/smoke.mjs"
sudo -n install -d -m0755 "$d/node_modules"
sudo -n cp -a "$here/../worker-mcp/node_modules/ws" "$d/node_modules/ws"
sudo -n chown -hR root:root "$d/node_modules"
sudo -n chmod -R a+rX,go-w "$d/node_modules"
sudo -n systemd-run --quiet --wait --pipe --collect --unit="codex-remote-client-fixture-$(date +%s)" \
  --property=DynamicUser=yes --property=PrivateNetwork=yes --property=PrivateDevices=yes \
  --property=ProtectHome=yes --property=ProtectSystem=strict --property=NoNewPrivileges=yes \
  --property=RuntimeMaxSec=65s --property=TimeoutStopSec=3s --property=MemoryMax=768M --property=TasksMax=256 \
  /usr/bin/node "$d/smoke.mjs" "$binary" "$d/estate-read"
