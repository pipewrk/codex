# Federated workers — remediation checklist

Baseline: [original audit](federated-workers-audit.md), revision b680e3cb, 17 December 2026.

Work in small batches. Preserve the baseline. Mark an item complete only with a specific commit and relevant passing acceptance evidence; distinguish source fixes, fixture tests, qualification, deployment and live verification. Do not infer that an item is fixed because a related test passes. Retain the rolling release process. Prioritise the production commissioning journey and its actual authority and lifecycle acceptance; retain the open findings below. No account sharing, quota pooling or fallback across denied identities.

## 20 December reconciliation

Use the [current evidence matrix](federated-workers-current.md) to distinguish
deployed remedies from remaining full-scope acceptance. F01/C01/C04 now have
actual deployed accepted-session authority, recipient pinning and synthetic
recipient-native delivery evidence; real independent member acceptance is
still missing. F04/C02/C03 have durable request/turn correlation, native
history reconciliation, kernel-lock and interrupted-save tests; lost thread
creation without conclusive correlation remains unresolved. F11/D04 have
successful authenticated discovery/readback for the deployed resource and
30 operations, but latest added argument discovery and the full canonical
external route remain separate checks. F15/D05 has installed-binary and
adapter release evidence; full native rolling restart/independent member
journey is not yet qualified. F05/D01 and the stock compatibility and portable
adapter findings remain open. Do not close a full historical finding merely
because a narrower implementation is working.

The tracked native graph now includes cross-examination with PulseGraph and
a runtime evidence producer slice; these reuse existing ownership rather
than imply more authority gates. See the [proposed ADR](../.taskgraph/decisions/ADR-001-pulsegraph-convergence.md)
and [joint packet](federated-workers-convergence.md).

## Findings register

- [ ] F01 Critical — Production assignment authority is not integrated.
- [ ] F02 High — Account-aware recovery is incomplete.
- [ ] F03 High — Ordinary-use admission is narrower than its name suggests.
- [ ] F04 High — Durable commissioning receipts are unproven.
- [ ] F05 High — Rolling updates have an admission race.
- [x] F06 Medium — MCP error semantics are inconsistent.
- [x] F07 Medium — Usage reporting loses uncertainty.
- [x] F08 Medium — Packaging relies on an ambient dependency.
- [ ] F09 Medium — Release evidence is incomplete.

- [x] F10 High — Inherited promotion lock prevents subsequent member updates.
- [ ] F11 High — Canonical MCP discovery fails from the tested estate and public DNS path.
- [ ] F12 Medium — Origin validation missing at the MCP transport boundary.
- [ ] F13 Medium — Identity and authorisation contracts are conflated.
- [ ] F14 Medium — Ingress failure handling and cancellation are incomplete.
- [ ] F15 High — Tests omit the deployed composition and rolling restart.

Second-pass evidence: [implementation audit pass 2](federated-workers-audit-pass-2.md).

## P — Governance boundary

See [runtime and governance boundary](federated-workers-governance.md). Track
this architectural separation alongside commissioning and native lifecycle work.

- [x] P01 — Inventory decisions and establish native enforcement versus editable policy contract.
- [ ] P02 — Independent feature-policy publication, strict native compatibility, immutable binary evidence and rollback.
- [ ] P03 — Move operational knobs into validated deployment policy; use existing native config/requirements for model, reasoning, approval and agent roles.
- [x] P04 — Derive deployment identity and enrolment from existing canonical authority; preserve exact token verification and native permissions.
- [ ] P05 — Bind effective policy revision to execution/assignment receipts and qualify reload, invalid-policy handling and safe rolling activation.
- [ ] P06 — Separate native build and integration/policy qualification inputs; prove policy-only edits cannot trigger Cargo or replace a qualified binary.

## A — Consolidate native RPC clients and correct response contracts

