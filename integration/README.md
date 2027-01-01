# Codex release and maintenance guide

For the current worker adapter, separate adapter/native release evidence and
remaining compatibility work, start with the [current inventory](../docs/federated-workers-current.md)
and [worker MCP contract](worker-mcp/README.md). Earlier native build and
probe receipts below retain their original scope; they are not the current
MCP capability catalogue. Documentation-only changes do not require a native
binary rebuild or adapter restart.

Atlas and Fedora run the same complete Linux x86_64 package. Each host keeps its own credentials, history, configuration and execution state. Build once and use the existing SSH connection to deliver identical binaries.

## Automatic updates

A local integration-branch merge triggers the native build service immediately. A qualified package publication triggers the release service immediately; the 15-minute timer remains a fallback for upstream discovery and retries. It stages the official upstream package outside the live Codex home, audits the feature registry and promotes through Codex's native installer. Each host has its own release receipt, so an offline Fedora catches up independently.

The coordinator replaces native automatic update scheduling, not native package management. Both CLI and App Server use the selected package. The native restart on Atlas runs in a separate systemd scope; the coordinator lock cannot be inherited by the daemon.

```sh
systemctl --user list-timers codex-release-cycle.timer
journalctl --user -u codex-release-cycle.service -n 80 --no-pager
systemctl --user start codex-release-cycle.service
```

## Publish our changes

From a pinned source checkout on the build host:

```sh
integration/qualify-and-publish.sh
# Or publish a complete, already qualified package:
integration/publish-native-package.sh "$PACKAGE_DIR" "$QUALIFICATION_RECEIPT"
```

The publisher verifies the complete package digest against the qualification receipt and retains the matching feature profile. It publishes the desired package and receipt together through one atomic pointer update, then starts the release service. The build and release controllers execute from committed source snapshots rather than mutable working-copy scripts. If a cycle is active, the next timer picks up the package. The Atlas integration-branch path unit starts qualification on local merges; an unbuilt Git revision is not a package. The build uses an independent, locally fetched, revision-pinned publication input at the existing toolchain `check-worktree` path (the historical directory name, not a linked Git worktree). Migration preserves the native compilation and adapter dependency caches under the qualification lock; the canonical engineering checkout is never used as the mutable build directory. Its qualification fingerprint includes native source, integration scripts and tests, profile, toolchain and V8 inputs. Real-account acceptance remains explicitly operator-requested. The local receipt records source revision, complete package digest, profile digest and test evidence hashes; it is a local provenance record, not a cryptographic attestation of test execution. The current fast integration build uses the native GNU target and development profile, with a separate matching Rust toolchain and verified V8 inputs. Atlas qualification precedes publication. The release coordinator qualifies each host before activation. A pre-activation failure leaves the selected package unchanged; a failure after native selection may need explicit recovery. The native updater does not guarantee automatic rollback.

Local packages stay selected rather than being overwritten by the upstream channel. Return to stock discovery with:

```sh
integration/release-cycle.sh upstream
```

Use [features.toml](features.toml) for reviewed overrides. The [feature policy](feature-policy.md) explains how the release audit handles changes.

## Commissioning a worker

Default engineering sessions to `gpt-6-luna`, `high` reasoning and native `auto_review`. A commissioning client can override defaults explicitly; inspect the actual session settings, not just the host config. A detached read-only audit must retain its assigned repository scope and must not request a broader permission profile merely to avoid a manual review.

For a read-only CLI assignment using the selected native package and the intended authenticated home:

```sh
"$HOME/.local/bin/codex" -a on-request exec \
  -m gpt-6-luna -c 'model_reasoning_effort="high"' \
  -c 'approvals_reviewer="auto_review"' \
  --sandbox read-only -C "$ASSIGNED_REPO" "$BRIEF"
```

The native `--approve-for-me` convenience flag selects workspace-write; it is not appropriate for a strictly read-only assignment. Use the explicit reviewer setting instead. Keep managed requirements, native execution permissions and review decisions authoritative. Do not escalate a denied assignment by switching identities or disabling the sandbox. A standalone `exec` invocation is not proof of shared-daemon worker commissioning.

## Account usage observations

An operator can inspect the current daemon's native rate-limit response and independently inspect existing authenticated homes:

```sh
python3 integration/account-usage.py \
  --binary "$HOME/.codex/packages/app-server-daemon/current/bin/codex" \
  --socket "$HOME/.codex/app-server-control/app-server-control.sock" \
  --independent-home "$INDEPENDENT_CODEX_HOME"
```

