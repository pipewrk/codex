# Current federation implementation and evidence

28 December 2026. Dated entries preserve their original observations. This inventory is distinct from
the [architecture](federated-workers.md), [proposed convergence ADR](../.taskgraph/decisions/ADR-001-pulsegraph-convergence.md)
and historical [findings register](federated-workers-remediation.md).

## Latest native delivery and federation status

The Atlas native ChatGPT adapter release
`155985ca32538f75ee8580eb5bbc8214001623d9` is deployed. The public
read/send/receipt tools were refreshed and exercised. One neutral LOCALES
message received its correlated acknowledgement; identical replay reused the
durable receipt. The [delivery task](../.taskgraph/tasks/native-chatgpt-delivery.md)
retains exact evidence and the separate Chris/Communications/mail acceptance.

The [federated account adapter](federated-account-access.md) is a source
candidate awaiting review and publication. Repository availability follows
canonical estate authority and actual Unix access. Account authorisation is
renewable across accepted work sessions. The
[owning task](../.taskgraph/tasks/federated-account-access.md) records tests,
read-only account observations and the remaining deployment acceptance.

## Verified baseline, 20 December

20 December 2026 resume after Codex maintenance release
`0.178.0-5a8efac068fa7fef-79a3baba57a8`:

| Item | Evidence |
| --- | --- |
| Last verified native distribution | Atlas and Fedora applied receipts both name `0.178.0-adee6e0d03922e50-79a3baba57a8`. Fedora's exact per-release JSON receipt agrees. Atlas ingress and Fedora `codex-remote.service` are active; Fedora's managed App Server reports 0.178.0. The current managed binaries on both hosts passed the synthetic native smoke below. |
| Worker adapter | Atlas `atlas-codex-mcp.service` is active on immutable release `2771da33f25bbbdaf3efbb82064921d87395ab5a`; `/srv/codex/previous` is `68a52ee04c2804096469a31256c1f2f260a24fa3`. The shared estate publisher and health hooks are installed. Fedora's existing `codex-remote.service` remains its independent native App Server; no Fedora worker MCP receiver or ingress is enrolled. |
| Candidate qualification | Source 2771da33: 126/126 adapter tests pass. Installed native 0.178.0 synthetic-provider smoke exits 0 on Atlas and Fedora, including native Goal continuation/completion. Fedora skips TaskGraph/Pulse projection because its CLI contract is not installed. No real inference used. |
| Production readback | Authenticated runtime status reports Atlas online on 0.178.0. The currently exposed ChatGPT connector catalogue still omits `nativeGoal` and explicit host selection, so direct Goal commissioning and Fedora consumer acceptance have not been exercised through that stale client schema. |
| Evidence publication | Journal/export/import fixtures pass; production exporter at release returned no opted-in records. Coordinator release evidence in Pulse is not an automatically published worker attempt. |

The 2771da33 Goal supervision, delegated Goal propagation and release
publisher are deployed on Atlas. The independent host registry/receiver code
is available in the source, but Fedora still has no separately registered
worker MCP ingress or client resource.

The first publisher attempt at 2fab01c7 exercised the real estate lifecycle
but its immediate health probe failed after restart. The shared template
restored the prior `68a52ee0` pointer; subsequent old-release health and all
four units read active. The 2771da33 health hook now gives existing routes a
brief readiness window and reports final status. The retry promoted through
the same template and verified the new pointer, 200 resource metadata and
anonymous 401 MCP challenge. Its qualification receipt records payload SHA-256
`53429b20b05af46b5164eab39c6e725a7ba1ed9115d84a6bdfb2ee02577fd481`, which
matches installed bytes. The managed native binary hash remains unchanged.

## Native package requalification — 20 December 2026

After maintenance release `0.178.0-adee6e0d03922e50-79a3baba57a8`, Atlas
and Fedora applied markers both read that exact release; Fedora's per-release
receipt agrees. The installed managed 0.178.0 binaries on both hosts passed
`integration/tests/member-work-native-smoke.mjs` against synthetic providers.
Both completed owner-hook verification, native workspace write, same-thread
continuation, direct and bound commissioning, recipient activity and native
Goal completion. The Goal was observed active before completion, the native
completion tool was called, and final readback correlated the completion turn
to retained lineage. Atlas accounted 60 Goal tokens and Fedora 120; each
reported no token budget and three synthetic responses totalling 180 raw
response tokens. Fedora skipped optional TaskGraph/Pulse projection because
that CLI contract is not installed there. The Fedora daemon remained active
after the smoke.