- [x] A01 — Reproduce and fix inconsistent initial/replayed commissioning errors (F06).
- [x] A02 — Preserve unknown spend-control state rather than report allowed (F07).
- [x] A03 — Declare and lock explicit transport dependencies; verify clean install (F08).
- [ ] A04 — Consolidate duplicated WebSocket/JSON-RPC clients across commissioning, usage observation, worker discovery and rolling maintenance.
- [ ] A05 — Explicit output schemas, consistent errors and bounded request lifetimes.
- [ ] A06 — Native capability negotiation; remove hardcoded model selection from portable core.
- [ ] A07 — Include all MCP integration tests in release evidence (F09).

- [ ] A08 — Enforce Origin policy and qualify the proxy/SDK boundary (F12).
- [ ] A09 — Separate identity, membership and entitlement semantics; canonical enrolment mapping (F13).
- [ ] A10 — Bound ingress operations, propagate cancellation and correlate sanitised failure classes (F14).

## B — Audit ownership across every lifecycle operation

- [ ] B01 — Root thread creation: preserve existing qualification through public App Server.
- [ ] B02 — Child worker creation: verify owner inheritance.
- [ ] B03 — Guardian policy publication: verify account-domain isolation.
- [ ] B04 — Warm resume: verify retained ownership through public App Server.
- [ ] B05 — Cold resume: complete qualification.
- [ ] B06 — Persisted fork: consistent creator validation.
- [ ] B07 — Daemon restoration: integrate ownership-aware recovery.
- [ ] B08 — Paginated revert: integrate ownership-aware recovery.
- [ ] B09 — Converge duplicated lifecycle policy at a common native boundary (F02).
- [ ] B10 — Evaluate all relevant native admission paths; retain provider policy and reject unauthorised operations (F03).

## C — Qualify durable receipts, concurrency and crash recovery

- [ ] C01 — Compose verified principal, canonical assignment authority and native execution (F01).
- [ ] C02 — Use durable canonical authority for attempt claims and receipts; prove concurrent duplicate prevention (F04).
- [ ] C03 — Qualify crash recovery and uncertain submission reconciliation without automatic replay.
- [ ] C04 — Verify revocation, subject isolation, project authority and native execution scope through public interfaces.

## D — Close rolling-update admission races

- [ ] D01 — Establish a native admission fence or equivalent supported maintenance boundary before promotion (F05).
- [ ] D02 — Verify active-work deferral, restart recovery and independent deployment receipts.

- [x] D03 — Close inherited promotion lock descriptors and safely recover the affected member; prove two successive releases (F10).
- [ ] D04 — Reconcile canonical DNS/TLS and verify external discovery and authenticated acceptance (F11).
- [ ] D05 — Qualify the complete deployed broker composition and rolling restart; require evidence in receipts (F15).

- [x] D06 — Consolidate system CLI and native daemon distribution under one qualified estate release authority; verify launchers and running processes on each enrolled host.

## E — Establish compatibility against unmodified Codex

- [ ] E01 — Qualify documented native RPC against stock Codex.
- [ ] E02 — Distinguish stock-compatible functionality from optional qualified extensions; document gaps.
- [ ] E03 — Rerun applicable regression and lifecycle suites; complete line-by-line review of remaining changed files.

## F — Extract portable components and prepare plugin packaging

- [ ] F01a — Separate portable orchestration and reusable typed native client from estate identity, authority and deployment.
- [ ] F02a — Prepare plugin packaging only after the preceding correctness and compatibility work.
- [ ] F03a — Qualify end-to-end authenticated consumer acceptance and document supported deployment.

## Progress log

- 2026-12-17 — Baseline preserved. 0/9 findings closed; all remediation items remain open. Prior audit: MCP 13/13, release contracts 3/3, diff integrity passed, two reproduced defects. No new tests or production changes in this documentation step.

