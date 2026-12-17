#!/usr/bin/env python3
"""Validate the deliberately narrow, native feature-policy publication contract."""
import hashlib
import json
import sys
import tomllib
from pathlib import Path

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def read(path):
    data = tomllib.loads(path.read_text())
    if not set(data) <= {"features", "maintenance"} or not isinstance(data.get("features"), dict):
        raise ValueError("Expected features and optional maintenance tables")
    features = data["features"]
    if not features or any(type(v) is not bool for v in features.values()):
        raise ValueError("Feature policy requires explicit boolean values")
    maintenance = data.get("maintenance", {})
    if not isinstance(maintenance, dict) or not set(maintenance) <= {"shutdown_grace_seconds"}:
        raise ValueError("Unknown maintenance setting")
    grace = maintenance.get("shutdown_grace_seconds", 300)
    if type(grace) is not int or not 0 <= grace <= 300:
        raise ValueError("Shutdown grace outside native bounds")
    return features

def validate(baseline, profile):
    if read(baseline).keys() != read(profile).keys():
        raise ValueError("Managed feature keys changed; explicit migration required")

def main():
    mode, *args = sys.argv[1:]
    if mode == "validate":
        baseline, profile = map(Path, args)
        validate(baseline, profile)
    elif mode == "receipt":
        baseline, profile, native_receipt, audit_log, destination = map(Path, args)
        validate(baseline, profile)
        native = json.loads(native_receipt.read_text())
        if native.get("mode") != "qualified":
            raise ValueError("Policy publication requires a qualified native package")
        if native.get("profile_sha256") != sha(baseline):
            raise ValueError("Native baseline mismatch")
        if "Verified all applicable explicit overrides" not in audit_log.read_text():
            raise ValueError("Missing native feature acceptance evidence")
        receipt = {
            "schema_version": 1,
            "policy_kind": "native_feature_overrides",
            "policy_sha256": sha(profile),
            "runtime_package_sha256": native["package_sha256"],
            "native_receipt_sha256": sha(native_receipt),
            "native_feature_audit_sha256": sha(audit_log),
        }
        destination.write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n")
    else:
        raise ValueError("Unknown policy command")

if __name__ == "__main__":
    main()
