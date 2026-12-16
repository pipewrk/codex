#!/usr/bin/env bash
# Build a pinned integration revision once; publish only a tested complete package.
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/.." && pwd)
root="${CODEX_DEV_ROOT:-$HOME/.local/share/codex-dev-toolchain}"
state="$HOME/.local/state/codex-release"
mkdir -m700 -p "$state" "$root"
if [[ ${CODEX_QUALIFICATION_LOCKED:-} != 1 ]]; then
    exec flock -o "$state/qualification.lock" env CODEX_QUALIFICATION_LOCKED=1 "$0" "$@"
fi
unset CODEX_QUALIFICATION_LOCKED
revision=$(git -C "$repo" rev-parse "${1:-refs/heads/federated-workers}^{commit}")
fingerprint=$(git -C "$repo" rev-parse "$revision:codex-rs" "$revision:scripts" | sha256sum | cut -d' ' -f1)
if [[ $(cat "$state/last-qualified-source" 2>/dev/null || :) == "$fingerprint" && ! -f "$state/real-account-qualification.request" ]]; then
    echo "Native source already qualified: $revision"
    exit 0
fi
work="$root/check-worktree"
if [[ ! -d "$work" ]]; then
    git -C "$repo" worktree add --detach "$work" "$revision"
else
    # Only the old disposable lock normalisation may differ; never discard edits.
    if ! git -C "$work" diff --quiet; then
        [[ $(git -C "$work" diff --name-only) == codex-rs/Cargo.lock ]]
        git -C "$repo" show "$revision:codex-rs/Cargo.lock" | cmp - "$work/codex-rs/Cargo.lock"
        # Exact bytes already exist in the merged commit. Clear only this
        # disposable working-copy difference before switching to that commit.
        git -C "$work" restore --source=HEAD --worktree -- codex-rs/Cargo.lock
    fi
    git -C "$work" switch --detach "$revision"
fi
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
printf 'Qualifying merged revision %s\n' "$revision"
# Use the same fast native development profile and cache for tests and the
# candidate. Embed the final stripped bwrap digest as upstream release CI does.
cargo build --locked --profile dev --bin bwrap
out="$work/codex-rs/target/debug"
build=$(mktemp -d "$state/builds-${revision:0:12}.XXXXXXXX")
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
cargo test --locked -p codex-core --test all suite::runtime_auth::explicitly_authenticated_roots_keep_their_own_credentials -- --exact --nocapture | tee "$build/core-test.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed;' "$build/core-test.log"
cargo build --locked --profile dev --bin codex --bin codex-exec-server --bin codex-code-mode-host
# Package the actual built binaries; no second target compilation.
cd "$work"
export CODEX_REPO_ROOT="$work"
python3 scripts/build_codex_package.py --target x86_64-unknown-linux-gnu --cargo-profile dev \
    --package-dir "$build/package" --entrypoint-bin "$out/codex" \
    --exec-server-bin "$out/codex-exec-server" --code-mode-host-bin "$out/codex-code-mode-host" \
    --bwrap-bin "$build/bwrap" --strip all --strip-tool /usr/bin/strip
node "$work/integration/tests/native-runtime-smoke.mjs" "$build/package/bin/codex"
python3 "$work/integration/audit-features.py" "$build/package/bin/codex" "$work/integration/features.toml" --reconcile
# The release coordinator independently transfers and qualifies Fedora; an
# offline host must not delay publishing the verified Atlas candidate.
printf '%s\n' "$revision" > "$build/source-revision"
"$here/publish-native-package.sh" "$build/package"
printf '%s\n' "$fingerprint" > "$state/last-qualified-source.new"
mv "$state/last-qualified-source.new" "$state/last-qualified-source"
echo "Qualified and published $revision"
