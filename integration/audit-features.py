#!/usr/bin/env python3
"""Compare a candidate's actual feature registry with a proposed native profile.

Read-only audit: a fresh home establishes defaults; a second fresh home loads
only the proposed feature overrides. Neither starts a daemon or uses live auth.
"""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import tomllib

def inventory(binary, home):
    env = dict(os.environ, CODEX_HOME=str(home))
    for key in ("OPENAI_API_KEY", "CODEX_API_KEY"):
        env.pop(key, None)
    output = subprocess.check_output([str(binary), "features", "list"], env=env, text=True)
    rows = {}
    for line in output.splitlines():
        key, remainder = line.split(maxsplit=1)
        stage, enabled = remainder.rsplit(maxsplit=1)
        if enabled not in ("true", "false"):
            raise ValueError(f"Unexpected feature registry row: {line}")
        rows[key] = (stage.strip(), enabled == "true")
    return rows

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("profile", type=Path)
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    profile = args.profile.read_text()
    requested = tomllib.loads(profile)["features"]
    root = Path.home() / ".local/share/codex-package-artifacts"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".features.", dir=root) as tmp:
        home = Path(tmp)
        defaults = inventory(binary, home)
        (home / "config.toml").write_text(profile)
        effective = inventory(binary, home)
    print(subprocess.check_output([str(binary), "--version"], text=True).strip())
    failures = []
    for key, wanted in requested.items():
        if key not in defaults:
            failures.append(f"UNKNOWN {key}")
            continue
        stage, default = defaults[key]
        actual = effective[key][1]
        if stage in ("removed", "deprecated") or actual != wanted:
            failures.append(f"REVIEW {key}: {stage}, requested={wanted}, effective={actual}")
        print(f"{key:40} {stage:18} default={str(default):5} candidate={actual}")
    print("\nOther disabled, non-removed features for release review:")
    for key, (stage, enabled) in defaults.items():
        if not enabled and key not in requested and stage not in ("removed", "deprecated"):
            print(f"{key:40} {stage}")
    if failures:
        raise SystemExit("\n".join(failures))
    print(f"\nVerified {len(requested)} explicit overrides; no removed or deprecated switches.")

if __name__ == "__main__":
    main()
