#!/usr/bin/env bash
# Executed from the detached source checkout under the qualification lock.
set -euo pipefail
umask 077
revision=$1 root=$2 state=$3
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
work=$(cd "$here/.." && pwd)
[[ $(git -C "$work" rev-parse HEAD) == "$revision" ]]
test -z "$(git -C "$work" status --porcelain --untracked-files=no)"
export RUSTUP_HOME="$root/rustup" CARGO_HOME="$root/cargo" PATH="$root/cargo/bin:$PATH"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}" CARGO_PROFILE_DEV_DEBUG=0 CARGO_PROFILE_TEST_DEBUG=0 CARGO_INCREMENTAL=0
export CARGO_NET_RETRY=2 CARGO_HTTP_TIMEOUT=60 RUST_MIN_STACK=33554432
export CODEX_HOME="$root/qualification-home"
mkdir -m700 -p "$CODEX_HOME"
unset OPENAI_API_KEY CODEX_API_KEY OPENAI_ACCESS_TOKEN
export RUSTY_V8_ARCHIVE="$root/v8/librusty_v8_ptrcomp_sandbox_release_x86_64-unknown-linux-gnu.a.gz"
export RUSTY_V8_SRC_BINDING_PATH="$root/v8/src_binding_ptrcomp_sandbox_release_x86_64-unknown-linux-gnu.rs"
export RUSTY_V8_ARCHIVE_SHA256="$(sha256sum "$RUSTY_V8_ARCHIVE" | cut -d' ' -f1)"
export STABLE_GIT_COMMIT="$revision"
cd "$work/codex-rs"
cargo() { command cargo +1.99.1 --config "$root/v8-source.toml" "$@"; }
# Fingerprint actual source, controller/test inputs, native profile and the
# selected toolchain/V8 inputs. Documentation-only changes do not invalidate it.
build_fingerprint=$(
    git -C "$work" rev-parse "$revision:codex-rs" "$revision:scripts"
    rustc +1.99.1 -Vv
    cargo -V
    sha256sum "$root/v8-source.toml" "$RUSTY_V8_ARCHIVE" "$RUSTY_V8_SRC_BINDING_PATH"
    printf '%s\n' "target=x86_64-unknown-linux-gnu" "profile=dev" "debug=0" "incremental=0"
)
fingerprint=$(
    printf '%s\n' "$build_fingerprint"
    git -C "$work" ls-tree -r "$revision" integration | grep -vE '\.(md|txt)$'
    node --version
    python3 --version
)
fingerprint=$(printf '%s\n' "$fingerprint" | sha256sum | cut -d' ' -f1)
if [[ $(cat "$state/last-qualified-source" 2>/dev/null || :) == "$fingerprint" && ! -f "$state/real-account-qualification.request" ]]; then
    echo "Native source and qualification inputs already qualified: $revision"
    exit 0
fi
printf 'Qualifying merged revision %s\n' "$revision"
build=$(mktemp -d "$state/builds-${revision:0:12}.XXXXXXXX")
printf '%s\n' "$revision" > "$build/source-revision"
printf '%s\n' "$fingerprint" > "$build/qualification-fingerprint"
printf '%s\n' "$build_fingerprint" > "$build/build-inputs.txt"
cp "$here/features.toml" "$build/features.toml"
source "$here/package-manifest.sh"
# Adapter/test changes must not manufacture a new native package or force
# workers to checkpoint. Reuse only the exact retained, receipt-verified
# package and native test evidence when native build inputs are unchanged.
# Current adapter/transport tests and executable smokes still run below.
if [[ ! -f "$state/real-account-qualification.request" ]] &&
   python3 "$here/native-package-reuse.py" "$work" "$revision" "$state" "$build"; then
    retained=$(realpath "$build/package")
    expected=$(cat "$build/reused-package-sha256")
    [[ $(package_sha256 "$retained") == "$expected" ]] || {
        echo 'Retained native payload digest mismatch; refusing qualification' >&2; exit 1;
    }
    echo "Requalifying unchanged native package $expected"
else
# Use the same fast native development profile and cache for tests and the
# candidate. Embed the final stripped bwrap digest as upstream release CI does.
cargo build --locked --profile dev --bin bwrap
out="$work/codex-rs/target/debug"
cp "$out/bwrap" "$build/bwrap"
strip --strip-debug --strip-unneeded "$build/bwrap"
export CODEX_BWRAP_SHA256="$(sha256sum "$build/bwrap" | cut -d' ' -f1)"
# Real-account acceptance is explicitly requested by the operator, once per
# request. Native credentials remain in their original homes.
request="$state/real-account-qualification.request"
if [[ -f "$request" ]]; then
    (
        # shellcheck disable=SC1090
        source "$request"
        export CODEX_QUALIFY_PRIMARY_HOME CODEX_QUALIFY_SECONDARY_HOME CODEX_QUALIFY_PROJECT CODEX_QUALIFY_BINARY
        export CODEX_QUALIFY_RECEIPT="$build/real-accounts.json"
        # Build first; if compilation fails, the unconsumed request remains.
        cargo test --locked -p codex-app-server --lib --no-run --message-format=json > "$build/app-server-test-artifacts.jsonl"
        test_binary=$(python3 - "$build/app-server-test-artifacts.jsonl" <<'PYARTIFACT'
import json, sys
with open(sys.argv[1]) as f:
    matches = {a["executable"] for line in f if (a := json.loads(line)).get("reason") == "compiler-artifact"
               and a.get("executable") and a.get("target", {}).get("name") == "codex_app_server"
               and a.get("profile", {}).get("test")}
assert len(matches) == 1, "expected exactly one native App Server test executable"
print(matches.pop())
PYARTIFACT
        )
        test -x "$test_binary"
        mv "$request" "$build/real-account-qualification.consumed"
        (cd "$work/codex-rs/app-server"; "$test_binary" real_account_qualification::two_real_accounts_one_native_runtime --ignored --exact --nocapture) | tee "$build/real-account-test.log"
        test -s "$CODEX_QUALIFY_RECEIPT"
        cat "$CODEX_QUALIFY_RECEIPT"
    )
