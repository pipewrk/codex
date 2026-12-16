#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import sys
import unittest

spec = importlib.util.spec_from_file_location("account_usage", Path(__file__).resolve().parents[1] / "account-usage.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class AccountUsageTests(unittest.TestCase):
    def test_authoritative_block_not_overridden_by_credits(self):
        row = module.observation("primary", {"accountId": "a", "ordinaryUsageAllowed": False,
            "rateLimits": {"primary": {"usedPercent": 0}, "secondary": {"usedPercent": 100},
                           "credits": {"hasCredits": True, "balance": "142.75"}}})
        self.assertEqual(row["status"], "ordinary_blocked")
        self.assertFalse(row["ordinaryUsageAllowed"])
        self.assertEqual(row["creditBalance"], "142.75")
    def test_missing_identity_or_permission_unknown(self):
        for response in [{"ordinaryUsageAllowed": True}, {"accountId": "a", "rateLimits": {"primary": {"usedPercent": 0}}}]:
            self.assertEqual(module.observation("a", response)["status"], "unknown")
    def test_distinct_identity_and_no_raw_identifier(self):
        a = module.observation("a", {"accountId": "account-a", "ordinaryUsageAllowed": True})
        b = module.observation("b", {"accountId": "account-b", "ordinaryUsageAllowed": False})
        self.assertNotEqual(a["accountFingerprint"], b["accountFingerprint"])
        self.assertNotIn("accountId", a)
        self.assertEqual(a["status"], "ordinary_allowed")
    def test_transport_only_uses_native_read(self):
        fixture = """import sys,json
for line in sys.stdin:
 m=json.loads(line)
 if m['method']=='initialize': print(json.dumps({'id':m['id'],'result':{}}),flush=True)
 elif m['method']=='initialized': pass
 elif m['method']=='account/rateLimits/read':
  print(json.dumps({'id':m['id'],'result':{'accountId':'fixture','ordinaryUsageAllowed':False}}),flush=True)
 else: raise AssertionError(m['method'])
"""
        import os
        result = module.query([sys.executable, "-c", fixture], os.environ.copy(), timeout=5)
        self.assertFalse(result["ordinaryUsageAllowed"])

if __name__ == "__main__":
    unittest.main()
