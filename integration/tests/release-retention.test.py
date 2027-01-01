import fcntl
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch


INTEGRATION = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("retention", INTEGRATION / "release-retention.py")
retention = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(retention)


class RetentionTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.home = Path(directory.name)
        self.state = self.home / ".local/state/codex-release"
        self.packages = self.state / "packages"
        self.packages.mkdir(parents=True)
        self.install = self.home / "install"
        self.installed = self.install / "releases"
        self.installed.mkdir(parents=True)

    def package(self, digit):
        path = self.packages / (digit * 64)
        path.mkdir()
        (path / "codex-package.json").write_text("{}")
        return path

    def release(self, digit):
        path = self.installed / ("0.178.0-" + digit * 16 + "-" + "f" * 12)
        path.mkdir()
        return path

    def build(self, digit):
        path = self.state / ("builds-" + digit * 12 + ".abcdefgh")
        path.mkdir()
        (path / "qualification.json").write_text('{"evidence": "retained"}')
        (path / "package-smoke.log").write_text("PASS fixture\n")
        return path

    def activate(self, path):
        retention.activate(self.state, self.install, path, False)

    def prune(self, **kwargs):
        retention.prune(self.state, self.install, **{"live": set(), **kwargs})

    def test_actual_previous_survives_noop_failed_switch_and_interrupted_commit(self):
        a, b, c = map(self.release, "abc")
        self.activate(a)
        self.activate(b)
        self.activate(b)
        self.assertEqual(retention.selection_record(self.state, self.install)["previous"], a.name)
        original = subprocess.run

        def fail_switch(args, **opts):
            if args[0] == "mv":
                raise subprocess.CalledProcessError(1, args)
            return original(args, **opts)

        with patch.object(subprocess, "run", side_effect=fail_switch):
            with self.assertRaises(subprocess.CalledProcessError):
                self.activate(c)
        self.assertEqual(retention.selection_record(self.state, self.install)["previous"], a.name)
        self.prune()
        self.assertEqual(set(self.installed.iterdir()), {a, b, c})

        # Power loss after pointer move, before completion of the journal.
        link = self.install / "current"
        os.replace(self.install / "current.new", link)
        self.prune()
        self.assertEqual(set(self.installed.iterdir()), {b, c})
        self.assertEqual(retention.selection_record(self.state, self.install)["previous"], b.name)

    def test_cleanup_preserves_actual_process_pending_and_historical_evidence(self):
        a, b, c, d, e = map(self.release, "abcde")
        pa, pb, pc, pd, pe = map(self.package, "abcde")
        self.activate(a)
        self.activate(b)
        (self.state / "desired-package").write_text(str(pb) + "\n")
        (self.state / "fedora.pending").write_text(f"{d.name}\n{pd}\n")
        done = self.build("b")
        # A publication before this controller recorded the digest only in
        # its qualification receipt. Preserve the canonical package path too.
        (done / "qualification.json").write_text(
            json.dumps({"package_sha256": pb.name, "evidence": "retained"})
        )
        (done / "package").mkdir()
        failed = self.build("a")
        (failed / "package").mkdir()
        active = self.build("c")
        (active / "package").mkdir()
        alias = self.build("e")
        (alias / "package").symlink_to(pe)
        (alias / "bwrap").write_text("scratch")
        orphan = self.packages / ".publish.12345678"
        orphan.mkdir()
        staged = self.installed / ".staging.12345678"
        staged.mkdir()
        staged_live = self.installed / ".staging.87654321"
        staged_live.mkdir()
        unknown = self.installed / "not-a-managed-release"
        unknown.mkdir()
        self.prune(live={c / "bin/codex", staged_live / "bin/codex",
                         active / "package/bin/codex"})
        self.assertEqual(set(self.packages.iterdir()), {pa, pb, pc, pd})
        self.assertEqual(set(self.installed.iterdir()), {a, b, c, staged_live, unknown})
        self.assertEqual((done / "package").resolve(), pb)
        self.assertEqual((done / "package-sha256").read_text().strip(), pb.name)
        self.assertFalse((failed / "package").exists())
        self.assertTrue((active / "package").exists())
        self.assertFalse((alias / "package").is_symlink())
        self.assertFalse((alias / "bwrap").exists())
        for build in (done, failed, active, alias):
            self.assertIn("retained", (build / "qualification.json").read_text())
            self.assertIn("PASS", (build / "package-smoke.log").read_text())
        self.prune()
        self.assertFalse((active / "package").exists())
        self.assertEqual(set(self.packages.iterdir()), {pa, pb, pd})
        self.assertEqual(set(self.installed.iterdir()), {a, b, unknown})

    def test_legacy_selection_is_not_a_guessed_rollback_and_daily_is_idempotent(self):
        a, b, c = map(self.release, "abc")
        self.package("a")
        self.package("b")
        (self.install / "current").symlink_to(b)
        self.prune(daily=True)
        self.assertEqual(set(self.installed.iterdir()), {a, b, c})
        self.activate(c)
        self.prune(daily=True)
        self.assertEqual(set(self.installed.iterdir()), {b, c})
        self.assertEqual(len(list(self.packages.iterdir())), 1)
        self.prune(daily=True)
        self.assertEqual(set(self.installed.iterdir()), {b, c})

    def test_publisher_failure_keeps_selection_success_moves_build_and_reuse_preserves_it(self):
        scripts = self.home / "scripts"
        scripts.mkdir()
        for name in ("publish-native-package.sh", "release-retention.py",
                     "package-manifest.sh", "qualification-receipt.py", "features.toml"):
            shutil.copy2(INTEGRATION / name, scripts)
        (scripts / "audit-features.py").write_text(
            "import os,sys\nsys.exit(9 if os.environ.get('FAIL_FIXTURE') else 0)\n"
        )
        (scripts / "systemctl").write_text("#!/bin/sh\nexit 0\n")
        (scripts / "systemctl").chmod(0o700)
        old = self.package("f")
        desired = self.state / "desired-package"
        desired.write_text(f"{old}\n")
        build = self.build("a")
        source = build / "package"
        (source / "bin").mkdir(parents=True)
        for name in ("codex", "codex-code-mode-host", "codex-exec-server"):
            (source / "bin" / name).write_text("fixture")
        (source / "codex-package.json").write_text("{}")
        inode = source.stat().st_ino
        env = dict(os.environ, HOME=str(self.home), PATH=f"{scripts}:{os.environ['PATH']}")
        command = [str(scripts / "publish-native-package.sh"), str(source), "--operator-recovery"]
        # Keep the synthetic cycle busy so no invocation accesses /opt/codex.
        with (self.state / "cycle.lock").open("w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            failed = subprocess.run(command, env=dict(env, FAIL_FIXTURE="1"), capture_output=True)
            self.assertEqual(failed.returncode, 9, failed.stderr)
            self.assertEqual(desired.read_text(), f"{old}\n")
            self.assertFalse(source.is_symlink())
            run = subprocess.run(command, env=env, capture_output=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            retained = Path(desired.read_text().splitlines()[0])
            self.assertEqual(retained.stat().st_ino, inode)
            self.assertTrue(source.is_symlink())
            self.assertEqual(source.resolve(), retained)
            self.assertEqual((build / "package-sha256").read_text().strip(), retained.name)
            self.assertTrue((build / "package-smoke.log").exists())
            second = subprocess.run(command, env=env, capture_output=True)
            self.assertEqual(second.returncode, 0, second.stderr)
            self.assertEqual(source.resolve(), retained)


if __name__ == "__main__":
    unittest.main()
