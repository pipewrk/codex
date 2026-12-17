import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "feature-policy.py"
spec = importlib.util.spec_from_file_location("feature_policy", SCRIPT)
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)

class FeaturePolicyTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.baseline = self.write("baseline.toml", "[features]\na = true\nb = false\n")
        self.profile = self.write("features.toml", "[features]\na = false\nb = false\n")

    def write(self, name, contents):
        p = self.root / name
        p.write_text(contents)
        return p

    def test_values_change_without_changing_managed_keys(self):
        policy.validate(self.baseline, self.profile)
        self.assertNotEqual(policy.sha(self.baseline), policy.sha(self.profile))

    def test_invalid_or_unreviewed_changes_rejected(self):
        for text in ("[features]\na = true\n", "[features]\na = true\nb = false\nc = true\n",
                     "[features]\na = 1\nb = false\n", "model = 'other'\n[features]\na = true\nb = false\n"):
            with self.subTest(text=text):
                with self.assertRaises(ValueError):
                    policy.validate(self.baseline, self.write("invalid.toml", text))

    def test_native_maintenance_settings(self):
        original=self.profile.read_text()
        for grace in (0, 60, 300):
            policy.validate(self.baseline, self.write("maintenance.toml", original + f"\n[maintenance]\nshutdown_grace_seconds = {grace}\n"))
        for invalid in ("301", "-1", "true", "2.5", "'300'"):
            with self.assertRaises(ValueError):
                policy.validate(self.baseline, self.write("maintenance.toml", original + f"\n[maintenance]\nshutdown_grace_seconds = {invalid}\n"))
        with self.assertRaises(ValueError):
            policy.validate(self.baseline, self.write("maintenance.toml", original + "\n[maintenance]\nauto_update = true\n"))

    def test_receipt_binds_policy_to_original_native_evidence(self):
        original = {"mode": "qualified", "package_sha256": "a"*64, "profile_sha256": policy.sha(self.baseline)}
        native = self.write("qualification.json", json.dumps(original))
        original_bytes = native.read_bytes()
        audit = self.write("audit.log", "Verified all applicable explicit overrides; review retired/new flags above.\n")
        result = self.root / "policy.json"
        subprocess.run([sys.executable, str(SCRIPT), "receipt", str(self.baseline), str(self.profile),
                        str(native), str(audit), str(result)], check=True)
        receipt = json.loads(result.read_text())
        self.assertEqual(receipt["runtime_package_sha256"], original["package_sha256"])
        self.assertEqual(receipt["native_receipt_sha256"], hashlib.sha256(original_bytes).hexdigest())
        self.assertEqual(receipt["policy_sha256"], policy.sha(self.profile))
        self.assertEqual(native.read_bytes(), original_bytes)
        for mutation in ({"mode": "operator_recovery"}, {"profile_sha256": "b"*64}):
            native.write_text(json.dumps(original | mutation))
            p = subprocess.run([sys.executable, str(SCRIPT), "receipt", str(self.baseline), str(self.profile),
                                str(native), str(audit), str(result)], capture_output=True)
            self.assertNotEqual(p.returncode, 0)

if __name__ == "__main__":
    unittest.main()
