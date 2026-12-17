#!/usr/bin/env python3
"""Read-only verification of the selected package, running daemon and profile."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tomllib

host, encoded_profile = sys.argv[1:]
home = Path.home() / ".codex"
binary = home / "packages/app-server-daemon/current/bin/codex"
policy = tomllib.loads(base64.b64decode(encoded_profile).decode())
profile = policy["features"]

def require(condition, message):
    if not condition:
        raise SystemExit(message)

def output(*args):
    return subprocess.check_output(args, text=True)

status = json.loads(output(str(binary), "app-server", "daemon", "version"))
require(status.get("status") == "running", "Native daemon is not running")
version = output(str(binary), "--version").split()[-1]
require(status.get("managedCodexVersion") == status.get("appServerVersion") == version,
        "Native daemon version mismatch")

if host == "atlas":
    pids = [json.loads((home / "app-server-daemon/daemon.pid").read_text())["pid"]]
elif host == "fedora":
    group = output("systemctl", "--user", "show", "codex-remote.service",
                   "-p", "ControlGroup", "--value").strip()
    require(group.startswith("/user.slice/"), "Unexpected supervisor cgroup")
    pids = [int(p) for p in (Path("/sys/fs/cgroup") / group.lstrip("/") / "cgroup.procs").read_text().split()]
else:
    raise SystemExit("Unsupported managed runtime")

matches = []
for pid in pids:
    try:
        if not os.path.samefile(f"/proc/{pid}/exe", binary):
            continue
        args = Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
        if b"app-server" in args and b"daemon" not in args:
            matches.append(pid)
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        continue
require(len(matches) == 1, "Running App Server does not match selected executable")

# Check actual configured features, not just a profile receipt. Retired
# switches follow the existing reconciliation policy.
actual = {}
for line in output(str(binary), "features", "list").splitlines():
    key, remainder = line.split(maxsplit=1)
    stage, enabled = remainder.rsplit(maxsplit=1)
    actual[key] = (stage.strip(), enabled == "true")
config = tomllib.loads((home / "config.toml").read_text()).get("features", {})
for key, expected in profile.items():
    if key not in actual or actual[key][0] in ("removed", "deprecated"):
        require(key not in config, f"Retired feature override remains: {key}")
        continue
    require(config.get(key) == expected and actual[key][1] == expected,
            f"Managed feature mismatch: {key}")
settings=json.loads((home / "app-server-daemon/settings.json").read_text())
require(settings.get("shutdownGraceSeconds")==policy.get("maintenance",{}).get("shutdown_grace_seconds",300),
        "Native shutdown grace mismatch")
require(settings.get("updater",{}).get("autoUpdateEnabled") is False, "Unexpected independent updater")
print(f"{host}: running selected native executable; {len(profile)} reviewed feature entries reconciled")
