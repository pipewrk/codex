#!/usr/bin/env python3
"""Reuse the exact qualified native package on integration-only changes.

No inference, worker interruption, package mutation, or authority change.
Fail closed to the normal build path if source/recipe/evidence is uncertain.
"""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

NATIVE_LOGS = {
    "plugin_home": "plugin-home-test.log",
    "core_lifecycle": "core-test.log",
    "guardian_account": "guardian-account-test.log",
    "ordinary_worker_rpc": "ordinary-worker-rpc-test.log",
    "thread_usage_owner": "thread-usage-owner-test.log",
}
SHA = re.compile(r"[0-9a-f]{64}")
REV = re.compile(r"[0-9a-f]{40}")


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def native_recipe(text):
    # Compare actual native build commands and environment, not the
    # adapter qualification/control flow. Support the existing v6 recipe
    # with its metadata initialisation in the native build block.
    pre = text.split('export RUSTUP_HOME=', 1)[1].split(
        '# Fingerprint actual source', 1)[0]
    block = text.split('# Use the same fast native development profile', 1)[1]
    block = block.split('--strip-tool /usr/bin/strip', 1)[0]
    metadata = ('build=$(mktemp -d ', "printf '%s\\n' \"$revision\" > ",
                "printf '%s\\n' \"$fingerprint\" > ",
                "printf '%s\\n' \"$build_fingerprint\" > ",
                'cp "$here/features.toml" "$build/features.toml"')
    return pre, '\n'.join(line for line in block.splitlines()
                          if not line.startswith(metadata))


def select(repo, revision, state, build):
    pointer = (state / 'desired-package').read_text().splitlines()
    require(len(pointer) == 2, 'no structured retained publication')
    package, publication = map(Path, pointer)
    receipt_path = publication / 'qualification.json'
    receipt = json.loads(receipt_path.read_text())
    digest = receipt.get('package_sha256', '')
    require(SHA.fullmatch(digest), 'invalid package digest')
    require(package == state / 'packages' / digest and package.is_dir() and not package.is_symlink(),
            'unexpected retained package path')
    require(publication == state / 'publications' / (digest + '-' + sha(receipt_path)),
            'unexpected publication path')
    require(receipt.get('mode') == 'qualified', 'native package not qualified')
    require(receipt.get('build_inputs_sha256') == sha(build / 'build-inputs.txt'),
            'native build inputs changed')
    # Validate the original native build revision and all intervening
    # source paths. Unknown root-level/native changes require rebuilding.
    previous = receipt.get('native_build_source_revision', receipt.get('source_revision', ''))
    require(REV.fullmatch(previous), 'invalid native source revision')
    git = lambda *args: subprocess.check_output(['git', '-C', str(repo), *args], text=True)
    require(subprocess.run(['git', '-C', str(repo), 'merge-base', '--is-ancestor', previous, revision],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0,
            'native source revision not an ancestor')
    changes = git('diff', '--name-only', previous, revision).splitlines()
    require(all(path.startswith(('integration/', 'docs/', '.taskgraph/')) or
                path in ('AGENTS.md', 'README.md') for path in changes),
            'changes outside integration/documentation')
    old = git('show', previous + ':integration/qualify-native-revision.sh')
    new = git('show', revision + ':integration/qualify-native-revision.sh')
    require(native_recipe(old) == native_recipe(new), 'native build recipe changed')
    # The publisher verifies schema, profile, and all required receipt
    # checks; also verify each reused native test log against its digest.
    subprocess.run([sys.executable, str(repo / 'integration/qualification-receipt.py'),
                    'verify', str(receipt_path), digest, str(publication / 'features.toml')],
                   check=True, stdout=subprocess.DEVNULL)
    retained = next((f.parent for f in state.glob('builds-*/qualification.json')
                     if f.read_bytes() == receipt_path.read_bytes()), None)
    require(retained is not None, 'original native test evidence missing')
    logs = {}
    for check, name in NATIVE_LOGS.items():
        path = retained / name
        require(sha(path) == receipt['checks'][check]['log_sha256'],
                'native test log digest mismatch: ' + name)
        logs[name] = path.read_bytes()
    registry = retained / 'native-account-registry-test.log'
    require(re.search(rb'test result: ok\. 1 passed; 0 failed;', registry.read_bytes()),
            'native registry evidence missing')
    logs[registry.name] = registry.read_bytes()
    # Only write after all checks pass. The immutable retained package
    # stays in place; shell caller independently hashes its full payload.
    for name, data in logs.items():
        (build / name).write_bytes(data)
    (build / 'native-build-source-revision').write_text(previous + '\n')
    (build / 'reused-package-sha256').write_text(digest + '\n')
    (build / 'reused-receipt-sha256').write_text(sha(receipt_path) + '\n')
    (build / 'package').symlink_to(package, target_is_directory=True)


if __name__ == '__main__':
    try:
        repo, revision, state, build = sys.argv[1:]
        select(Path(repo), revision, Path(state), Path(build))
    except (ValueError, OSError, KeyError, IndexError, TypeError, subprocess.CalledProcessError) as exc:
        print('Native package reuse unavailable:', exc, file=sys.stderr)
        sys.exit(1)