- 2026-12-17 — Second pass at b5adc0a8: six additional findings and six remediation items. 0/15 findings closed. Confirmed live member promotion lock retention and canonical TLS failure; 15 MCP tests, 3 release contracts, 5 drain/probe tests and 4 usage tests passed. No production changes. Prioritise D03/F10 as an existing live regression.

- 2026-12-17 — D03 source fix db19a215 observed and regression fixture passed. Existing inherited lock observed released; live successive-release evidence remains required. Canonical Atlas system CLI promotion and fail-closed automatic source selection implemented; deployment readback pending.

- 2026-12-17 — D03/F10 and D06 live acceptance. The lock correction is db19a215; distribution consolidation is d66b60d9. Two distinct release cycles succeeded at 16:14:39 and 16:19:43 SGT (1f58261dfce1b8d7 and f4d4b913e37fe68e), followed by successful reconciliation at 16:31:20. Chris's lock was available. All three applied receipts matched f4d4b913e37fe68e; all three native daemon version queries returned running 0.178.0. Atlas's normal CLI resolves to the qualified shared distribution, Fedora's to its managed shared CLI. D01/D02/D05 remain open; this does not prove an atomic admission fence or full restart integration.
- 2026-12-17 — A01/F06, A02/F07 and A03 source acceptance at 37235061. Initial/replayed denied and uncertain receipts now retain error semantics; malformed accepted receipts fail closed. Usage preserves independent ordinary and spend-control observations; unknown spend-control does not authorise commissioning. Explicit ws@8.23.3 pinned and ESM imports use the package dependency. Clean isolated npm ci installed 96 packages, local ws resolution verified, all 17 MCP tests passed; release contracts and lock regression passed. The native qualification script now installs locked dependencies and runs the full MCP suite. F08 remains open until the deployed read-only broker uses the new package; A07 remains open until receipt coverage is integrated. No commissioning capability exposed or live inference submitted. New native qualification and broker deployment acceptance are not claimed here.

- 2026-12-17 — Governance prerequisite established in federated-workers-governance.md. Independent feature-policy publication implemented in the existing release controller. Three policy contract tests and release-contract suite passed. A changed feature value was validated against the already-qualified 9d4a2b15440ae233 binary in isolated native homes, producing a distinct policy receipt bound to the unchanged native qualification. No Cargo invocation or live feature mutation in the compatibility test. P02 remains open pending full publication, rolling activation and rollback acceptance; P03–P06 remain open. Resume the original remediation sequence after governance separation.

- 2026-12-17 — P02/P03 implementation batch: equivalent-policy reconciliation, completed activation journal retention for rollback, external native shutdown grace and validated operational deadlines; candidate commissioning inherits native model/reasoning. 18 MCP tests, four governance tests, and existing release contracts passed. Full live policy change/rollback and deployment of the revised broker remain required; P02/P03 remain open until acceptance evidence is recorded.

- 2026-12-17 — P04 and F08 live acceptance at 83e80c45. Pocket ID API readback confirmed the registered Codex resource, RS256, the exact user-delegated scope for both existing CIMD clients, no machine grants or blanket CIMD access, and both current workforce members. Their existing Unix name/UID bindings were verified and projected into a single root-owned identity document at /etc/atlas-codex/identity.json (policy digest 853501b2038fa7a4d38f78ccd77c6a78639379584f1d21b2b85d066f9c593558). Both brokers and ingress restarted successfully against the committed immutable release; clean npm ci installed locked dependencies, all 23 MCP tests passed, both individual OS identities read and matched the deployed policy, loopback discovery returned the correct resource and anonymous calls returned 401. A fresh actual authenticated Codex Atlas runtime_status invocation succeeded. No native daemon restart, new grants, credential access or inference. Projection reconciliation is explicit administrative deployment, not automated SCIM. Independent authenticated acceptance by the other member remains D04/D05 work; F13/A09 identity semantics remain open.
- 2026-12-17 — P05 source acceptance at 83e80c45. Candidate commissioning grants and receipts bind assignment and policy revisions; the trusted resolver must attest matching effective policy and binding before native effects. Synthetic policy change during execution blocks turn submission; legacy accepted receipts without provenance require reconciliation. P05 remains open until actual canonical authority, effective native attestation and safe rolling/reload acceptance exist. The deployed catalogue remains read-only. P02/P03 live policy-change acceptance and P06 build separation remain open.

