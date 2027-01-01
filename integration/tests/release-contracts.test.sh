#!/usr/bin/env bash
# Disposable tests: no live publication, credentials, daemons or account calls.
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source "$here/package-manifest.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

mkdir -m700 -p "$tmp/package/bin"
printf 'entrypoint\n' > "$tmp/package/bin/codex"
printf 'companion\n' > "$tmp/package/bin/codex-exec-server"
chmod 700 "$tmp/package/bin/"*
digest=$(package_sha256 "$tmp/package")
cp -a "$tmp/package" "$tmp/installed"
ln -s bin/codex "$tmp/installed/codex"
[[ $(package_payload_sha256 "$tmp/installed") == "$digest" ]]
[[ $(package_sha256 "$tmp/installed") != "$digest" ]]
chmod -R a+rX "$tmp/installed"
[[ $(package_content_sha256 "$tmp/installed") == $(package_content_sha256 "$tmp/package") ]]
printf 'different\n' >> "$tmp/installed/bin/codex-exec-server"
[[ $(package_payload_sha256 "$tmp/installed") != "$digest" ]]
ln -sfn bin/codex-exec-server "$tmp/installed/codex"
if package_payload_sha256 "$tmp/installed" >/dev/null 2>&1; then
    echo 'unexpected compatibility alias accepted' >&2; exit 1
fi
if package_content_sha256 "$tmp/installed" >/dev/null 2>&1; then
    echo 'unexpected shared distribution alias accepted' >&2; exit 1
fi
echo 'PASS complete payload, native alias and companion integrity'

mkdir "$tmp/build"
cd "$tmp/build"
printf '%040d\n' 1 > source-revision
printf '%064d\n' 2 > qualification-fingerprint
printf 'fixture inputs\n' > build-inputs.txt
cp "$here/features.toml" features.toml
for test in plugin-home core guardian-account ordinary-worker-rpc thread-usage-owner; do
    printf 'test result: ok. 1 passed; 0 failed;\n' > "$test-test.log"
done
for n in {1..6}; do printf 'PASS fixture %s\n' "$n"; done > package-smoke.log
printf 'PASS eligible fixture\nPASS exhausted fixture\n' > ordinary-worker-native-smoke.log
cat > member-work-native-smoke.log <<'EOF'
PASS owner broker automatically verifies native terminal receipt
PASS actual trusted native Stop hook
PASS canonical project resolution
PASS same native thread continuation
PASS native direct and bound commission
PASS native recipient session activity
PASS actual native hook and verified TaskGraph binding
PASS native execution completes when the capture sink is unavailable
PASS native goal without a budget
PASS managed continuation of wrapped Goal completion reuses the original owner, project and thread
EOF
python3 "$here/qualification-receipt.py" member-smoke member-work-native-smoke.log
cp member-work-native-smoke.log member-work-native-smoke.valid
sed -i '$d' member-work-native-smoke.log
if python3 "$here/qualification-receipt.py" member-smoke member-work-native-smoke.log >/dev/null 2>&1; then
    echo 'missing managed continuation accepted' >&2; exit 1
fi
sed '/^PASS native goal without a budget/d' member-work-native-smoke.valid > member-work-native-smoke.log
tail -n1 member-work-native-smoke.valid >> member-work-native-smoke.log
if python3 "$here/qualification-receipt.py" member-smoke member-work-native-smoke.log >/dev/null 2>&1; then
    echo 'duplicate smoke result accepted in place of missing goal result' >&2; exit 1
fi
mv member-work-native-smoke.valid member-work-native-smoke.log
printf '# fail 0\n' > worker-drain-test.log
for n in {1..3}; do printf 'PASS fixture %s\n' "$n"; done > release-contracts-test.log
printf 'PASS fixture\n' > contracts-test.log
printf 'Verified all applicable explicit overrides\n' > features-test.log
python3 "$here/qualification-receipt.py" create "$PWD" "$digest"
[[ $(python3 "$here/qualification-receipt.py" verify qualification.json "$digest" features.toml) == qualified ]]
python3 - <<'PYFIXTURE'
import json
from pathlib import Path
p = Path("qualification.json")
r = json.loads(p.read_text())
assert r["schema_version"] == 6
assert r["checks"]["member_work_native_smoke"]["status"] == "passed"
del r["checks"]["member_work_native_smoke"]
Path("missing-member-smoke.json").write_text(json.dumps(r))
PYFIXTURE
if python3 "$here/qualification-receipt.py" verify missing-member-smoke.json "$digest" features.toml >/dev/null 2>&1; then
    echo 'receipt without required member smoke accepted' >&2; exit 1
fi

if python3 "$here/qualification-receipt.py" verify qualification.json "$(printf '%064d' 3)" features.toml >/dev/null 2>&1; then
    echo 'wrong package accepted' >&2; exit 1
fi
printf '\n# changed profile\n' >> features.toml
if python3 "$here/qualification-receipt.py" verify qualification.json "$digest" features.toml >/dev/null 2>&1; then
    echo 'wrong profile accepted' >&2; exit 1
fi
cp "$here/features.toml" features.toml
sed -i '$d' package-smoke.log
if python3 "$here/qualification-receipt.py" create "$PWD" "$digest" >/dev/null 2>&1; then
    echo 'incomplete test evidence accepted' >&2; exit 1
fi
python3 "$here/qualification-receipt.py" recovery "$digest" features.toml recovery.json
[[ $(python3 "$here/qualification-receipt.py" verify recovery.json "$digest" features.toml) == operator_recovery ]]
echo 'PASS qualification receipts, rejected mismatches and explicit recovery'

# Execute the actual wrapper against a disposable repository and HOME. The
# committed implementation must be used even when the working copy differs.
mkdir -p "$tmp/repo/integration" "$tmp/home"
cp "$here/release-cycle.sh" "$tmp/repo/integration/"
printf '#!/usr/bin/env bash\nprintf "PINNED %%s\\n" "$*"\n' > "$tmp/repo/integration/release-cycle-impl.sh"
git -C "$tmp/repo" init -q -b federated-workers
git -C "$tmp/repo" add integration
git -C "$tmp/repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm fixture
printf 'exit 99\n' > "$tmp/repo/integration/release-cycle-impl.sh"
result=$(HOME="$tmp/home" "$tmp/repo/integration/release-cycle.sh" automatic)
grep -q '^PINNED automatic$' <<< "$result"
test -z "$(find "$tmp/home/.local/state/codex-release" -maxdepth 1 -name '.cycle.*' -print -quit)"
# No implicit network discovery or stock promotion in the estate cycle.
mkdir "$tmp/no-selection"
if HOME="$tmp/no-selection" bash "$here/release-cycle-impl.sh" automatic >"$tmp/no-selection.log" 2>&1; then
    echo 'missing estate selection accepted' >&2; exit 1
fi
grep -q 'refusing implicit upstream fallback' "$tmp/no-selection.log"
bash "$here/tests/member-promotion-lock.test.sh" >&2
PYTHONDONTWRITEBYTECODE=1 python3 "$here/tests/feature-policy.test.py" >&2
PYTHONDONTWRITEBYTECODE=1 python3 "$here/tests/native-package-reuse.test.py" >&2
PYTHONDONTWRITEBYTECODE=1 python3 "$here/tests/release-retention.test.py" >&2
echo 'PASS immutable controller snapshot, no implicit upstream fallback, promotion lock and cleanup'

bash "$here/tests/qualification-source.test.sh" >&2
