#!/usr/bin/env bash
# Founder-operated synthetic qualification only. No real model login or estate access.
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
node --test "$here/lease.test.mjs"
d=$(sudo -n mktemp -d /run/atlas-delegation-source.XXXXXXXX)
trap 'sudo -n rm -rf -- "$d"' EXIT
sudo -n chmod 0755 "$d"
sudo -n install -m 0644 "$here/lease.mjs" "$here/native-smoke.mjs" "$here/shared-runtime-smoke.mjs" "$d/"
sudo -n systemd-run --quiet --wait --pipe --collect \
  --unit="atlas-delegation-fixture-$(date +%s)" \
  --property=DynamicUser=yes --property=PrivateNetwork=yes \
  --property=PrivateDevices=yes --property=ProtectHome=yes \
  --property=ProtectSystem=strict --property=NoNewPrivileges=yes \
  --property=RuntimeMaxSec=50s --property=TimeoutStopSec=5s \
  --property=MemoryMax=512M --property=TasksMax=64 \
  /usr/bin/node "$d/native-smoke.mjs"

sudo -n systemd-run --quiet --wait --pipe --collect \
  --unit="atlas-shared-runtime-fixture-$(date +%s)" \
  --property=DynamicUser=yes --property=PrivateNetwork=yes \
  --property=PrivateDevices=yes --property=ProtectHome=yes \
  --property=ProtectSystem=strict --property=NoNewPrivileges=yes \
  --property=RuntimeMaxSec=60s --property=TimeoutStopSec=5s \
  --property=MemoryMax=512M --property=TasksMax=64 \
  /usr/bin/node "$d/shared-runtime-smoke.mjs"