This qualifies native package compatibility only. Atlas still serves adapter
release `68a52ee0` (system unit active, main PID 4181574 at readback); the
`58542fa0` Goal lifecycle is not installed there. Fedora still has no worker
receiver or Pocket ID client endpoint. No production Goal request, adapter
promotion, identity/ingress configuration, or service restart occurred.

The coordinator's service-home migration changed the Atlas selector to
`/srv/codex/current -> releases/68a52ee04c2804096469a31256c1f2f260a24fa3`.
Systemd now names `/srv/codex/current` as its working directory. The four
ingress/member/session-runner units remained active with their prior PIDs
after the path change; this worker did not alter the units or selector.

## Capability and evidence matrix

| Capability | Implemented / qualified | Limit |
| --- | --- | --- |
| Standalone commission | Owner-native project, review or explicit implementation, idempotent durable receipt. | Actual original MCP dogfood was review mode, not engineering delivery. |
| Independent sessions | Named recipient, one independently accepted brief, durable jobs, original recipient pin and recovery. | Real Jason-to-Chris/Ashwin acceptance and capacity-aware placement remain unverified; no automatic account substitution. |
| Project mapping | Canonical `taskgraph:<id>` resolves to the receiving member's own registered project. | Live own-account resolution; independent recipient catalogue proved with fixtures, not actual colleague acceptance. |
| Real implementation | Native coordinator commissioned Luna under the existing owner on Atlas; worker changed receipt-store code and tests, continued and received steering. | Own-account native App Server assignment, not a cross-member MCP acceptance. Coordinator independently verified and deployed the patch. |
| Continuation and recovery | Retained native owner/project/mode/thread, distinct turns, paginated cold history and exact clientTurnId recovery. Stable kernel per-request locks, interrupted receipt correlation. | Lost thread creation without conclusive ID stays unresolved. Native admission/rollback and other lifecycle variants need wider qualification. |
| Context | Actual host/member/root/mode, observed tool paths, instruction references and delivery guidance in worker brief. | Broker PATH is not proof of native sandbox availability. Context is not a permission grant. |
| Observe/intervene | Owner history and exact-turn steer verified against live worker; delegated activity/steer and event windows qualified with installed binary and synthetic recipient. | Native event windows bounded, no continuous HTTP stream; no actual independent colleague delivery. |
| Pulse evidence | Optional task revision binding, consented delegated and standalone journal, existing import cursor, source-qualified metadata. | Standalone terminal status published only after observation; unattended lifecycle hook path not implemented. Human acceptance remains separate. |

## Release evidence and actual contributions

