---
id: "commissioning-acceptance"
title: "Qualify deployed commissioning and recovery with independent members"
stage: "operations"
status: "proposed"
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-20"
required_reading:
  - path: docs/federated-workers-current.md
    reason: Preserve actual release evidence and unqualified boundaries.
  - path: docs/federated-workers-convergence.md
    reason: Compare existing integration seams without presuming a merger.
write_scope:
  - "integration/tests/member-work-native-smoke.mjs"
  - "integration/worker-mcp/*test.mjs"
  - ".taskgraph/tasks/commissioning-acceptance.md"
---

# commissioning-acceptance: Qualify deployed commissioning and recovery with independent members

## Objective

Verify current connector discovery and one independently authorised bounded project assignment through result, recovery, optional TaskGraph evidence and human review. Preserve standalone commissioning and accepted work through transient unavailability.

## Why this exists

Production adapter is deployed and fixture-qualified; actual independent member acceptance remains outstanding. No new permission registry or per-job prompt.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): C01/C04, D04/D05, PA-04, PA-09–11; estate J10.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Use existing individually authorised member session, native project grants and one bounded task. Verify connector discovery, offer, decision, dispatch, result, optional evidence and human review. Exercise waiting and original-owner renewal without real quota exhaustion.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- An actual participant-authorised native result and readback; duplicate suppression, revoked access denial and retained task identity; TaskGraph optional. The estate journey keeps its native predecessor dependency.

## Verification

- 84 existing integration tests; installed native smoke, authenticated discovery and independent live journey evidence.

## Work log

19 December 2026 — Deployed adapter 2933b24f; fixture-tested queue, recovery, task binding and claims. Live independent recipient run pending.

29 December 2026 — Fedora route investigation. Live Atlas adapter
`a432419689ef4b16bb7251eacfb5b77a3303b3f4` returned only `atlas` in
`member_hosts` and `unknown_host` for Fedora projects and capabilities.
There was no Atlas `hosts.json` or Fedora member receiver/policy. The
existing Fedora watchdog and App Server were active. Its private WebSocket
read both original Garmin worker threads and confirmed matching scoped and
unscoped native account identities. Both were saved `exec` threads with
exact CWDs and no native project association. Exact `thread/list` with
`sourceKinds: ["exec"]` found both. Default interactive listing omitted
both. Neither checkout was an exact root in the eight native projects.
The installed launcher declares a shared Unix socket. Actual Desktop
attachment and Android deep links still require client acceptance.

The existing fixed-peer broker uses Tailnet HTTP with Pocket ID
verification, independently of Termix SSH. Termix had only the Atlas
profile, and Fedora's effective sshd had no OPKSSH verifier. The candidate
adds direct peer records to the existing root-owned host projection and
preserves pins for numeric references. An isolated receiver using fixture
OAuth and the actual Fedora daemon listed the exact assigned repository
through the federated reference and resolved its governing context while
it was still unregistered. The separate live provider callback still
addresses only the Atlas Unix broker by subject, so provider-routed
Fedora inbox enrollment and the original worker's Trix send remain open.
The Atlas coordinator's own native inbox enrolled and its progress message
was delivered and claimed by Trix.

Three established Tailnet pings measured 5 ms each. Three fresh authorised
SSH no-ops took 660–880 ms. Fedora local WebSocket initialize took 8–56 ms
and model-list responses 23–57 ms. Fixture-bearer project listing and
context through the Fedora loopback MCP receiver took 296 ms and 92 ms.
Three capability responses took 151–244 ms. The candidate Codex
validator proved the two exact Fedora inbox destinations locally in
678–849 ms. A disposable Fedora App Server using the installed binary
became ready in 1,196 ms, rejected attachment after stop, and reached
readiness in 256 ms on relaunch. The live daemon's PID stayed unchanged.
The existing Fedora boot journal showed supervisor activation 20 seconds
after the last boot and daemon startup another 9 seconds later. These
measurements do not establish live MCP dispatch, mobile recovery or
first-model-response latency.

Candidate verification passed 85 focused adapter checks on Atlas and
both fixed-peer receiver checks on Fedora. The existing isolated native
commissioning fixture passed eight scenarios in 66.2 seconds using
Fedora's installed 0.178.0 binary and a synthetic provider. Optional Pulse
projection skipped because the native TaskGraph CLI contract was absent
in the runner.

