#!/usr/bin/python3 -I
"""Operate only Codex adapter units projected by native estate authority."""
import json
import os
from pathlib import Path
import pwd
import re
import stat
import subprocess
import sys

POLICY = Path("/etc/atlas-codex/identity.json")
NAME = re.compile(r"[a-z_][a-z0-9_-]{0,31}")


def adapter_units(policy, lookup=pwd.getpwnam):
    if policy.get("schemaVersion") != 1 or not isinstance(policy.get("members"), list):
        raise ValueError("Invalid native identity projection")
    members, names, uids = [], set(), set()
    for member in policy["members"]:
        name, uid = member.get("username"), member.get("uid")
        if (not isinstance(name, str) or not NAME.fullmatch(name)
                or type(uid) is not int or uid <= 0 or name in names or uid in uids):
            raise ValueError("Invalid native member identity")
        account = lookup(name)
        if account.pw_name != name or account.pw_uid != uid:
            raise ValueError("Native member identity changed")
        names.add(name)
        uids.add(uid)
        members.append("atlas-codex-member@" + name + ".service")
    return ["atlas-codex-mcp.service", *members, "atlas-codex-session-runner.service"]


def read_policy():
    parent = POLICY.parent.lstat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid != 0 or parent.st_mode & 0o022:
        raise ValueError("Untrusted identity directory")
    fd = os.open(POLICY, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd) as stream:
        item = os.fstat(stream.fileno())
        if not stat.S_ISREG(item.st_mode) or item.st_uid != 0 or item.st_mode & 0o022:
            raise ValueError("Untrusted identity projection")
        return json.load(stream)


def execute(operation, units, run=subprocess.run):
    if operation == "health":
        return 0 if all(run(["/usr/bin/systemctl", "is-active", "--quiet", unit], check=False).returncode == 0 for unit in units) else 1
    return run(["/usr/bin/systemctl", operation, *units], check=False).returncode


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ("restart", "stop", "health"):
        raise SystemExit(2)
    operation = sys.argv[1]
    if operation != "health" and os.geteuid() != 0:
        raise SystemExit("Native adapter operation requires the installed scoped authority")
    units = adapter_units(read_policy())
    raise SystemExit(execute(operation, units))


if __name__ == "__main__":
    main()
