"""Disposable native-package reuse cases. No provider or live daemon calls."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('reuse', HERE / 'native-package-reuse.py')
reuse = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reuse)
spec = importlib.util.spec_from_file_location('receipt', HERE / 'qualification-receipt.py')
receipt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receipt)


class PackageReuse(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        self.git('init', '-q')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('config', 'user.name', 'fixture')
        integration = self.repo / 'integration'
        integration.mkdir()
        (integration / 'qualify-native-revision.sh').write_bytes(
            (HERE / 'qualify-native-revision.sh').read_bytes())
        (integration / 'qualification-receipt.py').write_bytes(
            (HERE / 'qualification-receipt.py').read_bytes())
        (self.repo / 'native.txt').write_text('native bytes\n')
        self.old = self.commit('native build')
        (integration / 'adapter.mjs').write_text('// adapter change\n')
        self.new = self.commit('adapter update')
        self.state = self.root / 'state'
        self.digest = 'a' * 64
        package = self.state / 'packages' / self.digest
        package.mkdir(parents=True)
        self.package = package
        self.prior = self.state / 'builds-original'
        self.prior.mkdir()
        self.build = self.state / 'next'
        self.build.mkdir()
        for path in (self.prior, self.build):
            (path / 'build-inputs.txt').write_text('native inputs\n')
            (path / 'features.toml').write_text('profile\n')
        (self.prior / 'source-revision').write_text(self.old)
        (self.prior / 'qualification-fingerprint').write_text('b' * 64)
        for name in reuse.NATIVE_LOGS.values():
            (self.prior / name).write_text('test result: ok. 1 passed; 0 failed;\n')
        (self.prior / 'native-account-registry-test.log').write_text(
            'native_account_registry_preserves_explicit_ownership ... ok\n'
            'test result: ok. 1 passed; 0 failed;\n')
        (self.prior / 'package-smoke.log').write_text('PASS fixture\n' * 6)
        (self.prior / 'ordinary-worker-native-smoke.log').write_text('PASS fixture\n' * 2)
        (self.prior / 'member-work-native-smoke.log').write_text(
            '\n'.join(receipt.MEMBER_SMOKE_PREFIXES) + '\n')
        (self.prior / 'worker-drain-test.log').write_text('# fail 0\n')
        (self.prior / 'release-contracts-test.log').write_text('PASS fixture\n' * 3)
        (self.prior / 'contracts-test.log').write_text('PASS fixture\n')
        (self.prior / 'features-test.log').write_text(
            'Verified all applicable explicit overrides\n')
        receipt.create(self.prior, self.digest)
        self.original_receipt = self.prior / 'qualification.json'
        published = self.state / 'publications' / (
            self.digest + '-' + reuse.sha(self.original_receipt))
        published.mkdir(parents=True)
        (published / 'qualification.json').write_bytes(self.original_receipt.read_bytes())
        (published / 'features.toml').write_bytes((self.prior / 'features.toml').read_bytes())
        (self.state / 'desired-package').write_text(f'{package}\n{published}\n')

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], text=True).strip()

    def commit(self, message):
        self.git('add', '.')
        self.git('commit', '-qm', message)
        return self.git('rev-parse', 'HEAD')

    def test_same_native_inputs_reuse_original_package_and_logs(self):
        reuse.select(self.repo, self.new, self.state, self.build)
        self.assertTrue((self.build / 'package').is_symlink())
        self.assertEqual((self.build / 'package').resolve(), self.package)
        self.assertEqual((self.build / 'native-build-source-revision').read_text().strip(), self.old)
        for name in reuse.NATIVE_LOGS.values():
            self.assertEqual((self.build / name).read_bytes(), (self.prior / name).read_bytes())

    def test_changed_native_inputs_require_build(self):
        (self.build / 'build-inputs.txt').write_text('different')
        with self.assertRaisesRegex(ValueError, 'native build inputs changed'):
            reuse.select(self.repo, self.new, self.state, self.build)
        self.assertFalse((self.build / 'package').exists())

    def test_changed_native_source_requires_build(self):
        (self.repo / 'native.txt').write_text('different')
        new = self.commit('native change')
        with self.assertRaisesRegex(ValueError, 'outside integration'):
            reuse.select(self.repo, new, self.state, self.build)

    def test_changed_native_build_recipe_requires_build(self):
        p = self.repo / 'integration/qualify-native-revision.sh'
        p.write_text(p.read_text().replace('--bin bwrap', '--bin another', 1))
        new = self.commit('recipe change')
        with self.assertRaisesRegex(ValueError, 'native build recipe changed'):
            reuse.select(self.repo, new, self.state, self.build)

    def test_changed_evidence_requires_build(self):
        (self.prior / 'core-test.log').write_text('altered')
        with self.assertRaisesRegex(ValueError, 'native test log digest mismatch'):
            reuse.select(self.repo, self.new, self.state, self.build)
        self.assertFalse((self.build / 'package').exists())

    def test_missing_native_evidence_requires_build(self):
        self.original_receipt.unlink()
        with self.assertRaisesRegex(ValueError, 'original native test evidence missing'):
            reuse.select(self.repo, self.new, self.state, self.build)


if __name__ == '__main__':
    unittest.main()