- 2026-12-17 — Separate runtime health, own account usage and explicitly authorised estate deployment inventory. Source acceptance: 26 MCP tests and existing release contracts passed. Native usage is independently observed, never inferred from runtime health; no cross-account usage collection. Inventory is timestamped release-controller verification, not live provider state. F13/A09 partially addressed; live deployment evidence to follow.

- 2026-12-17 — b667c119 deployed and verified at 18:20 SGT. Clean locked install, 26/26 MCP tests passed; all three read-only MCP services active, anonymous request denied with 401. Actual authenticated runtime_status invocation returned only runtime connectivity, native version 0.178.0, Linux and verified process uptime. Own account_usage and estate_runtimes read paths passed live local readback; inventory initialised from the successful 18:16:22 release verification with all three managed targets converged. Existing release controller now publishes future inventory observations; automatic refresh acceptance remains outstanding. New tool discovery requires client catalogue refresh; authenticated calls to the two new names not yet verified. Only the requesting estate owner has explicit inventory authority; no provider usage from another member is collected. estate_usage not exposed. F13/A09 remain open pending broader authority and identity semantics acceptance. Native runtime sessions were not restarted by this broker deployment.

- 2026-12-17 — C01/C04/P05 native project-context qualification in the canonical estate repository, commit 44d1df1 (https://github.com/realtasia/atlas-estate/commit/44d1df1). Editable placement policy maps project/resource/host/root/native permission profile/operations; existing TaskGraph assignment admission is intersected with an exact current native authority binding, and resulting context retains assignment/native/policy revisions. 21 synthetic authority/lease/policy tests passed. Actual native 0.178.0 command execution via the registered executor passed with the resolved project directory, protected out-of-project fixture read denied, and revocation stopped the executor. Previous 64-task fixture limit caused EAGAIN; bounded 256-task/768 MiB isolated fixture passed. No production grants or native daemon changes. C01/C04/P05 remain open for actual production authority adapters, durable receipts, scoped executor provisioning/enforcement and live authorised commissioning. Do not treat this fixture as production permission or enable arbitrary host shell access.

- 2026-12-17 — Native-first P03/P05/C02/C03 qualification: introduced internal versioned native feature-config adapter and isolated installed-binary qualification. Six acceptance checks passed: batch writes and stale-version rejection, pre-write managed-feature conflict rejection, versioned rollback without runtime restart, persisted paused goal, persisted unloaded-thread queue and correlation ID across restart, and queue withdrawal. Repeating the same clientUserMessageId produced two distinct queue entries: native correlation is not atomic idempotency. Do not replace the canonical assignment claim or automatically retry. Native queue/active-goal dispatch must qualify existing admission and revocation guarantees before production adoption. Existing release path retained; live effective-thread reload, dispatch admission and production composition remain open. No Rust source changes or real provider requests.

- 2026-12-17 — A04 upstream client proof. Added a thin Linux read-only example using codex-app-server-remote-client and native protocol types, no new Cargo dependencies. Compiled against matching pinned Rust tree under existing qualification lock. Actual owner-runtime health and four isolated native-server checks passed (typed multi-root project read, health, sanitised failure, mutation rejection). Initial build needed 4m08s for a distinct feature graph; cached example rebuild 6.89s. First socket validation incorrectly rejected native rendezvous symlinks; corrected with native shared-directory helper, private socket ownership and expected-home handshake. Full native alias verification, production packaging, externalised deadlines and transport replacement remain outstanding. No daemon restart or real inference. A04 remains open; do not count this as deployed transport migration.
