#!/usr/bin/env python3
"""Record and verify local qualification provenance, without exporting credentials."""
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

HEX = re.compile(r"[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
CHECKS = {
    "plugin_home": ("plugin-home-test.log", r"test result: ok\. 1 passed; 0 failed;"),
    "core_lifecycle": ("core-test.log", r"test result: ok\. 1 passed; 0 failed;"),
    "package_smoke": ("package-smoke.log", r"^PASS "),
    "worker_checkpoint": ("worker-drain-test.log", r"^# fail 0$"),
    "release_contracts": ("release-contracts-test.log", r"^PASS "),
    "declarative_contracts": ("contracts-test.log", r"^PASS "),
    "feature_registry": ("features-test.log", r"Verified all applicable explicit overrides"),
}

GUARDIAN_CHECK = {"guardian_account": ("guardian-account-test.log", r"test result: ok\. 1 passed; 0 failed;")}
WORKER_CHECK = {"ordinary_worker_rpc": ("ordinary-worker-rpc-test.log", r"test result: ok\. 1 passed; 0 failed;")}
WORKER_SMOKE = {"ordinary_worker_native_smoke": ("ordinary-worker-native-smoke.log", r"^PASS ")}
THREAD_USAGE_OWNER = {"thread_usage_owner": ("thread-usage-owner-test.log", r"test result: ok\. 1 passed; 0 failed;")}
MEMBER_SMOKE = {"member_work_native_smoke": ("member-work-native-smoke.log", r"^PASS ")}
MEMBER_SMOKE_PREFIXES = (
    "PASS owner broker automatically verifies native terminal receipt",
    "PASS actual trusted native Stop hook",
    "PASS canonical project resolution",
    "PASS same native thread continuation",
    "PASS native direct and bound commission",
    "PASS native recipient session activity",
    "PASS actual native hook and verified TaskGraph binding",
    "PASS native execution completes when the capture sink is unavailable",
    "PASS native goal without a budget",
    "PASS managed continuation of wrapped Goal completion",
)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def require(condition, message):
    if not condition:
        raise SystemExit(message)

def verify_member_smoke(path):
    lines = [line for line in path.read_text().splitlines() if line.startswith("PASS ")]
    require(len(lines) == len(MEMBER_SMOKE_PREFIXES) and
            all(sum(line.startswith(prefix) for line in lines) == 1
                for prefix in MEMBER_SMOKE_PREFIXES),
            "Missing or ambiguous native member smoke result")


def create(build, digest):
    results = {}
    for name, (filename, pattern) in (CHECKS | GUARDIAN_CHECK | WORKER_CHECK | WORKER_SMOKE | THREAD_USAGE_OWNER).items():
        path = build / filename
        matches = re.findall(pattern, path.read_text(), re.M)
        require(len(matches) == ({"package_smoke": 6, "release_contracts": 3, "ordinary_worker_native_smoke": 2}.get(name, 1)), f"Missing or ambiguous {name} result")
        results[name] = {"status": "passed", "log_sha256": sha(path)}
    member_log = build / MEMBER_SMOKE["member_work_native_smoke"][0]
    verify_member_smoke(member_log)
    results["member_work_native_smoke"] = {"status": "passed", "log_sha256": sha(member_log)}
    real = build / "real-accounts.json"
    results["real_accounts"] = (
        {"status": "passed", "receipt_sha256": sha(real)}
        if real.is_file() else {"status": "not_requested"}
    )
    revision = (build / "source-revision").read_text().strip()
    fingerprint = (build / "qualification-fingerprint").read_text().strip()
    require(COMMIT.fullmatch(revision), "Invalid source revision")
    require(HEX.fullmatch(fingerprint) and HEX.fullmatch(digest), "Invalid digest")
    data = {
        "schema_version": 6, "mode": "qualified", "source_revision": revision,
        "qualification_fingerprint": fingerprint, "package_sha256": digest,
        "profile_sha256": sha(build / "features.toml"),
        "build_inputs_sha256": sha(build / "build-inputs.txt"),
        "qualified_at": datetime.now(timezone.utc).isoformat(),
        "checks": results,
    }
    native_source = build / "native-build-source-revision"
    if native_source.is_file():
        original = native_source.read_text().strip()
        reused = (build / "reused-receipt-sha256").read_text().strip()
        retained = (build / "reused-package-sha256").read_text().strip()
        require(COMMIT.fullmatch(original) and HEX.fullmatch(reused) and retained == digest,
                "Invalid reused native package provenance")
        data.update(native_build_source_revision=original, reused_receipt_sha256=reused)
    (build / "qualification.json").write_text(json.dumps(data, indent=2) + "\n")

def verify(path, digest, profile):
    data = json.loads(path.read_text())
    require(data.get("schema_version") in (1, 2, 3, 4, 5, 6), "Unsupported receipt schema")
    require(data.get("package_sha256") == digest and HEX.fullmatch(digest), "Package receipt mismatch")
    require(data.get("profile_sha256") == sha(profile), "Feature profile receipt mismatch")
    mode = data.get("mode")
    require(mode in ("qualified", "operator_recovery"), "Unknown publication mode")
    if mode == "qualified":
        require(COMMIT.fullmatch(data.get("source_revision", "")), "Invalid source revision")
        require(HEX.fullmatch(data.get("qualification_fingerprint", "")), "Invalid qualification fingerprint")
        if "native_build_source_revision" in data or "reused_receipt_sha256" in data:
            require(COMMIT.fullmatch(data.get("native_build_source_revision", "")) and
                    HEX.fullmatch(data.get("reused_receipt_sha256", "")),
                    "Invalid reused native package provenance")
        required = CHECKS | GUARDIAN_CHECK if data["schema_version"] >= 2 else CHECKS
        if data["schema_version"] >= 3:
            required = required | WORKER_CHECK
        if data["schema_version"] >= 4:
            required = required | WORKER_SMOKE
        if data["schema_version"] >= 5:
            required = required | THREAD_USAGE_OWNER
        if data["schema_version"] >= 6:
            required = required | MEMBER_SMOKE
        for name in required:
            result = data.get("checks", {}).get(name, {})
            require(result.get("status") == "passed" and HEX.fullmatch(result.get("log_sha256", "")), f"Missing {name} evidence")
    return data

if __name__ == "__main__":
    mode, *args = sys.argv[1:]
    if mode == "member-smoke":
        verify_member_smoke(Path(args[0]))
    elif mode == "create":
        create(Path(args[0]), args[1])
    elif mode == "verify":
        print(verify(Path(args[0]), args[1], Path(args[2]))["mode"])
    elif mode == "recovery":
        digest, profile, destination = args
        require(HEX.fullmatch(digest), "Invalid digest")
        Path(destination).write_text(json.dumps({
            "schema_version": 1, "mode": "operator_recovery",
            "source_revision": None, "package_sha256": digest,
            "profile_sha256": sha(Path(profile)), "checks": {},
            "recorded_at": datetime.now(timezone.utc).isoformat(),
        }, indent=2) + "\n")
    else:
        raise SystemExit("Unknown receipt command")
