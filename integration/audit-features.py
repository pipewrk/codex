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
    parser.add_argument("--reconcile", action="store_true", help="Report retired switches rather than blocking the release")
    args = parser.parse_args()
    binary = args.binary.resolve(strict=True)
    profile = args.profile.read_text()
    requested = tomllib.loads(profile)["features"]
    root = Path.home() / ".local/share/codex-package-artifacts"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".features.", dir=root) as tmp:
        home = Path(tmp)
        defaults = inventory(binary, home)
        if args.reconcile:
            eligible = {k:v for k,v in requested.items() if k in defaults and defaults[k][0] not in ("removed","deprecated")}
            (home / "config.toml").write_text("[features]\n"+"".join(f"{k} = {str(v).lower()}\n" for k,v in eligible.items()))
        else:
            (home / "config.toml").write_text("[features]\n"+"".join(f"{k} = {str(v).lower()}\n" for k,v in requested.items()))
        effective = inventory(binary, home)
    print(subprocess.check_output([str(binary), "--version"], text=True).strip())
    failures = []
    for key, wanted in requested.items():
        if key not in defaults:
            if args.reconcile: print(f"RETIRED/UNKNOWN {key}: omit managed override; review release changes")
            else: failures.append(f"UNKNOWN {key}")
            continue
        stage, default = defaults[key]
        actual = effective[key][1]
        if args.reconcile and stage in ("removed","deprecated"):
            print(f"RETIRED {key}: omit managed override ({stage})")
            continue
        if stage in ("removed", "deprecated") or actual != wanted:
            failures.append(f"REVIEW {key}: {stage}, requested={wanted}, effective={actual}")
        print(f"{key:40} {stage:18} default={str(default):5} candidate={actual}")
    print("\nOther disabled, non-removed features for release review:")
    for key, (stage, enabled) in defaults.items():
        if not enabled and key not in requested and stage not in ("removed", "deprecated"):
            print(f"{key:40} {stage}")
    if failures:
        raise SystemExit("\n".join(failures))
    print("\nVerified all applicable explicit overrides; review retired/new flags above.")

if __name__ == "__main__":
    main()