The primary observation uses the existing native Unix WebSocket. Each explicitly supplied independent home uses a short-lived native stdio App Server solely for the read request. No inference, account switching, credit purchases, limit resets, or assignment selection occur. The local operator must supply already authorised homes. No credential files are copied or exposed. Account fingerprints identify observations without printing raw account IDs.

Treat the backend's identity-validated `ordinaryUsageAllowed` as authoritative; null remains unknown. Percentage windows, remaining credits and reset times are informational, not permission to start work. A blocked ordinary allowance must not be treated as available merely because credits remain or a different personal account has capacity. Independent account usage is not a pooled quota or automatic fallback. The existing production thread-specific usage RPC still assumes the default account; this operator tool does not expose a new RPC selector or resolve per-thread admission.

Run `python3 integration/tests/account-usage.test.py` for the focused offline transport and observation tests.

### Bounded commissioning probe

`node integration/commission-probe.mjs "$EXPECTED_PRIMARY_FINGERPRINT" "$ASSIGNED_REPO"` connects only to the existing primary daemon. It requires an explicit expected account fingerprint from the operator's established account record. The probe checks identity and ordinary entitlement before creating an ephemeral read-only Luna High thread, verifies the effective settings, and checks the same identity and allowance again before submitting the fixed "Reply with exactly OK" prompt. Unknown or denied allowance, changed identity, spend controls and unexpected settings stop the probe. No manual grant, credit spending override, alternate-account fallback or ambiguous submission retry is implemented.

The primary live denial and four offline commissioning cases passed on 17 December. Eligible-account success uses a synthetic native RPC fixture, not live inference. This client-side guard is not a server-wide policy or an atomic retained admission: an account or entitlement change between the final read and native submission remains possible. It does not expose the secondary native account context in production. All existing direct RPC/CLI callers remain subject to the native server's own policy. Both the account observation and commissioning probe tests run during pinned qualification.


### Server-owned ordinary worker admission

For a commissioning-only App Server, the trusted operator can set `CODEX_ORDINARY_WORKER_USAGE_ONLY=1` at process startup. In that mode the native `thread/start` and `turn/start` request handlers require a fresh identity-validated ordinary usage decision for the server's existing account. They retain the native owner and usage-provider configuration from that decision, reject incomplete or changed ownership, and deny exhausted, unknown or spend-controlled admission. A new root retains the checked owner; a turn must match its retained owner and provider. No RPC account selector or fallback is introduced.

The setting is deliberately opt-in, not a default change for interactive daemons that can legitimately use credits. Existing unbound threads cannot start turns through the guarded route. This is a server-side guard on these two external request handlers, not an atomic billing reservation or a global fence for every queue, agent, review, realtime, steering or restoration path. The provider remains the final entitlement authority. Do not enable it on existing live hosts until the candidate and operational scope are accepted. The new native backend fixture exercises both denied requests with synthetic credentials and credits remaining; release receipts require the regression result.

The installed revision 97734185 completed native qualification on 17 December at 07:25 SGT. Both hosts received the qualified package. Run `node integration/tests/ordinary-worker-native-smoke.mjs /path/to/bin/codex` to exercise the actual native server with a disposable synthetic identity and a loopback usage/Responses backend. It checks matching account and bearer headers, eligible root and turn admission, a completed OK response, and denial of both the next turn and another root when the same fixture entitlement becomes exhausted. Exactly one synthetic model request is permitted, no live inference is used, and no real account is selected. The smoke test is now required by receipt schema v4. This does not qualify a live secondary-account selector or automatic failover.

Thread-specific rate-limit reads also require the loaded thread's credential source to match the existing daemon account. Explicitly retained owner bindings are checked before and after observation; stale or foreign bindings are rejected rather than attributed to the default account. Reporting for a separately authorised independent account remains a host-context integration, not a thread-ID credential selector.

### Estate-native worker MCP

The [worker MCP adapter](worker-mcp/README.md) documents the live Pocket ID resource, direct commissioning and restricted native worker lifecycle interface. The general commissioner requires explicit estate authority and worker binding. Native inference admission belongs to the worker adapter. Cross-member commissioning remains a production acceptance milestone; TaskGraph is optional. See the adapter README for the current catalogue and qualification commands.

## Worker maintenance

1. Stage and verify the package before asking workers to pause.
2. Steer active turns using their exact turn IDs. Workers finish atomic operations and checkpoint unfinished assignments.
3. Wait for native idle, then promote using the native lifecycle. If workers remain active after 12 minutes, defer and retry.
4. Verify the new daemon and resume acknowledged unfinished persistent roots.

