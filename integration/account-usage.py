#!/usr/bin/env python3
"""Operator-only, read-only native account observations.

The existing daemon is queried through its native Unix WebSocket. An explicitly named
independent home is queried through a short-lived stdio App Server. No thread,
turn, login, logout, account switch, credit purchase or reset is requested.
This is a reporting tool, not a scheduler or entitlement override.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import selectors
import subprocess
import time

def observation(label, result):
    rate = result.get("rateLimits") or {}
    allowed = result.get("ordinaryUsageAllowed")
    account_id = result.get("accountId")
    verified = isinstance(account_id, str) and bool(account_id) and type(allowed) is bool
    ordinary = allowed if verified else None
    credits = rate.get("credits") or {}
    def window(key):
        w = rate.get(key)
        if not isinstance(w, dict):
            return None
        return {k: w.get(k) for k in ("usedPercent", "windowDurationMins", "resetsAt")}
    return {
        "label": label,
        "observedAt": datetime.now(timezone.utc).isoformat(),
        "accountFingerprint": hashlib.sha256(account_id.encode()).hexdigest()[:16] if isinstance(account_id, str) and account_id else None,
        "identityVerified": verified,
        "ordinaryUsageAllowed": ordinary,
        "status": "ordinary_allowed" if ordinary is True else "ordinary_blocked" if ordinary is False else "unknown",
        "primary": window("primary"), "secondary": window("secondary"),
        "creditBalance": credits.get("balance"),
        "hasCredits": credits.get("hasCredits"),
        "spendControlReached": rate.get("spendControlReached"),
        "rateLimitReachedType": rate.get("rateLimitReachedType"),
        "planType": rate.get("planType"),
    }

def query(command, env, timeout=40):
    # Fixed native read-only request sequence. Never answer server-initiated
    # approval requests or expose raw auth/config/log payloads.
    with subprocess.Popen(command, env=env, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          start_new_session=True) as process:
        selector = selectors.DefaultSelector()
        selector.register(process.stdout, selectors.EVENT_READ)
        deadline = time.monotonic() + timeout
        buffer = b""
        def send(msg):
            process.stdin.write((json.dumps({"jsonrpc": "2.0", **msg}) + "\n").encode())
            process.stdin.flush()
        def receive(wanted):
            nonlocal buffer
            while True:
                if b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    try:
                        obj = json.loads(line)
                    except (ValueError, UnicodeError):
                        continue
                    if obj.get("id") == wanted and "method" not in obj:
                        if "error" in obj:
                            raise RuntimeError("native read rejected")
                        return obj["result"]
                    if "method" in obj and "id" in obj:
                        raise RuntimeError("unexpected native interaction; no approval granted")
                    continue
                remaining = deadline - time.monotonic()
                if remaining <= 0 or not selector.select(remaining):
                    raise TimeoutError("native usage read timed out")
                chunk = os.read(process.stdout.fileno(), 65536)
                if not chunk:
                    raise RuntimeError("native usage transport closed")
                buffer += chunk
                if len(buffer) > 8 * 1024 * 1024:
                    raise RuntimeError("native response exceeded observation limit")
        try:
            send({"id": 1, "method": "initialize", "params": {
                "clientInfo": {"name": "atlas-account-usage", "version": "1.0.0"},
                "capabilities": {"experimentalApi": True}}})
            receive(1)
            send({"method": "initialized"})
            send({"id": 2, "method": "account/rateLimits/read", "params": {
                "excludeResetCreditDetails": True}})
            return receive(2)
        finally:
            selector.close()
            process.stdin.close()
            try:
                process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                process.terminate()
                try:
                    process.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--binary", type=Path, required=True)
    p.add_argument("--socket", type=Path, required=True)
    p.add_argument("--independent-home", action="append", type=Path, default=[])
    args = p.parse_args()
    binary = str(args.binary.resolve(strict=True))
    primary_home = args.socket.parent.parent.resolve()
    homes = [h.resolve(strict=True) for h in args.independent_home]
    if len(set(homes)) != len(homes) or primary_home in homes:
        p.error("duplicate account home")
    jobs = [("primary", ["node", str(Path(__file__).resolve().with_name("account-usage-socket.mjs")), str(args.socket)],
             dict(os.environ, CODEX_HOME=str(primary_home)))]
    for index, home in enumerate(homes, 1):
        if not home.is_dir() or not (home / "config.toml").is_file():
            p.error("independent home must already be configured")
        jobs.append((f"independent-{index}", [binary, "app-server", "--listen", "stdio://"],
                     dict(os.environ, CODEX_HOME=str(home))))
    rows = []
    for label, command, env in jobs:
        try:
            rows.append(observation(label, query(command, env)))
        except (OSError, RuntimeError, TimeoutError, KeyError, TypeError, ValueError) as error:
            rows.append({"label": label, "observedAt": datetime.now(timezone.utc).isoformat(),
                         "ordinaryUsageAllowed": None, "status": "unknown",
                         "error": str(error) if isinstance(error, (RuntimeError, TimeoutError)) else "native observation unavailable"})
    print(json.dumps({"accounts": rows}, indent=2))
    return 0 if all(row.get("identityVerified") for row in rows) else 1

if __name__ == "__main__":
    raise SystemExit(main())
