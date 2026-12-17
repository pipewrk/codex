#!/usr/bin/env python3
"""Project the existing release controller's operational receipts. No account data."""
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

RELEASE = re.compile(r"\d+\.\d+\.\d+-[a-f0-9]{16}-[a-f0-9]{12}")

def snapshot(state, desired, observed, results):
    if not RELEASE.fullmatch(desired):
        raise ValueError("Invalid desired release")
    entries = []
    for key, runtime, host in (("atlas", "atlas-primary", "atlas"),
                               ("fedora", "fedora-primary", "fedora"),
                               ("chris", "atlas-chris", "atlas")):
        try:
            applied = (state / f"{key}.applied").read_text().strip()
        except OSError:
            applied = None
        if applied and not RELEASE.fullmatch(applied):
            applied = None
        rc = results[key]
        verification = "verified" if rc == 0 and applied else "deferred" if rc == 75 else "unverified"
        entries.append({"runtimeId": runtime, "host": host, "appliedRelease": applied,
                        "verification": verification})
    return {"schemaVersion": 1, "observedAt": observed.isoformat(),
            "desiredRelease": desired, "runtimes": entries}

if __name__ == "__main__":
    state, desired, atlas, fedora, chris, stamp = sys.argv[1:]
    observed = datetime.fromtimestamp(float(stamp), timezone.utc)
    print(json.dumps(snapshot(Path(state), desired, observed,
                              dict(atlas=int(atlas), fedora=int(fedora), chris=int(chris)))))