fi
cargo test --locked -p codex-core-plugins --lib explicit_account_home_selects_its_own_plugin_installations -- --nocapture | tee "$build/plugin-home-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/plugin-home-test.log"
cargo test --locked -p codex-core --lib guardian_publication_is_account_bound -- --nocapture | tee "$build/guardian-account-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/guardian-account-test.log"
cargo test --locked -p codex-core --test all suite::runtime_auth::explicitly_authenticated_roots_keep_their_own_credentials -- --exact --nocapture | tee "$build/core-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/core-test.log"
cargo build --locked --profile dev --bin codex --bin codex-exec-server --bin codex-code-mode-host
cargo test --locked -p codex-app-server --lib native_account_registry_preserves_explicit_ownership -- --nocapture | tee "$build/native-account-registry-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/native-account-registry-test.log"
cargo test --locked -p codex-app-server --lib thread_usage_cannot_borrow_default_account -- --nocapture | tee "$build/thread-usage-owner-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/thread-usage-owner-test.log"
cargo test --locked -p codex-app-server --test all suite::v2::rate_limits_identity::ordinary_worker_rpc_rejects_exhausted_account_before_start -- --exact --nocapture | tee "$build/ordinary-worker-rpc-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/ordinary-worker-rpc-test.log"
# Package the actual built binaries; no second target compilation.
cd "$work"
export CODEX_REPO_ROOT="$work"
python3 scripts/build_codex_package.py --target x86_64-unknown-linux-gnu --cargo-profile dev \
    --package-dir "$build/package" --entrypoint-bin "$out/codex" \
    --exec-server-bin "$out/codex-exec-server" --code-mode-host-bin "$out/codex-code-mode-host" \
    --bwrap-bin "$build/bwrap" --strip all --strip-tool /usr/bin/strip
fi
cd "$work"
node "$here/tests/native-runtime-smoke.mjs" "$build/package/bin/codex" | tee "$build/package-smoke.log"
test "$(grep -c '^PASS ' "$build/package-smoke.log")" = 6
node "$here/tests/ordinary-worker-native-smoke.mjs" "$build/package/bin/codex" | tee "$build/ordinary-worker-native-smoke.log"
test "$(grep -c '^PASS ' "$build/ordinary-worker-native-smoke.log")" = 2
(cd "$here/worker-mcp"; npm ci --ignore-scripts --no-audit --no-fund; npm test) | tee "$build/worker-mcp-test.log"
node "$here/tests/member-work-native-smoke.mjs" "$build/package/bin/codex" | tee "$build/member-work-native-smoke.log"
python3 "$here/qualification-receipt.py" member-smoke "$build/member-work-native-smoke.log"
node --test "$here/tests/commission-probe.test.mjs" | tee "$build/commission-probe-test.log"
PYTHONDONTWRITEBYTECODE=1 python3 "$here/tests/account-usage.test.py" 2>&1 | tee "$build/account-usage-test.log"
node --test "$here/tests/worker-drain.test.mjs" | tee "$build/worker-drain-test.log"
bash "$here/tests/release-contracts.test.sh" | tee "$build/release-contracts-test.log"
python3 "$here/contracts/validate-examples.py" | tee "$build/contracts-test.log"
python3 "$here/audit-features.py" "$build/package/bin/codex" "$build/features.toml" --reconcile | tee "$build/features-test.log"
# The release coordinator independently transfers and qualifies Fedora; an
# offline host must not delay publishing the verified Atlas candidate.
source "$here/package-manifest.sh"
digest=$(package_sha256 "$build/package")
if [[ -f "$build/reused-package-sha256" ]]; then
    [[ "$digest" == "$(cat "$build/reused-package-sha256")" ]] || {
        echo 'Retained native payload changed during qualification' >&2; exit 1;
    }
fi
python3 "$here/qualification-receipt.py" create "$build" "$digest"
CODEX_QUALIFICATION_LOCKED=1 "$here/publish-native-package.sh" "$build/package" "$build/qualification.json"
printf '%s\n' "$fingerprint" > "$state/last-qualified-source.new"
mv "$state/last-qualified-source.new" "$state/last-qualified-source"
echo "Qualified and published $revision"