Release enrollment, real same-member MCP commissioning, the paired
Communications callback validation, and production reconnect/rollback
acceptance remain open. The candidate is in
[Codex PR #18](https://github.com/pipewrk/codex/pull/18). Use the
[Fedora release and rollback procedure](../../integration/worker-mcp/deploy/README.md#fedora-member-route).
No production policy or service was changed.

29 December 2026 — Live Fedora enrollment. Published the reviewed
`3f60b291807e0188075c26a5d08be9e7d007b6a1` adapter through the existing
publisher and installed the identical Fedora payload with SHA-256
`b2806cc13cc10718b515b48339cf2c79b2bc70333815b4673592aab7670932ca`.
The stage passed 231 adapter checks and the installed-native smoke.
Atlas retained `a432419689ef4b16bb7251eacfb5b77a3303b3f4` as previous.
Protected metadata returned HTTP 200 and anonymous Atlas MCP returned 401.
The Fedora socket rejected a non-Atlas source and its app-layer endpoint
returned 401 to an anonymous Atlas peer. The native App Server PIDs on
both hosts stayed stable.

The existing authenticated member saw Atlas and Fedora in `member_hosts`
and read each host's native capabilities. Fedora resolved the existing
trusted Garmin legacy checkout. Its first context request found a missing
`/usr/local/bin/agents-md-resolver`. The same root-owned, verified resolver
used by Atlas was qualified against the exact Fedora root and its out-of-root
denial, then installed. Authenticated project context returned the exact
`AGENTS.md` source and the same Fedora Unix identity before and after native
registration.

One owner-authorized, read-only test reached the actual Fedora native
worker through `member_commission`. The dispatch receipt arrived in
12.8 seconds. The first assistant response was 22.5 seconds after native
turn start, and the turn completed in 40.4 seconds. `member_result`
retained the exact Fedora thread and turn, one successful shell command,
zero file changes, and the expected host, owner, root and Git revision.
The live request used the owner's existing authority. The alternate-subject
denial was qualified with signed fixtures.

An explicit Atlas lookup of that receipt failed with `host_conflict`.
Withdrawing the single peer record for 2.6 seconds removed Fedora from
discovery while authenticated Atlas capabilities remained healthy. The
existing Fedora receipt returned `unknown_host` during withdrawal. The
Fedora receiver was stopped with its socket active. Restoring the identical
record let the socket launch a fresh broker and return the same completed
receipt in 8.6 seconds. Replaying the same commission returned its
original identifiers in 1.1 seconds. Fedora retained one receipt and one
native turn. Live Atlas adapter rollback remains available through the
verified previous release.

The native report returned through the authenticated Codex MCP. The Fedora
broker's native inbox validator loaded the original saved test thread from
`notLoaded`, verified its scoped account, and completed in 6.1 seconds.
The trace contained no new thread or turn submission. The native default
list found the commissioned thread by exact ID. Fedora worker-owned delivery
through Communications V2 remains pending the
separately authenticated host-aware validation hop. The receiver's private
TCP interface continues to reject the Atlas Unix callback path. Preserve
the existing pending inboxes and verify an original worker-owned send
after the Communications release. Actual Desktop attachment, Android
deep links, and live reboot acceptance remain separate.

29 December 2026 — Managed continuity. Fedora's managed daemon reported
the registered host connected. An ordinary standalone `exec resume` process
owned the affected thread while the managed daemon reported `notLoaded`.
Its persisted Goal completed through a Code Mode custom tool result.
The original broker could not correlate that shape with the terminal
Goal turn. The candidate uses the current native Goal update and the exact
owner-validated turn window, keeps changed or active Goals fenced, and
projects an existing native writer as a pending continuation.

The installed-native synthetic smoke verified receipt, original account,
project and thread through a completed Goal continuation. A single real
remote Exec resume of the existing harmless Fedora fixture returned its
marker. A second managed client observed that exact thread active on
the same project and workspace, while the original managed daemon stayed
running. The CLI returned the marker in 59.9 seconds, including the
requested fixture sleep. Three managed metadata reads took 0.26, 0.45
and 2.60 seconds. The installed CLI reported 13 enabled MCP
registrations. The daemon read back 79 installed plugins, 78 enabled,
and 322 enabled skills for the same trusted project. A targeted hosted
`codex_apps` read exposed 2,337 tools. A complete live MCP tool inventory
timed out. Live Desktop attachment and Android write
and steer need an installed-client check. The active standalone Astra
process held the exact thread's native writer lock and stayed with its
existing owner. The
[managed CLI runbook](../../integration/README.md#managed-cli-attachment-and-thread-handoff)
records the launcher and native version boundaries.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Current baseline 5b8d0e0d: 84/84 integration tests,
installed-binary synthetic recipient collaboration and actual own-account
native worker implementation. Actual authenticated independent recipient
acceptance, original-recipient project mapping, concurrent work attribution
and human review remain open. Exercise the current 30-operation surface and
latest argument discovery. No capacity-exhaustion test against a real account.
Qualify existing routes while the convergence proposal is examined; this is
not a requirement to wait for PulseGraph migration.

20 December — Host-routing continuation from candidate 1abfbba5. The host-aware
broker now accepts an independently configured local infrastructure ID, with
Atlas retained as the default, and numeric per-member remote Termix connection
IDs kept separate from fixed private address/port transport routes. Tests cover
local-host default and remote selection, retained continuation, durable pin
restart and changed-route denial, original bearer forwarding and unavailable
response handling. The Fedora systemd candidate remains a member receiver
restricted to Atlas; source support for a Fedora-local ingress is not an
installed or externally reachable endpoint. The canonical OAuth/TLS ingress
still resolves to Atlas, so direct Fedora availability during Atlas loss is
not qualified or delivered.

Environment evidence: the four focused host test files pass (16 assertions
when run directly; `node --test` reports four passing file wrappers). The full
`npm test` wrapper reports 17/22 files passing; direct runs locate existing
failures at sandbox EPERM on Unix/TCP `listen` and one `spawnSync git` EPERM.
The installed-binary smoke likewise stops at loopback `listen EPERM` before
native assertions. System-scope `systemctl` is denied by the broker, and
Termix host discovery returns “Could not resolve the Termix server hostname.”
The configured Fedora checkout `/srv/codex-remote` is absent on Atlas. SSH
`fedora` is denied before connection by `/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`
ownership/permissions. No host was deployed or changed.
Those environment observations were made under an earlier permission profile
and have since been superseded by the corrected native host profile. In the
current profile, strict-host-key `ssh fedora`, systemd readback, loopback
listeners, Git subprocesses, and Git writes are available; the full suite and
installed-binary smoke now execute without the earlier EPERM failures.

20 December — Current host-local routing qualification. `npm test` from
`integration/worker-mcp` passed 112 tests with no failures before the legacy
pin regression was added. After adding the regression, the full suite passed
113 tests with no failures. The installed
`/usr/local/bin/codex` smoke exited 0 after native direct and bound work,
continuation, restart/readback, TaskGraph projection, and bounded-goal phases.
The test output includes synthetic fixtures; this is not a live independent
member acceptance.

Fedora's installed native CLI is version 0.178.0. The same smoke fixture was
run against its managed package binary from an archived source bundle at
commit 98e2d512; it exited 0 and exercised native direct/bound work,
continuation, verified terminal hook, exact-turn activity, and bounded-goal
phases. The first invocation through Fedora's interactive wrapper failed
because the fixture's temporary CODEX_HOME made that wrapper resolve a
nonexistent package under the fixture home. Rerunning against the service's
actual immutable managed binary passed. TaskGraph/Pulse hook projection was
explicitly skipped on Fedora because neither `/usr/local/bin/tg` nor
`/opt/taskgraph/current` is installed there. The archived source/dependencies
were removed from Fedora's cache after the run. Fedora's existing
`codex-remote.service` remained active throughout.

The receiver test now uses the real `createWorkerMcpHttp` listener and
`createPocketIdAuthenticator`, with an ephemeral signed fixture token and
UserInfo response. It verifies host transport forwards the original bearer,
valid identity reaches the MCP member tool, invalid identity gets denied, and
the member tool is not invoked on denial. Host-route tests also preserve the
deployed Atlas-local `atlas-local:<username>` receipt binding across the new
generic local route representation. The protected production host-pin
database was not opened: this Unix account received EACCES reading its parent
directory. Compatibility is covered from the deployed 907479b7 source, not
from private receipt contents.

Live inventory remains incomplete. The first readback observed Atlas on
`bcf43ab07825c10ddd0d7fc59c33bea2d1e08e41`; after subsequent committed
native-profile work, the post-push readback observed the ingress and Jason
member broker active on `907479b74895daac44cb4e98e7ce9b83150275b8`. Fedora's
`codex-remote.service` remains the existing native
user daemon. There is no Fedora worker release, root-owned identity policy,
host route, member receiver unit, or independent MCP ingress. Atlas
`/etc/atlas-codex/hosts.json` is absent. Termix reports one infrastructure
record (`atlas`) and three numeric SSH connection records, all bound to Atlas.
The enabled OPKSSH plugin is 1.0.4 with no CLI commands, and the native hosts
CLI offers only password/key/credential/agent/none auth types. Therefore there
is no commissioned Fedora connection ID to bind as `connectionRef`; do not
reuse an Atlas connection or create an authType=none/key placeholder.
The documented `termix hosts import` route (native `POST /host/bulk-import`)
was tried with one secret-free `authType=opkssh` Fedora profile. Termix
returned HTTP 307 and no connection was created; authenticated readback still
shows exactly three Atlas records. The current CLI identity is an admin
session. The logged-out browser UI showed the normal SSO login screen, so no
interactive profile/certificate enrolment was performed. The plugin API root
GET returned 404 and the installed plugin has no CLI commands. Do not follow
an undocumented redirect or switch to the unsupported host-create auth types.

Estate policy keeps the `codex.realtasia.sg` OAuth/TLS ingress on Atlas and
the private wildcard on Atlas. No separately supported Fedora client endpoint
or existing direct ingress was found. A source-local Fedora default cannot
provide direct Fedora availability when Atlas is down. Do not advertise the
Tailnet member receiver as the client MCP. Independent Fedora registration,
its local identity projection/member broker/hooks, and client endpoint/TLS
remain deployment blockers pending a native Termix OPKSSH connection and
supported existing ingress/resource binding. No runtime was changed in this
qualification.

The reviewed source is committed and pushed as
`98e2d512e08d982fa8d64e40a6597546eee1f186`. After push, readback showed the
Atlas MCP active on immutable release
`907479b74895daac44cb4e98e7ce9b83150275b8`; the new source revision is not
deployed. No rollback was needed. Keep `907479b7` as the current known-good
release until Fedora registration and client-ingress binding are resolved and
a quiescent adapter promotion is qualified.

20 December — Coordinator handover and current checkpoint. Exact source HEAD
`58542fa0` is clean and pushed. The full adapter suite on that exact revision
passed 113/113. The installed-binary smoke on Atlas exited 0 and exercised
the native Goal lifecycle: original assignment turn, automatic Goal
continuation, intermediate active observation, correlated final
`goals.update_goal` completion and hook readback. Readback reported the same
completion turn in native Goal and retained rollout lineage, no token budget,
and 60 native-accounted Goal tokens versus 180 aggregate raw response tokens.
No live account was used by the smoke.

Current Atlas readback is newer than the previous release note above:
`atlas-codex-mcp.service` is active with `current` pointing to immutable
release `68a52ee04c2804096469a31256c1f2f260a24fa3`. This is not HEAD `58542fa0`.
No service was restarted by this worker and no rollback was performed.

New Fedora ingress discovery corrects the earlier “no existing direct
ingress” statement. Fedora runs nginx and already has the shared
`geekist-mcp-auth` Worker, Cloudflare Access, Tunnel and local Rust Gateway
pattern for Geekist MCPs. That path authenticates with the shared Cloudflare
Access OAuth issuer. It cannot directly satisfy the Codex receiver's existing
Pocket ID issuer, exact Codex resource audience and original bearer checks.
No Fedora worker policy, member receiver or Codex resource route is installed.
Termix registration is unnecessary for a genuinely local Fedora ingress;
its numeric connection record is needed only when another host, such as
Atlas, dispatches to Fedora through a Termix-bound remote route.

Remaining outcome: establish an already-supported Fedora TLS/OAuth route
that preserves the existing Pocket ID Codex resource contract, then deploy
and verify the Fedora-local ingress, member broker and hooks with Atlas absent
from the request path. The current Geekist Access route is not an acceptable
substitute. If no such existing resource/hostname binding is commissioned,
the minimum owner action is to identify the approved Fedora Codex MCP
hostname/resource and Pocket ID/TLS binding; do not change DNS, Access or
Pocket ID configuration speculatively. The native Goals implementation still
needs a live authenticated production acceptance after safe activation of the
exact source release.

20 December — Resumed after owner-authorised Codex maintenance release
`0.178.0-5a8efac068fa7fef-79a3baba57a8`. Applied receipts exist for both
Atlas and Fedora. Both native CLIs report 0.178.0; Fedora's existing
`codex-remote.service` is active. This release update did not change the
worker adapter selector: Atlas remains on immutable worker release
`68a52ee04c2804096469a31256c1f2f260a24fa3`, whose installed member broker
does not contain the 58542fa0 Goal lifecycle. No service was restarted
during this continuation.

Requalified exact candidate source 58542fa0 in the canonical checkout:
`npm test` passed 113/113 (0 failures). The installed Atlas Codex 0.178.0
native smoke exited 0. A temporary source/dependency bundle was streamed to
Fedora's owner cache and run against its immutable managed Codex 0.178.0
binary; that smoke also exited 0 and the bundle was removed afterwards.
Both smokes used only synthetic provider credentials. On both hosts the
native Goal reached an active intermediate observation and then completed
through `goals.update_goal`; final completion turn matched retained lineage.
Goal accounting reported 60 tokens, no token budget, and three synthetic
model responses totalling 180 raw response tokens. Fedora explicitly skipped
TaskGraph/Pulse projection because the installed CLI contract was absent.
Fedora's existing daemon was read back active after the test. These are
native fixture checks, not live authenticated Goal commissioning.

Read-only identity/ingress reconciliation found one Pocket ID Codex API
resource, `https://codex.realtasia.sg/mcp`, with worker and session-runner
permissions. No separately registered Fedora Codex resource or approved
Fedora hostname/TLS route exists in the current estate inventory. The shared
Fedora `geekist-mcp-auth` Access/Tunnel route uses a different Access OAuth
issuer and cannot preserve the receiver's Pocket ID audience and original
bearer verification contract. The candidate host-local adapter and receiver
HTTP/Unix tests pass, but no Fedora worker policy, local broker, ingress,
native hook enrolment or user-facing OAuth endpoint is installed. Termix's
numeric SSH connection record is not needed for a Fedora-local service.

The independent service-home coordination is active. Fedora's existing
`/srv/codex-remote` remains the personal native daemon home and owner of its
user unit and private package store. No systemd, source, package or state path
was changed here while the coordinator audits service-home/release-template
conformance. Any receiver enrollment must be linked from that established
home and must reuse its native Codex package, never create a second App Server
or move user-native state.

Remaining owner-bound action for independent Fedora client access is a
resource/host binding decision: name an approved direct Fedora MCP resource
URI/hostname with a valid Fedora TLS termination path and its authorised
Pocket ID client grant while preserving the existing worker scope. Existing
Atlas resource registration does not supply an independent direct route.
Once that binding is supplied, the existing host-local receiver source can
be enrolled under `/srv/codex-remote`, with local identity policy, native
hooks and live authenticated allow/deny acceptance. Until then, do not create
DNS, TLS, OAuth, Access or Termix registrations speculatively. Atlas native
Goal production acceptance also remains pending promotion of source 58542fa0
as an immutable worker adapter release and a real authenticated owner request;
the native 0.178.0 package qualification alone does not activate that code.

20 December — Coordinator service-home handoff. Atlas migration completed
without adapter or daemon restart. `/srv/codex/releases` is physical,
`/srv/codex/current` is relative, all 36 prior releases and hook compatibility
paths remain, and 13 custom units plus four drop-ins are authoritative under
the service home. The four serving PIDs are unchanged; authenticated
`runtime_status` is online and anonymous HTTP returns 401. Source commit
[d2a74896](https://github.com/pipewrk/codex/commit/d2a74896006364af5e6fef3c2ee809ca9745fad5)
aligns unit/hook paths and adds pinned isolated staging. Its immutable
candidate is installed inactive at
`/srv/codex/releases/d2a74896006364af5e6fef3c2ee809ca9745fad5`, with
qualification receipt
`/srv/codex/config/release-evidence/d2a74896006364af5e6fef3c2ee809ca9745fad5.json`.
Coordinator evidence: 113/113 adapter tests, all nine native synthetic smoke
checks, payload SHA-256
`cefad1009f0cca0ac7a367c4d613baf2f2ca75b5a6c1ddac83fcf876783b665a`, and
seven disposable estate-template promotion scenarios passed. Release
`68a52ee0` remains serving. No activation was performed here.

The remaining adapter delivery boundary is shared-template non-root deploy
authority, trusted lifecycle/health hooks, cold-start and actual
rollback/consumer qualification. Coordinate with the estate owner before
overlapping activation; retain current serving release until those existing
release norms qualify the candidate. A new maintenance checkpoint names Codex
release `0.178.0-fb9f6950a0fff1fc-79a3baba57a8`; its post-update receipts and
runtime state were not read back after that checkpoint, as directed. Do not
restart or update Codex during that operation.

Independent Fedora ingress and real Goal acceptance remain open. No approved
direct Fedora OAuth resource/hostname/TLS mapping has been supplied; the
existing Pocket ID resource remains Atlas-bound, and the shared Fedora Access
issuer does not satisfy its bearer audience contract. The next owner action
for Fedora is to approve the exact direct MCP resource URI and hostname/TLS
binding plus its Pocket ID worker-scope client grant. Once provided, enroll
the receiver under `/srv/codex-remote` without disturbing the personal daemon
or creating a second App Server. Resume live authenticated Goal acceptance
only after the qualified d2a74896 adapter candidate is safely promoted and
read back.

20 December — Goal recovery qualification and latest maintenance checkpoint.
Added `native-goal.test.mjs` coverage for paused, blocked and usage-limited
native Goal reactivation on the original thread, initial and post-reattach
usage denial, original owner mismatch, conflicting lifecycle lineage, and
already-active/completed idempotency. Every recovery case asserts no new
thread or turn submission. Commit
[d93eb0f9](https://github.com/pipewrk/codex/commit/d93eb0f910b2dadf5b136a967c1294eb1dfa2d48)
is pushed on `federated-workers`; `npm test` passes 119/119.

The existing `integration/worker-mcp/deploy/stage-release.sh` completed for
that exact commit against the then-current managed Codex 0.178.0 binary. The
owner-private staged receipt is
`~/.local/state/codex-release/worker-stage-d93eb0f910b2dadf5b136a967c1294eb1dfa2d48/qualification.json`;
payload SHA-256 is
`0f4233e55b224289fce8e940fb4754b5fbe875cab22b8948dd6f76798ce2a415`, with
119 passing adapter tests and a passing synthetic Goal lifecycle smoke. It
is not installed under `/srv/codex/releases` and has not been activated.
The live adapter remains `68a52ee0`; the coordinator's d2a74896 candidate
remains installed inactive. No adapter, native daemon, identity, ingress or
service-home state was changed for this qualification.

Before the latest checkpoint, Atlas recorded native release
`0.178.0-fb9f6950a0fff1fc-79a3baba57a8`; coordinator release state for Fedora
also showed `fb9f...`. Atlas and Fedora CLI/App Server reads reported 0.178.0
and running. The new owner-authorised checkpoint names
`0.178.0-adee6e0d03922e50-79a3baba57a8`; no post-update receipt or runtime
readback was performed after that checkpoint, and no Codex restart/update
was performed by this worker.

Remaining work is unchanged: safely promote a candidate only through the
qualified shared-template lifecycle and owner-authorised deploy identity,
complete real authenticated Goal acceptance, and obtain the exact approved
Fedora Pocket ID resource/hostname/TLS binding before independent receiver
enrolment and allow/deny acceptance. Keep the personal Fedora daemon and
native state intact; do not invent an OAuth resource or route.

20 December — Resumed after maintenance release
`0.178.0-adee6e0d03922e50-79a3baba57a8`. Reconciled the release on both
hosts: Atlas and Fedora applied markers name that exact release, and Fedora's
per-release receipt agrees. Atlas `atlas-codex-mcp.service` is active under
the system manager with PID 4181574 and selector `/srv/codex/current` still
resolves to immutable adapter release `68a52ee0`. Fedora's existing
`codex-remote.service` remains active and its managed App Server reports
0.178.0. No adapter or native service was restarted.

Ran the exact candidate checkout's native smoke against the current managed
0.178.0 binary on both Atlas and Fedora; both exited 0 with synthetic
providers. Each exercised owner-hook verification, workspace write,
continuation, direct and bound commission, recipient activity and native Goal
continuation/completion. Both observed an active intermediate Goal and
correlated final completion to retained turn lineage. Atlas accounted 60
Goal tokens; Fedora accounted 120; neither used a token budget, and each had
three synthetic responses totalling 180 raw response tokens. Fedora skipped
optional TaskGraph/Pulse projection because that CLI contract is absent.
These are package fixture results, not live authenticated production Goal
acceptance. The source remains unpromoted; no Fedora receiver or approved
direct Pocket ID endpoint exists.

Re-ran the full adapter suite from `integration/worker-mcp` using its declared
`npm test` entry point: 119/119 passed (0 failed). A root-directory `npm test`
has no corresponding package script and was not treated as suite evidence.

The user-manager query for `atlas-codex-mcp.service` returned inactive because
the serving unit belongs to the system manager. A system-manager readback
confirmed it active; the unit was not changed. The remaining actions are
unchanged: use the trusted shared release lifecycle and authorised deploy
identity for adapter promotion and consumer/rollback qualification, then
perform authenticated live Goal acceptance; obtain the owner-approved Fedora
Pocket ID resource URI/hostname/TLS binding and client grant before local
receiver enrolment and allow/deny acceptance. Do not reuse the Atlas endpoint,
the Fedora Access issuer or private credentials across hosts.

## 20 December deployment and remaining Fedora enrollment

Pushed adapter source `2771da33f25bbbdaf3efbb82064921d87395ab5a` on
`federated-workers`. Its isolated stage against the current Atlas native
0.178.0 binary passed 126/126 adapter tests and the native Goal smoke. Payload
SHA-256 is
`53429b20b05af46b5164eab39c6e725a7ba1ed9115d84a6bdfb2ee02577fd481`;
native binary SHA-256 is
`b1aa074ea8f77a6851455437270d59072f7005168123d7d9b2dcc99433a98978`.

Installed the pinned shared release helper, `codex-release` publisher account,
fixed hooks, sudoers allowlist and one-shot systemd template without changing
the live selector. The first real promotion of `2fab01c7` failed its immediate
external health check and returned the selector to `68a52ee0`; after rollback,
all four adapter/session units were active and metadata/anonymous challenge
readback passed. The revised `2771da33` health hook waits briefly for route
readiness and emits final status. The same estate template then reported
`Activated and verified 2771da33`. Live readback: `current` is 2771da33,
`previous` is 68a52ee0, installed package digest matches the immutable
receipt, all four services are active, metadata returns 200, and anonymous
`/mcp` returns 401. Native App Server was not restarted. Authenticated
connector runtime readback reports online, version 0.178.0, host atlas. Its
cached tool catalogue still omits `nativeGoal` and host selection, so a real
authenticated commissioning through the new schema is not yet evidenced.

Strict host-key SSH through the existing `fedora` alias is available to
`jasonjn`; direct use of Fedora's Tailscale IP correctly failed because that
IP has no known strict host key, and was not bypassed. Fedora's
`codex-remote.service` remains active with App Server 0.178.0. Inspection
found no installed worker receiver or separately registered MCP ingress; its
existing `fedora-codex-member` unit files in this repository are a private
Atlas-to-Fedora transport candidate, not a direct client ingress. The shared
resource `https://codex.realtasia.sg/mcp` still terminates on Atlas. Minimum
owner action before Fedora enrollment: choose and approve Fedora's direct MCP
resource URI/FQDN and TLS ingress binding, and grant the existing MCP client
the corresponding Pocket ID resource permission. Then the worker can install
the host-local ingress and member broker against `/srv/codex-remote`, its own
root-owned policy, local receipts and existing App Server. Do not reuse Atlas'
endpoint, Fedora Access issuer or credentials. No Fedora service or host
configuration was changed in this turn.