| Revision | Delivered change |
| --- | --- |
| [2933b24f](https://github.com/pipewrk/codex/commit/2933b24f6d41e6452f10a31e80ea4a33d3060be6) | Durable accepted sessions/jobs, optional graph claims and publication; 57 tests. |
| [7ebf41b0](https://github.com/pipewrk/codex/commit/7ebf41b02de07ca53dbe05649ff62476aa98617d) | Explicit implementation mode, executor attribution and cold retained-turn readback; 62 tests. |
| [856a9dda](https://github.com/pipewrk/codex/commit/856a9ddae7958f4672be7da3e5185b15ce0ab2b1) | Recipient project mapping and actual disposable workspace file change; 63 tests. |
| [3fa11715](https://github.com/pipewrk/codex/commit/3fa117152655d4fa56e0402daa6533f33570960a) | Same-thread follow-up and execution counts; 66 tests. |
| [52b2092b](https://github.com/pipewrk/codex/commit/52b2092b328f41f8c615327c2e6ce8f3d1dc3002) | Host-grounded context, owner activity and steer; 70 tests. |
| [fe946d4d](https://github.com/pipewrk/codex/commit/fe946d4dfeb81b303aeafee20c8ba5935ad7355a) | Luna's actual receipt recovery implementation, descriptor-held locks, interrupted candidates, tool inventory; 77 tests. |
| [f2cd70ba](https://github.com/pipewrk/codex/commit/f2cd70bad5948a9a7435c84dcc5e8b97d956a758) | Recipient-bound activity/steer relay and synthetic native session verification; 80 tests. |
| [5b8d0e0d](https://github.com/pipewrk/codex/commit/5b8d0e0df7ed9d0b4b3be0d931f02c3f596837ce) | Native active-event windows and optional standalone publication; 84 tests. |

These are release observations, not blanket acceptance of original PA-01–11.
Test-only native providers establish behaviour and side effects, not real
subscription/account eligibility. Keep original audit baselines and results
in Git history. A native completed turn is not engineering acceptance.

## Native fork and extraction

The 5b8d0e0d source comparison against the release tag changes 150 paths,
including 19 native paths under `codex-rs` (3,127 additions, 264 deletions).
The older upstream/main is not the release-matched baseline. The stock versus
extended matrix and final patch disposition are not yet qualified. Native
account ownership/admission, lifecycle, plugin-home fixes, typed Rust proof,
tests and lockfile are candidates for stock equivalence and upstream review.
The production member/session adapter is JavaScript; the typed estate-read
client is a read-only proof, not the current transport. Historical
`commission.mjs` and `workforce-binding.mjs` remain candidate/test callers.

## Work ahead

The [repository-native task graph](../.taskgraph/project.json) is the
remaining-work authority. The active proposal is to cross-examine the
existing PulseGraph host and upstream runtime boundary before extending the
provider-specific integration further. In parallel retain safe native
receipt reconciliation, real independent acceptance, stock compatibility and
release qualification. Packaging is an outcome of that comparison, not a
reason to preselect a second permanent worker MCP or runtime.

See [cross-examination](federated-workers-convergence.md) for the exact
ownership, candidate code seams and joint evidence. No new runtime or
deployment was introduced by the documentation reconciliation.


## Native hook qualification — 20 December

A repository-side qualification slice now proves actual native Stop hook
delivery on the installed 0.178.0 binary using a disposable native home and
synthetic provider. Native hook trust is obtained through its normal config
API. The durable, metadata-only hint wakes original-turn reconciliation; a
separate real TaskGraph/Git binding is qualified through the existing
standalone journal, exporter and Pulse CAS projector using a disposable
receiver. Native execution also completes with an invalid capture sink.
The updated integration suite has 86 passing tests. This is source and
native fixture evidence, not a new production release. The deployed adapter
and importer remain at 5b8d0e0d. The fixture does not enable production hooks,
perform real colleague inference, publish a synthetic attempt to Pulse or
supply an unattended production receiver. The joint convergence task owns
the shared receiving port rather than a second Codex-specific service.


## Member-local hooks — deployed 20 December

The adapter is now [721b6000](https://github.com/pipewrk/codex/commit/721b6000f1787d5c3a7c0c8d6990112f16b16db6).
The existing Atlas member broker owns event-driven receipt reconciliation.
The owner's native Stop and Interrupt declarations are installed, enabled and
trusted against the immutable release. Only direct commissioned threads are
tracked, and only the enrolled Atlas owner has been configured; no other
member's native hook configuration has changed. No additional daemon, native
App Server restart, Pulse importer cutover or shared runtime integration.

88/88 integration tests pass. Installed native synthetic-provider smoke
proves automatic terminal observation before the result call, durable
restart replay and fail-open capture. Production verification used an actual
authenticated, bounded read-only commission under the owner's existing native
account: request b6e15b92-01e1-4ee9-a738-5a92d3a3165b. The actual Stop hook
and independent native-history verification recorded the original completed
turn before the authenticated result request. Capture to verified readback
was 893 ms; one successful command, zero file changes, needs_review. This
is a real owner-native journey, not independent colleague acceptance.
Interrupt trust and projection are qualified; a real interrupted turn has
not been tested. All six checked services were active; anonymous MCP 401,
malformed recovery 400, and the existing exporter remained readable.

The member-local observer retries a bounded window and replays durable
unresolved hints on restart/new wakeup; it does not promise complete
unattended recovery for every failure. Shared Pulse evidence forwarding,
cross-member hook enrolment, upstream integration and continuous streaming
remain distinct work. The Fedora importer remains on 5b8d0e0d.


## Assignment intent and native host execution

Owner direction: review and implementation are instructions, not permission
gates. The worker uses the real checkout and host tooling as its enrolled
native Unix identity. The adapter no longer derives sandbox restrictions
from executionMode, and a same-thread continuation can change intent.
The default native profile for new work is :danger-full-access for both
direct and recipient-accepted work. Explicit read-only briefs must still
be honoured; native managed policy, OS identity and assignment authority
are not bypassed. The receipt records actual selected native profile.
Historical in-flight/pending receipts are preserved; no mutation of active
turn permissions or uncertain replay. Existing binaries qualified with
the isolated native fixture, including review, delegated engineering,
same-thread continuation and automatic hook observations. No model or
account switch.