Native shutdown grace is 300 seconds. Completed assignments are not restarted, and parent coordinators reconcile child work. Ambiguous submissions remain in the private journal rather than being replayed blindly.

The current coordinator cannot atomically close admission when observing idle. Native goals, queued messages and agent wake may start work during that interval. Qualify these paths and preserve their state; native graceful shutdown remains the final protection. Separate CLI processes outside the shared server are not visible to the coordinator.

## Host differences

Atlas uses native daemon management. Fedora retains its direct-launch watchdog, Desktop tool bridge and recovery service. The Fedora promoter stops the existing service after idle, invokes the native installer and restores the supervisor even on failure. Verify Desktop, remote control, CLI attachment and daemon readiness. Both hosts now use the selected managed executable for their managed CLI entry points.

Reconcile Fedora's launch requirements with native settings before replacing its watchdog. Copying the Atlas service definition would risk losing Desktop capabilities.

### Managed CLI attachment and thread handoff

On the host that owns the thread, use its existing private App Server
socket. For Codex 0.178, the ordinary TUI and non-interactive continuation
commands are:

```sh
codex_native="$HOME/.codex/packages/app-server-daemon/current/bin/codex"
"$codex_native" --remote unix:// resume "$THREAD_ID"
"$codex_native" exec --remote unix:// --json resume "$THREAD_ID" "$PROMPT"
```

Non-interactive remote resume requires the exact thread UUID. It inherits
the existing server-side workspace, trust, approval policy and account.
Set a model or reasoning effort only when the owner requested a change.
Use native project commissioning or the managed interactive client to
start new work in a checkout. The installed remote Exec start uses the
daemon's default working directory. Its standalone `review` and `exec
review` commands lack managed attachment in this version. Use a review
prompt on the existing thread for a managed non-interactive review.

The [personal launcher](codex-shared-cli.py) defaults interactive sessions
and `exec resume` to the private managed socket. For automatic Exec
attachment, it omits the creation-only `--thread-source` option in either
value form and keeps the source stored on the existing thread. It
preserves explicitly selected native remote or Cloud modes. Use a distinct
Codex home for standalone fixtures. After review, replace the existing
launcher at `/srv/codex-remote/bin/codex-shared-cli` atomically and retain
the prior launcher for rollback. The existing personal entry point stays in place.
The launcher update itself requires no App Server restart.

When another process holds the native writer lease, reconcile the exact
owner and wait for its authorized turn to finish. A managed reader can
report `notLoaded` or project a persisted turn as interrupted while
the original standalone process still owns it. Preserve the native thread
and request identity. After the lease releases, resume the same thread
under the original managed daemon for the remaining authorized work.
The member broker retains a blocked continuation as pending with
`native_thread_writer_busy`.

Check `remoteControl/status/read` on the private socket for the registered
host and connection state. Compare effective `config/read`, `plugin/installed`,
`skills/list` and bounded `mcpServerStatus/list` for the intended project.
Record configured versus connected tools separately. Open Desktop through
the owner launcher to qualify its configured Unix attachment and Desktop
bridge. Check Android on the matching host while a managed turn is active
to verify that the same thread is writable there. The native registration
and catalogue are separate evidence from either client.

## Retain the active distribution and one rollback

Successful qualification publishes one content-addressed package under
`packages/<digest>`. The qualification directory retains its receipts,
profile and test logs. Its `package` entry points to the canonical payload
while that digest is retained. An interrupted publication can leave staged
bytes that the controller reconciles under the existing qualification and
cycle locks.

The Atlas CLI controller journals a selection change before replacing
`/opt/codex/current`. It records the previous actual target only after
observing the replacement. Policy-only and repeated selections preserve
that rollback. On the first transition from a legacy installation, the
controller preserves the existing candidates until it can record an actual
previous selection. The active and previous shared paths, published desired
package, pending and last verified host activations, and packages with live
executables survive pruning. Select the verified rollback from
`atlas-cli-selection.json` and use its canonical package with the existing
recovery procedure. Reconcile package state before any binary rollback.

The existing release timer reconciles retention daily and requests it after
publication or actual shared activation. Cleanup defers when qualification
or activation holds the relevant lock. It removes unreferenced native
payloads from the Atlas distribution, canonical package store and build
stages. Qualification logs, receipts and native per-account installer
state stay in their owning stores.

### Qualify a smaller native profile

Atlas’s measured dev package contains 774,506,333 bytes, including
505,441,304 for `codex`, 177,734,296 for `codex-exec-server` and
85,682,720 for `codex-code-mode-host`. Packaging already applies
`--strip all`. ELF inspection found no debug or symbol table sections.
Executable code, read-only data and unwind tables account for most of the
footprint.

After CI recovery, compare the retained dev baseline with a release
candidate using the same revision, target, pinned compiler and V8 inputs.
Measure executable and complete package bytes, build time and disk usage,
and bounded CLI and App Server startup. Run the existing native
qualification and managed continuity smokes against the candidate,
then verify activation and rollback in isolated state before selecting a
profile for production.

## Inspect, transfer or recover a package

The transfer command stages and verifies a complete package without activating it:

```sh
integration/sync-native-package.sh "$PACKAGE_DIR" fedora
```

It uses rsync over authenticated SSH and compares a SHA-256 manifest covering bytes, modes and symlinks. Native pinning is checked in a disposable credential-free home. The retained remote artefact is under `~/.local/share/codex-package-artifacts/<digest>`. The script accepts compatible Linux x86_64 package targets. Installed payload checks permit only the exact native compatibility symlink `codex -> bin/codex`; all other package bytes, modes and links remain in the comparison. Release reconciliation also checks that the running process uses the selected executable and that reviewed feature overrides are effective.

The coordinator's private state and receipts are under `~/.local/state/codex-release`. Configuration backups are under each host's Codex home at `config-backups/coordinated-release`.

For a coordinated rollback, use a retained compatible package and its existing qualification receipt. Where no receipt exists, explicitly use `integration/publish-native-package.sh "$PACKAGE_DIR" --operator-recovery`. This records recovery rather than successful functional qualification. An older one-line desired pointer remains supported for continuity. Reselect a compatible complete package through native `daemon update --from-cli --yes` using the appropriate host supervisor. Verify the account, session and schema compatibility first: reverting a binary does not revert persisted state. The [native package reference](../docs/federated-workers-reference.md#native-package-promotion-and-restart) records the layout, build commands and recovery contracts.

## Qualification

As of 16 December 2026, both hosts reported 0.178.0 and all 15 reviewed overrides. SSH transfer, native isolated pinning, live promotion, upstream discovery, no-op repeat cycles and the systemd timer passed. Fedora's Desktop integration was preserved.

The earlier 0.177.3 → 0.177.4 → 0.177.3 experiment proved stopped-home package rollback. The active-worker fixture proved conditional steering and single resume submission in simulated RPC. No workers were loaded during the live promotion. Both hosts subsequently received the qualified native lifecycle package and completed receipt-backed promotion of 2d25a273 at 21:22:03 SGT. Full package payload and running executable verification passed; feature verification checks the current file and a fresh CLI resolution, not the live session configuration. Live active-worker recovery, persistent-state downgrade, and production secondary-account RPC remain unqualified. See the [cumulative implementation audit](../docs/federated-workers-reference.md#cumulative-implementation-audit--16-december-1127-sgt) for the controller and receipt issues.

See the [federation plan](../docs/federated-workers.md) for the remaining acceptance checks.

### Release controller regression

Run `bash integration/tests/release-contracts.test.sh` for disposable manifest, receipt and immutable-controller checks. This does not install packages, contact inference providers or mutate either live daemon. Live active-worker continuation and crash-safe rollback still require acceptance.

The [second cumulative audit](../docs/federated-workers-reference.md#second-cumulative-audit--16-december-2123-sgt) records remaining partial-activation, provenance and unresolved continuation concerns. Keep these separate from a successful package promotion.


### Enrolled estate member release target

Chris (UID 1001, /home/chris) is an explicit third local deployment target
of the same immutable release cycle, not a new inference-account selector.
The owner administrator distributes the qualified binary package in a
root-owned release directory and runs the promotion under Chris's own
Unix identity. His personal native daemon, credentials and project grants
remain independent. The original package qualification includes modes;
the shared copy is checked for exact file content and symlink targets
after normalising read permissions. His live executable, native version,
and reviewed feature profile must pass verification before the independent
applied receipt is recorded. Active or unrecognised work defers promotion
to the next existing release cycle. Two passive idle observations precede
the native graceful updater; this is not an atomic admission fence.
No checkpoint or resume inference is submitted on his behalf. Existing
Atlas/Fedora releases remain independent. This is maintenance enrolment,
not an activated cross-user commissioning grant or quota pool.


Atlas's system CLI selects the same qualified distribution via
`/opt/codex/current/bin/codex`. The release controller verifies the
root-owned shared package content before switching the system entrypoint.
Native per-user daemon package selection remains independent for safe
rolling updates. Automatic cycles refuse an absent estate selection rather
than silently downloading upstream. Explicit operator recovery modes remain
available. This is a single distribution authority, not a shared credential,
account selector or single privileged process.
