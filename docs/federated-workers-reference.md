# Native Codex contracts and qualification evidence

Current implementation status: [20 December inventory](federated-workers-current.md).
Earlier research, policy and qualification entries retain their original date
and scope. The [convergence proposal](federated-workers-convergence.md) is
separate from those accepted native invariants.

[Back to the implementation plan](federated-workers.md)

Source review: 16 December 2026. The installed baseline was 0.178.0 (`1009efd55b938f3e7c7e04d2ca19e4e54b2d389d`). Earlier findings refer to 0.177.4 (`50c90d2e9294930c2a5ee77eb106498f1e2a096e`) and the 0.175.0 fixture baseline (`e238de1bcd1053af0d24da373a37391f5dd4df63`). The original development checkout was `fe8f9448813cdac15889a14285ddbdc0871bb65f`. Source links deliberately identify the revision inspected.

This is the technical reference for implementation and regression testing. The [plan](federated-workers.md) defines the target and delivery sequence; the [release guide](../integration/README.md) describes the running deployment process.

## Qualification history

### 0.178.0 native smoke — 16 December 2026

The released binary passed the [combined native runtime and delegated-shell fixture](../integration/tests/native-runtime-smoke.mjs): two provider-scoped threads, observed overlapping requests, transcript readback, a delegated shell read returned only to the assigned provider, and synthetic grant revocation that stopped the executor. The previous watcher/transport failure did not recur. This test uses a disposable credential-free home and a synthetic assignment lease; it does not prove two real account contexts or production authorisation.

The initial Core patch was compiled with Rust 1.99.1. The upstream V8 wrapper is materialised from its pinned Git tree with the upstream checksum-verified prebuilt archive and bindings. The disposable build checkout normalises local workspace package versions from 0.0.0 to 0.178.0; all 1,349 external dependency versions, sources and checksums match the release lockfile. At the time of that initial baseline, the live package remained unchanged.


### Subsequent qualification — 16 December

| Time (SGT) | Evidence |
| --- | --- |
| 09:38 | Two real ChatGPT users completed overlapping native turns under distinct policy controllers (one ThreadManager, gpt-6-luna). |
| 10:10 | Decoded compressed-request regression passed; native request identity and creator metadata matched. |
| 10:39 | Real secondary-account legacy fork and unloaded resume completed; incorrect-account resume rejected; in-memory native store. |
| 11:00 | Corrected disk-backed legacy regression passed. |
| 11:10 | Package smoke failed because the overlap timer included App Server setup. |
| 11:15 | Corrected harness passed all six smoke checks on the already-built 5d0c17a0 package; publication requested. |

At that earlier qualification snapshot, both hosts ran the lifecycle package from 5d0c17a0. The subsequent candidate d01fa5a8 passed real account-context dispatch at 11:17 and the expanded disk-backed regression (including paginated resume and prepared fork) at 11:25:47. Its package build stopped after testing because the active shell script was changed in place. Qualification of 0ff79848 began at 11:25:53; the owner resolver and plugin-home changes remain unqualified at the audit snapshot. No production external account selection or cross-account board membership has been qualified. See the [native interface review](federated-workers-interfaces.md) for MCP adapters and the estate boundary.

### What the earlier experiments established

| Experiment | Outcome | What it establishes |
| --- | --- | --- |
| Two concurrent mock inference providers on 0.175.0 | Passed | Native thread-specific provider selection, concurrent turns and shared transcript access |
| Native executor registration and selection | Passed | The thread can select a registered execution environment; the synthetic lease can be revoked |
| Assignment and caller-authority tests | 30 passed | The prototype handles tested admission and denial cases; it is not production authorisation |
| Two processes under an authorised Unix identity | Passed | A disposable QA artefact can be handed off while an unassigned location remains inaccessible |
| Delegated native shell command on the earlier release | Failed; 0.178.0 smoke subsequently passed | Historical transport/watcher failure, not the current shell acceptance result |
| Two real authenticated accounts in one daemon (initial baseline) | Not implemented at that stage | Later real Core inference passed; full production RPC remains open |
| Cold resume, independent token refresh and cross-account worker handoff | Not verified | Required lifecycle and isolation tests remain |

The earlier experiments used disposable environments and did not modify the production daemon's authentication. A successful environment registration is not a successful shell action. The mock-provider experiment is not evidence that two ChatGPT identities can perform inference concurrently.

## Native implementation seams

These findings establish the native contracts available to the integration. They are source observations, not claims of completed federation.

### Identity and credential ownership

| Native source (0.177.4) | What it already provides |
| --- | --- |
| [AccountSession](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/src/protocol/v2/account.rs) | Session ID, user ID, selected workspace account ID and workspace metadata |
| [AuthManager](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/login/src/auth/manager.rs) | Credential storage, refresh locking, authentication generations and AuthOwner |
| [RuntimeAuthManager and bindings](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/runtime-agent-instance/src/manager.rs) | Credential-bound runtime registrations; bind reuses a registration for the same credential source or creates a separate one |
| [ProviderAuthContext](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/model-provider/src/auth.rs) | Credentials and runtime auth published together; account-bound HTTP factory/pool and runtime selector validation |
| [Workload identity](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/workload-identity/README.md) | Native assertion exchange, short-lived tokens, file or SPIFFE JWT-SVID acquisition |

Runtime agent instances identify a registered harness and its actor; they are not another login or a replacement for independent personal account authentication. The feature is configurable and supports dual-header and assertion-only modes. Workload identity is already implemented for appropriately configured provider federation; it is not a mechanism to combine personal subscription allowances.

The installed 0.178.0 release now contains [saved-account management](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/login/src/auth/manager/saved_accounts.rs), including inactive credential refresh and native add-account login. It registers accountSession/add, list and switch. However, the feature is under development and disabled by default; the switch validator still accepts only the active managed session. Reuse the native persistence and refresh contracts where suitable, without weakening account policy or assuming the UI switcher is complete. See the release delta below for the exact limitations.

### Release 0.178.0 delta

The 16 December source pass compared the installed 0.178.0 release (1009efd55b938f3e7c7e04d2ca19e4e54b2d389d) with 0.177.4 and inspected upstream HEAD at 709e721fb1c718dc7c5d126693015fa08b3497b7. The release diff spans 1,569 files in the Rust workspace. The findings below cover the relevant account, thread, extension and recovery paths, not every changed file.

| Native change | Consequence for federation |
| --- | --- |
| [Saved accounts](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/login/src/auth/manager/saved_accounts.rs) and [saved sessions](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/login/src/auth/storage/saved_sessions.rs) | Native persisted grants, opaque session IDs, conditional writes, refresh locking and an inactive-credential refresh helper. No separate credential vault or account registry is needed merely to enumerate saved logins. |
| [Account session registration](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server-protocol/src/protocol/common.rs) | Add/list/switch are registered experimental RPCs; the installed binary's generated schema contains accountSession/add. |
| [Account switching processor](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/src/request_processors/account_processor/workspace_switching.rs) and [login validator](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/login/src/auth/manager/workspace_switching.rs) | Adding an account need not pause current work or replace the active login. Switching is still restricted to the active session, pauses admission and unloads threads. The advertised supportsChatgptAccountSwitching value remains false. |
| [Saved-account eligibility policy](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/src/request_processors/account_processor/account_switching_policy.rs) | Existing workspace eligibility and membership constraints govern native account enrolment. Preserve these constraints, rather than treat ownership of a login as permission to bypass provider restrictions. |
| [Stock extension composition](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/src/extensions.rs) | Built-in Rust registry construction, not a discovered runtime-loaded external Rust extension mechanism. Public embedding contracts are not automatically injectable into the stock binary. |
| [Core ThreadManager](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/core/src/thread_manager.rs) | Explicit AuthManager on resume and credential-specific runtime selection remain. Root start and ordinary fork still select the shared default. New fixed dynamic-tool policy is restricted to fresh ephemeral threads, not persistent federated workers. |
| [Agent turn metadata](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server-protocol/schema/typescript/v2/ThreadTurnAgentActivity.ts) | Native lifecycle, collaboration, participant, agent path, model and assignment preview data can support worker visibility. Provider-credit metadata is display attribution, not account quota telemetry. |
| [Core daemon recovery](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/core/src/session/daemon_recovery.rs) | Refines recovery-candidate checks. The original credential still needs resolution during root restore; remote execution identities remain outside automatic continuation. |

The native saved-account document contains one active grant and at most one additional saved login. This is an explicit two-login limit, not a general N-account worker registry. The third planned identity remains outside the initial milestone. Native managed session IDs are stable across rotation and workspace changes; reuse these alongside immutable user/account provenance if they express the required binding. The inactive refresh helper is private and is not a public independent worker-auth manager factory. Determine whether a narrow grant-bound native manager can reuse storage and refresh ownership without relying on the global active slot.

The new feature is chatgpt_account_switching. App Server startup sets SavedAccountPolicy when this feature is enabled, and experimental runtime enablement also updates that policy. It is absent from the shared override profile and was disabled in the live Atlas feature inventory. The release deliberately reports supportsChatgptAccountSwitching=false even when two saved accounts exist. The live read-only accountSession/list response reported one active session and that false capability; no login, switch, token export or feature mutation was performed. Native account addition is therefore an available research seam, not a verified replacement for the existing independently authorised homes.

The new [saved-account tests](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/tests/suite/v2/account_workspace_switching.rs) explicitly cover two distinct logins sharing a workspace, browser callback cancellation, stale callbacks, rejection of duplicate/third accounts and preserving the active credential. Extend these alongside the existing Core runtime-auth tests. They were inspected, not executed. Test fixtures must distinguish native session identity from the workspace ID, since different users may share a workspace.

The stock extension registry still accepts several default AuthManager dependencies. Some extensions already resolve the thread's ProviderAuthContext instead, including [web search](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/ext/web-search/src/extension.rs) and [history notes](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/ext/history-notes/src/extension.rs). Audit each credential-bearing consumer, rather than assume a model request bound to an account proves all tools, skills and policies use the same identity.

The first-party account rate-limit handler still uses self.auth_manager even when threadId selects a provider. It is not an account selector. The new gateway usage/error handling does not change that boundary. Preserve account-specific usage eligibility and do not rotate accounts to circumvent limits.

Upstream HEAD has no subsequent changes in the reviewed saved-account manager, workspace switcher or stock extension composition relative to 0.178.0. Its new ExplicitSessionInstructions and SessionIsolation::Explicit require fresh ephemeral threads without environments or inherited settings; these are not an account-selection path for our persistent project workers. It also changes native side-chat fork handling. Keep tracking upstream without basing the first implementation on an unreleased feature.

The first release-matched experiment: construct two independently authorised fixture contexts, prove explicit resume and descendant attribution, trace root spawn and standard fork, and test the existing host reservation contracts. Compare that with the native saved-account enrolment/storage path using synthetic managed grants. Then choose the smallest supported integration for grant-bound context resolution. Do not hand-edit auth.json, copy real refresh tokens, make the second personal account a fallback, or weaken the two-login limit. Only if stock configuration cannot meet the complete acceptance journey should we introduce a narrow change at the native host boundary.

### Second pass: ownership, transport and autonomous work

A second review of the installed 0.178.0 source followed the execution path rather than the release diff. The result changes the scope of the first experiment: independent credential contexts must carry their corresponding policy and transport, not just select a different login.

**Credential ownership and renewal.** [AuthOwner](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/login/src/auth/change_state.rs) captures an AuthManager instance and its owner generation. Native AuthChangeState distinguishes credential refresh, owner change, source change and strict login ownership. Reuse these checks for in-flight work rather than introduce another token-generation mechanism. AuthOwner is process-local, so durable thread binding must still resolve an authorised persisted identity after restart. The [AuthManagerAuthProvider](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/model-provider/src/auth.rs) anchors requests to the expected ChatGPT user, workspace and account type while reading current credentials. This already prevents a request from silently following a different current user. Native account grant leasing also coordinates refresh for enterprise OAuth consumers; it is not a public API for binding a worker to an inactive saved login.

**The existing auxiliary-client pattern.** [LocalProviderAuth](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/model-provider/src/local_auth.rs) lazily constructs a native AuthManager and RuntimeAuthManager and caches them against AuthConfig. It calls shared_for_auxiliary_client to avoid taking ownership of application network policy. This is a concrete implementation pattern for credential-context reuse, not a ready-made multi-account registry: the cache holds one configuration at a time and the auxiliary manager shares the existing policy owner. Use one long-lived credential context per permitted identity, with native refresh coordination. Do not create a new manager for each request.

**Network and managed configuration ownership.** [NetworkPolicy](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/http-client/src/network_policy.rs) binds content clients to the current account generation and rejects combining incompatible managed policy controllers. AuthManager invalidates application policy on owner change when it owns that policy. The stock [ConfigManager](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/src/config_manager.rs) has one application policy controller, a local bootstrap controller and one managed cloud-config loader. An independently selected AuthManager paired with the default thread config can therefore be wrong even if its model authentication is correct. Trace how per-account policy loading, Guardian requirements, transport factories, residency and revocation propagate. Keep local administrator restrictions common where applicable; independently resolve account-specific requirements. Reuse native policy controllers and revision checks, never unmanaged transport as a workaround. The fixture must exercise differing policy contexts, refresh and revocation of one context without affecting the other. This is a real additional integration boundary, not a reason to build a separate policy engine.

**Child creation and context inheritance.** ThreadManager::with_agent_control_factory selects a host controller for every new or cold-resumed thread using its final ID. Warm resume retains the controller and internal sessions inherit it. It must be installed before sharing the manager and supports MultiAgentV2. [CodexThread::tool_invocation, prepare_child and create_child](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/core/src/codex_thread.rs) expose native host tool-call lookup, prepared inheritance and provisional-child cleanup. ToolInvocationContext is bound to the live call; cancellation or completion revokes it. The same-runtime spawn_host_child_thread path nonetheless calls inherited_child_auth with the parent ID. HostThreadSpawnReservation contains control/admission/accounting, not a credential selector. Thus even a custom controller cannot obtain different credentials for that child solely by filling in the existing reservation. Keep ordinary children on their parent identity. For explicitly authorised cross-account work, investigate native prepared-context startup under the destination context; preserve live invocation validity, graph lineage, root-only capability restrictions and native cancellation. Do not treat the current same-runtime helper as proof of cross-account delegation.

**Existing thread context is the preferred lookup.** CodexThread::thread_extension_data exposes the thread's existing extension store; ProviderAuthContext already carries credentials and runtime auth together. Web search, history notes, image generation, Git attribution and Guardian V2/V3 contain code paths that read it. Audit their fallbacks and all credential-bearing clients. This offers a narrower route for loaded-thread account-aware reads than passing tokens or duplicating a global account map. Native account-rate-limit RPC still uses the default AuthManager. [TurnCostWorker](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/src/turn_cost_worker.rs) also starts from a supplied auth manager and provider configuration; its observed-event filter compares provider configuration, not account identity. Include cost polling and telemetry attribution in the account-context audit when that worker is enabled.

**Maintenance and autonomous continuation.** The [native queue extension](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/ext/queue/src/service.rs) dispatches queued input on idle lifecycle events; the [goal extension](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/ext/goal/src/runtime.rs) can continue active goals automatically. Native thread/goal/set supports a paused status. The [App Server TurnAdmission](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/app-server/src/turn_admission.rs) already has temporary pause, permit tracking and permanent drain, but these are internal rather than a discovered external maintenance RPC. The deployed release coordinator currently steers and observes idle; it does not explicitly pause native goals or queue admission. Qualify autonomous work during the maintenance interval. Prefer the existing goal state and admission mechanisms if a narrow maintenance integration is needed. Preserve original goal state and queued inputs, and do not duplicate resumed work. No production change was made in this review.

**Executor improvements.** The [0.178.0 execution server](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/exec-server/README.md) now defaults to 32 concurrent requests per connection, preserving arrival order for filesystem mutations and writes to the same process. Reads and close may still run concurrently. [Executor config reads](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/exec-server/src/environment_config.rs) validate environment identity, working directory, ready report and connection continuity before reusing cached discovery. Use native concurrency and lifecycle contracts rather than another dispatcher. The previously failed delegated-shell test should be reproduced on this release. Changes to unified-exec watcher output handling are not evidence that the earlier notify/inotify destructor panic has been fixed.

The first experiment is therefore a release-matched native test with two synthetic managed identities, independent account-bound policy/transport and one ThreadManager. Extend existing runtime_auth.rs and network_policy_tests.rs coverage rather than build a new harness. Prove overlapping inference, renewal, isolation and targeted revocation before widening root startup and child placement. Then use existing saved-session enrolment tests and native persistence to resolve the durable identities. The smallest integration should connect the existing account, config and thread startup boundaries; a second runtime, custom authentication flow or parallel policy engine is not established as necessary. Tests and source were inspected, not executed in this pass.

### Native agent control and host ownership

[AgentControl](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/agent/api.rs) is a storage/runtime-neutral interface for an agent tree. It already defines spawn, send, resolve, list, mailbox, interrupt, child loading, capacity admission, usage accounting and completion. Its local backend has specific wake semantics and agent membership rules. A delivery receipt indicates acceptance, not that the recipient model has read the message.

The host extension contracts under [core/src/agent/host](https://github.com/openai/codex/tree/rust-v0.177.4/codex-rs/core/src/agent/host) are especially relevant. They exist expressly for hosts which own coordination rather than relying on the local controller.

| Existing extension | Use in this project |
| --- | --- |
| AgentRuntimeOwnership::Host | Explicitly selects host coordination; installing a provider alone is insufficient |
| AgentTurnAdmission | Acquires capacity for configured runtime tasks, including roots; the execution guard releases it at completion |
| AgentUsageAccounting | Receives per-response spending and hook units; host owns accounting policy and deduplication |
| HostThreadSpawnReservation | Reserves child identity, control and optional admission/accounting callbacks |
| PreparedChildContext | Captures native instructions, environments, capability roots, permission profile, approval policy and tool declarations |
| InheritedSessionId / RestrictRootCapabilities | Preserve tree/session attribution while applying child capability restrictions |
| AgentSessionReader / AgentServiceTier | Existing host-provided roster and shared service-tier interfaces |

Do not implement separate worker messaging, admission guards, child identity or usage hooks. Start with the existing controller where sufficient and evaluate the host extension path for cross-account placement. Host ownership must supply admission; opting into it without usage accounting disables the controller's accounting rather than automatically preserving it. The local controller's capacity check is advisory and does not atomically reserve a slot. The host contract provides a suitable place to implement reservation without replacing the runtime.

The native [agent message board host](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/agent-message-board-host/src/lib.rs) already supports configured local, in-memory and remote boards with native message scheduling. Its automatic installation is feature- and multi-agent-version-dependent. Keep the existing messaging mechanism and verify membership and project scope rather than exposing a shared board to every account.

### Thread persistence and ownership

[ThreadMetadata](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/state/src/model/thread_metadata.rs) already includes creator_user_id, creator_account_id, project_id, agent nickname, role and path, model/provider, permission profile and token use. The [thread store](https://github.com/openai/codex/tree/rust-v0.177.4/codex-rs/thread-store) owns native persisted history and the [AgentGraphStore](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/agent-graph-store/src/store.rs) owns durable spawn edges. Use these rather than create a separate WorkerBinding database.

The [CLI resume account check](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/request_processors/thread_resume_account.rs) compares the cached authenticated user and account to immutable creator tags for tagged local threads when the feature is enabled and the client is codex-tui or codex_exec. It deliberately leaves untagged threads and other clients unchanged. It is a compatibility check, not a complete multi-tenant access control system. Preserve the immutable creator provenance. Investigate whether the existing user/account pair can resolve the correct credential owner without new persisted fields; add only missing information if the native identifiers are insufficient. Never repurpose creator tags as mutable assignment ownership.

### The actual missing links

[ThreadManager](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/src/thread_manager.rs) already accepts an explicit AuthManager in resume_thread_with_history and resume_legacy_thread_from_rollout. Its internal ThreadSpawnRequest accepts Arc<AuthManager>. When the selected manager differs from the default, spawn_thread already constructs account-specific runtime auth, plugins and analytics contexts. It also selects a model catalogue using ProviderAuthContext. Children normally inherit their parent's auth and runtime slot.

The ordinary root start path still passes the default manager into ThreadSpawnRequest; the normal fork path also selects the default in the inspected release. The App Server's [thread processor](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/request_processors/thread_processor.rs) uses its own shared manager for standard resume and account checks. The central gap therefore appears at the host/RPC boundary and initial actor selection, not the entire Core runtime.

The release's [account rate-limit handler](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/request_processors/account_processor.rs) confirms another specific gap. A supplied threadId selects a provider configuration; first-party usage still obtains credentials from self.auth_manager. The comment explicitly says thread overrides must not redirect ChatGPT account credentials. Account attribution and readiness checks also use the active account. Usage reads must therefore resolve the authorised credential context and validate its identity before they can inform placement across accounts.

The following diagram reflects these native boundaries and the remaining integration, not a new parallel service.

```mermaid
flowchart TB
    RPC["Existing App Server thread RPC"] --> Resolve["Missing: select authorised native credential context"]
    Resolve --> Spawn["ThreadSpawnRequest / existing resume path"]
    Spawn --> P["ProviderAuthContext"]
    P --> A["AuthManager and RuntimeAuthBinding"]
    P --> Services["Native model catalogue, plugins and analytics"]
    Spawn --> T["ThreadStore and creator metadata"]
    Spawn --> Control["AgentControl"]
    Control --> Host["Existing host admission and usage callbacks"]
    Control --> Graph["AgentGraphStore and native messaging"]
    RPC --> Usage["Missing: account-bound first-party usage read"]
    Usage --> A
```

### Reuse the upstream tests

The release includes meaningful regression tests that earlier qualification did not exercise:

| Native test source | Coverage to extend |
| --- | --- |
| [runtime_auth.rs](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/tests/suite/runtime_auth.rs) | Explicit replacement credential on resume, account-specific model catalogue, child inheritance and runtime-bound uploads |
| [mcp_extension_protocol.rs](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/tests/suite/mcp_extension_protocol.rs) | mcp_request_auth_skips_the_shared_startup_catalog prevents a differently authenticated chat seeing earlier cached tools |
| [host_turn_admission.rs](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/tests/suite/host_turn_admission.rs) | Host-owned turn admission and execution lifecycle |
| [rollout_budget.rs](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/tests/suite/rollout_budget.rs) | Host accounting versus controller budget behaviour |
| [agent_control_tests.rs](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/core/tests/suite/agent_control_tests.rs) | Agent runtime ownership and coordination |
| [thread-manager-sample](https://github.com/openai/codex/tree/rust-v0.177.4/codex-rs/thread-manager-sample) | Native Core embedding and thread startup example |

These tests have been read, not run as part of this review. The replacement-credential example uses fixture API keys; the upload test mocks registered actors. Extend the native suite to test concurrent independent managed ChatGPT identities, without weakening the original account-resume checks or passing real credentials through fixtures.

### Selection rather than switching

The installed protocol exposes projectId on thread creation and parentTurnId/rootTurnId on turn creation. It does not expose a first-class account selector on root start, resume, fork or turn start. Workspace switching pauses admission and unloads threads. Do not use it to dispatch simultaneous workers.

First trace the native credential-owner and host-extension routes in a release-matched candidate. Prefer resolving an existing native session/account identity at admission, passing it into the existing Core spawn/resume paths and reusing creator metadata and host assignment references. A new RPC field or storage migration is justified only if the native contracts cannot represent the required selection. Preserve legacy default behaviour for ordinary clients and reject a missing or mismatched bound account rather than silently fall back.

## Cumulative implementation audit — 16 December, 11:27 SGT

Reviewed revision [0ff79848](https://github.com/pipewrk/codex/commit/0ff79848) against upstream 0.178.0 (1009efd55). The working tree was clean. The cumulative diff contains 39 files, 3,439 insertions and 216 deletions; 1,349 external Cargo lock entries retain identical versions, sources and checksums. The 181 local package entries were normalised to the release version. This is a review of the fork delta, its integration scripts and relevant upstream call paths, not an audit of the entire upstream repository or a claim of production multi-account security.

### Evidence at the review

Both managed daemons reported running 0.178.0 with the same applied package receipt (051e6e1ed6563aff). Real inference, creator attribution, legacy disk-backed lifecycle and six package smoke checks passed on earlier qualified revisions. The d01fa5a8 candidate passed the real-account context test at 11:17 and the expanded Core regression at 11:25:47, including prepared fork and paginated resume. The package did not advance because the running build script was modified in place. The 0ff79848 qualification is active. The current audit re-ran the YAML/TOML schema validation, shell syntax checks, diff whitespace checks, checkpoint simulator and live daemon status reads successfully. No new real inference, production mutation, broader upstream test suite or live worker recovery was performed by this audit.

### Subsequent verified baseline and release remediation

Revision 0ff79848 completed real-account owner resolution at 11:31:57 SGT, plugin-home regression at 11:37:06, expanded Core regression at 11:45:47, and six package smoke checks by 11:55:05. The qualified package was published at 11:55:34 and both host applied receipts match its digest prefix fe874c189c9a7cf3. The following audit findings describe the earlier review snapshot, not a new failure of that deployed package.

The interrupted release-controller work was recovered at 21:08 SGT. The snapshot wrapper had a quoting defect; it is corrected. Disposable tests pass complete-payload comparisons (including the native compatibility alias), receipt mismatch rejection and immutable controller snapshot execution/cleanup. Independent live readback confirms both running App Servers use their selected executable and the 15 reviewed feature entries. At that point A08–A10 had focused evidence. The subsequent 2d25a273 build-to-activation path passed on both hosts; partial-activation recovery remains unqualified. A11 remains open. The current controller changes do not enable multi-account RPC or repeat real inference automatically.

### Ownership consolidation

The next Core change retains upstream AuthOwner across explicitly admitted root start, legacy/prepared fork and cold resume. Identity is captured before asynchronous metadata reads; persisted creator checks must resolve the same native owner. Startup rejects a changed generation before provider creation and at final registration. This is a generation check, not an atomic lock across authentication, persistence and all service effects. Native provider-level ownership checks remain necessary. Warm resume also rejects reuse of a running thread under another AuthManager.

Ordinary cold forks now compare recorded creator user/workspace against a comparable default ChatGPT identity when the native store has a source record. Untagged histories, API-key callers and history-only callers with no store record retain the earlier behaviour. SessionMeta has an account_scoped marker for native discovery, but StoredThread currently exposes creator IDs rather than the marker. This change therefore does not establish a complete durable federation binding or universal access check; the stricter tagged-ChatGPT fork behaviour requires compatibility testing. Legacy subagent forks retain their loaded source owner, and parent-controlled reload uses the existing inherited-child auth/runtime path. The missing-parent fallback, ordinary cold resume, public RPC visibility, managed Guardian publication, revocation during active turns and account-specific MCP credentials remain open. The regression now asserts the specific wrong-manager warm resume and wrong-creator cold fork denials. Compilation and execution are pending.

The release-controller revision 2d25a273 completed full pinned qualification and published its receipt-backed package at 21:16:37 SGT. Atlas and Fedora subsequently completed promotion with matching applied receipts at 21:22:03. No new real-account inference was requested by that qualification.

### Findings before production secondary-account admission

The following P0 findings are prerequisites of the proposed multi-account production exposure, not confirmed incidents in the current default-owner daemon. Several are inherited single-owner assumptions made consequential by our extension.

| ID | Finding and evidence | Required correction |
| --- | --- | --- |
| A01 · P0 | [Guardian registry](../codex-rs/core/src/thread_manager/registry.rs) has one loader, published revision and refresh fanout. Startup can apply the default snapshot to another account, and refresh enumerates all non-internal threads. The real test deliberately omits the loader. | Bind policy source, revision and publication to the admitted owner; retain common local restrictions. Exercise conflicting policies and renewal while both accounts run. |
| A02 · P0 | [Ordinary fork](../codex-rs/core/src/thread_manager.rs#L2310) checks the live source manager only when the source is loaded. The unloaded route may retain default selection; legacy subagent startup still passes no explicit root owner. The public fork processor uses ordinary paths. | Enforce one native ownership resolution for loaded and stored sources, ordinary forks, descendants and recovery. Preserve historical unbound single-account behaviour explicitly. |
| A03 · P0 | [Account-bound resume](../codex-rs/core/src/thread_manager.rs#L1883) checks unloaded status before asynchronous history reads; native spawn can subsequently return a running thread. Cached identity checks and manager pointer checks do not freeze the login generation across awaits. The revert reload path passes the default manager. | Validate the admitted owner at native registration/reuse and each lifecycle transition; integrate ordinary resume, revert, daemon restore, warm reattach and descendant reload. Test concurrent resume, owner change/revocation and missing owner. |
| A04 · P0 | [OAuth storage](../codex-rs/rmcp-client/src/oauth.rs) still derives ordinary token keys from server name/URL and uses process-home fallback/locks. [MCP manager](../codex-rs/core/src/mcp.rs) retains parent bindings and a shared pool. The plugin-home patch addresses installation paths, not token ownership or inherited capabilities. | Propagate explicit credential ownership through native lookup, refresh, logout and invocation; test equal server names/URLs, independent real grants and revocation. Keep shared service discovery distinct from private connection access. |
| A05 · P0 | [ThreadAccountContext](../codex-rs/app-server/src/thread_account.rs) resolves only an already-admitted list; production start supplies the default context. No external caller/assignment admission, production secondary lifecycle dispatch or account-aware thread visibility is implemented. | Use trusted host resolution and native service authorities. Cover list/read/turn/steer/inject/MCP/fork/recovery permission boundaries before making another owner's threads available. Native creator provenance is not an access grant. |

### Reliability and maintainability

| ID | Finding and evidence | Required correction |
| --- | --- | --- |
| A06 · P1 | [Account rate limits](../codex-rs/app-server/src/request_processors/account_processor.rs#L1215) uses thread provider selection but still the default ConfigManager/AuthManager for usage. Cost/usage attribution remains unqualified. | Use the admitted native context and validate returned owner. Report unknown observations honestly; never rotate around denied usage. |
| A07 · P1 | [Core spawn](../codex-rs/core/src/thread_manager.rs#L3380) changes plugin stores but retains shared host services, default environment and instruction provider paths. Parent manager reuse checks credential manager identity, not the installation home. The new plugin test covers catalogue projection, not live tool invocation. | Audit every credential-bearing extension and effective user instructions/skills, environment, same-owner parent reuse and local config. Explicitly classify intentionally shared resources. |
| A08 · P1 | [Qualification script](../integration/qualify-and-publish.sh) pins Rust source but executes from the mutable integration checkout and publishes using live helper/profile paths. Editing its active file caused the observed 11:25 EOF. Its fingerprint omits integration tests/profile/toolchain inputs. | Run one immutable revision of the complete controller, tests and profile; separate build fingerprint from qualification fingerprint. Reuse successful compiled binaries without silently accepting untested inputs. |
| A09 · P1 | [Build/publish helper](../integration/build-and-publish.sh) and seed/manual publication paths do not enforce a full qualification receipt; native package validation is not functional testing. Source revision and digest are not joined in a single retained manifest. | Consolidate the supported publishing path and record source, full package digest, test scope/results and profile. Preserve an explicit operator recovery path without pretending it is automatically qualified. |
| A10 · P1 | [Release cycle](../integration/release-cycle.sh) no-op checks use only entrypoint hash plus receipt; Fedora readiness initially compares version strings even though fork versions are identical. Pending activation retries can trust a prior marker without checking the selected complete package. Profile writes precede activation and there is no automatic rollback guarantee. | Verify actual running binary, complete package and profile on both hosts; reconcile partial activation and state compatibility. Do not claim transactional rollback. |
| A11 · P1 | [Worker drain](../integration/worker-drain.mjs) relies on model checkpoint acknowledgement, not atomic admission closure. Native goals/queues may dispatch after idle; uncertain or review phases are skipped on resume, yet the release can report completion. Secondary restoration currently has no account-aware public route. | Use native maintenance/admission and goal/queue semantics; distinguish package activation from unresolved worker continuation. Test interrupted acknowledgements, restart, child handoff and side-effect reconciliation. |
| A12 · P1 | [Real-account qualification](../codex-rs/app-server/src/real_account_qualification.rs) uses native in-memory history, shared primary host environment, empty extensions and no Guardian refresh. TokenCount records cumulative total, not a per-turn delta. The [Core regression](../codex-rs/core/tests/suite/runtime_auth.rs) is one growing scenario with several generic is_err assertions and shared synthetic home/policy; skip_if_no_network may report success without exercising the test. | Split focused lifecycle/policy/tool cases with specific denial assertions and explicit execution receipts. Keep real journeys, add production RPC plus actual services and independent refresh. Report cumulative usage as such; measure deltas separately. |

### Assessment and sequencing

The existing approach is worth retaining: native Rust lifecycle and authentication, no new worker database, no new broker, schema-derived TOML/YAML and the existing MCP adapters. The shared board and TUI tool catalogue are relevant future interfaces, not replacements for native authorisation. Atlas's deployed native OAuth compatibility resolves registration; actual consent, authenticated invocation and independent local credential storage remain open.

Finish the current qualification without changing the active script. Stabilise the controller and native lifecycle ownership before adding a public selector. Then complete account-specific policy and credential paths, and run a real shared assignment through production RPC. Individual Atlas human onboarding remains independent. The audit does not require a new platform, a separate release branch or a blanket halt to unrelated estate work.

## Second cumulative audit — 16 December, 21:23 SGT

Reviewed revision [8c304fcb](https://github.com/pipewrk/codex/commit/8c304fcb) against the same upstream 0.178.0 release and the earlier audit. The fork delta is 45 files, 4,007 additions and 230 deletions. This review covers the complete fork change inventory, previously audited native changes, the new ownership and release implementations, and their relevant upstream paths. It is not a fresh review of the whole upstream repository. No runtime source or live settings were changed.

### Evidence and scope

The receipt-backed release-controller package from 2d25a273 was published at 21:16:37. The release cycle finished at 21:22:03 with Atlas=0 and Fedora=0. Both applied receipts match package digest prefix 0fdc5e241f73e9ea. Running executable identity, selected package payload and reviewed feature configuration were checked by the actual promotion path. This is a successful live package promotion, not proof of a live active-worker handoff or secondary-account RPC.

The 8c304fcb ownership candidate is compiling; Core library compilation progressed, but the expanded regression has not reported completion. Do not attribute the earlier successful real-account tests to this candidate. The audit independently re-ran the three release-contract assertions, one checkpoint simulator test, native TOML/YAML schema validation, shell syntax and Git whitespace checks. Local documentation file links and heading anchors resolve. No new real-account test, OAuth consent, broad upstream test suite or production operation was requested.

### Prior findings reconciled

| ID | Status after second review |
| --- | --- |
| A01 | Open, highest-priority next implementation: native Guardian source and revision domain. See next-slice contract below. |
| A02 | Partial. Explicit forks preserve the selected owner; ordinary cold fork compares creator tags for a comparable default ChatGPT identity; legacy descendant fork and reload now select inherited managers. Missing-parent fallback and ordinary cold resume remain. |
| A03 | Partial, candidate pending. Native AuthOwner is retained and checked during startup, but the guard is not a lifetime binding or an atomic credential/persistence transaction. |
| A04 | Open. Plugin-home projection passed on 0ff79848. Ordinary MCP OAuth storage, refresh, logout and inherited bindings remain separate. |
| A05 | Open. Public RPC still uses the default account. Do not expose a secondary selector yet. |
| A06 | Open. Rate-limit and cost attribution paths still have default-account assumptions. |
| A07 | Partial. Installation store fixed; same-manager parent reuse, user instructions/skills and shared services need explicit ownership. |
| A08 | Qualified on the normal path. Detached checkout and archived release controller executed successfully. Full build input reproducibility is not established. |
| A09 | Qualified on the normal path. Structured local receipt is enforced for ordinary publication. Legacy/seed/operator recovery are exceptions; not a signed attestation. |
| A10 | Qualified normal promotion on both hosts. Actual installed payload and process verification passed; failure/recovery and live config provenance remain open. |
| A11 | Open. Idle observation and checkpoint simulation are not admission closure or delivery assurance. |
| A12 | Open. Expanded integration tests remain too broad, and new ownership races are not tested directly. |

### New or sharpened findings

| ID | Priority | Finding and next action |
| --- | --- | --- |
| B01 | P0 | [ThreadAccountContext](../codex-rs/app-server/src/thread_account.rs) resolves a borrowed mutable context, not a retained admission. A login can change between resolution/config loading and Core's capture. The original admitted identity, policy source and generation should travel together from host resolution through startup. Do not infer authorisation from current credentials at dispatch time. |
| B02 | P0 | [Native startup](../codex-rs/core/src/thread_manager.rs) checks AuthOwner before provider creation and registration, but does not retain the admitted owner in the registered runtime. Owner change after the check, or a same-manager re-login before a descendant captures a new owner, is still possible. Native provider auth checks help but do not cover all auxiliary operations. Reuse the existing model-client owner and auth change observations; explicitly test logout, changed user, same-user new login and ordinary renewal. |
| B03 | P0 | inherited_child_auth still falls back to default when a named parent is absent. The new reload path calls it without making missing-parent failure explicit. Cold descendant restore needs the stored owner or an admitted parent context, never a silent default. |
| B04 | P0 | Ordinary cold resume and revert still accept the caller/default manager through existing Core entry points. The new warm-resume pointer comparison does not address stored history and does not compare the retained owner of the existing runtime. Ordinary cold fork only checks comparable ChatGPT credentials and allows missing store records. Preserve legacy/unscoped compatibility deliberately; do not treat these checks as a general authorisation boundary. |
| B05 | P1 | Legacy subagent forks capture the loaded source's current auth manager, but the new path does not independently verify the effective child configuration policy/home. Parent manager reuse also remains pointer-based. Validate inherited configuration against the admitted context, while retaining explicitly supported same-owner role overrides. |
| B06 | P1 | [Qualification receipt](../integration/qualification-receipt.py) verifies log hash shape and declared result, not the retained log contents. The build fingerprint hashes selected source/tool versions and V8 inputs, but not all compiler/environment/vendor/system inputs; STABLE_GIT_COMMIT is an extra input. Distinguish local provenance from reproducible builds, and verify original evidence when retained. A real-account receipt is optional by design, not implied by a qualified package. |
| B07 | P1 | [Release reconciliation](../integration/release-cycle-impl.sh) persists pending target and an activated marker. If the selected package drifts after the marker, retry fails the payload check without repairing selection; a crash between native activation and marker may repeat promotion. Applied files are direct writes and pending records lack a full receipt binding. Test interruption around each transition and recover from verified actual state rather than repeating or silently skipping mutations. |
| B08 | P1 | [Runtime verification](../integration/verify-native-runtime.py) checks running executable inode and a fresh CLI feature-list plus config file. It does not query the effective configuration of the live daemon/thread, including process overrides. Use native runtime config readback where available and describe the existing check accurately. |
| B09 | P1 | [Checkpoint recovery](../integration/worker-drain.mjs) skips review, uncertain and resume-uncertain entries while emitting recovery-complete. A timeout after submission can thus leave work unresolved even though the release applied receipt advances. Separate package activation from continuation reconciliation; preserve the uncertainty and expose unresolved journal entries. |
| B10 | P1 | The new [lifecycle regression](../codex-rs/core/tests/suite/runtime_auth.rs) checks exact wrong-manager warm resume and wrong-creator cold fork, but does not force an authentication-generation change between history read and registration. It can also skip on unavailable loopback network. Require explicit execution evidence and focused race/denial tests; include stock single-owner fork, warm resume and account-switch compatibility. |

### Next slice: Guardian ownership contract

The existing [ThreadRegistry](../codex-rs/core/src/thread_manager/registry.rs) already implements the right concurrency primitives: reserve an observation revision before load, hold a registration barrier during publication, validate CloudConfigBundleBinding and update live sessions outside the registry lock. Retain these rather than introduce a second policy engine. The existing ConfigManager implements GuardianPolicyLoader and refreshes application network policy before loading a Guardian snapshot. A valid binding indicates that the snapshot is current for its own source; it does not prove that source belongs to the target thread.

The required change is to scope the existing publication domain to the admitted account/configuration authority. A native context should associate the selected manager, retained owner and loader; a stable in-process source identity must not be a caller-supplied account string or credential path. Share a domain for same-owner descendants only where the effective policy source is the same. The default context remains an ordinary native domain.

Each domain needs its own observation revision and pending refresh barrier, while native thread registration remains in the existing registry. Startup, refresh and registration must resolve the same domain. Apply snapshots only to sessions in that domain. A changed or missing binding must not fall back to the primary loader. Preserve common local restrictions through the existing ConfigManager/requirements composition; this is not permission to omit restrictive managed layers or bypass Guardian. Retain the original account/source association when constructing providers and tools. Do not enable external account selection as part of this slice.

Focused acceptance should exercise two contexts with conflicting managed reviewer/model requirements, simultaneous refresh/startup, stale or suspended source, one-account refresh failure, unchanged primary behaviour, owner invalidation and parent inheritance. Assert both the applied policy and non-application to the other account. Reuse native Guardian registry and ConfigManager tests; add real-account managed-policy qualification only when the native isolated test is complete. Before any production secondary admission, finish B01–B04 and A04/A05 as well. No additional MCP, registry service, persistent ownership table or YAML execution engine is required for this change.

### Guardian and retained admission implementation

The 8c304fcb qualification stopped at 21:25:42 because two new Rust assertions matched the CodexErr constructor instead of its CodexErrorDetails payload. Core library compilation had succeeded; the expanded test did not run. The subsequent implementation corrects those assertions.

The host now captures AccountAdmission (the existing AuthManager and AuthOwner) before dispatch. The explicit account-bound root/fork/resume paths consume this same retained admission instead of selecting current credentials again. The default client path retains native single-account behaviour. Registered threads retain the admission in native typed extension data; loaded parent/source inheritance and warm reuse reject mismatched or stale retained owners. This does not yet solve missing-parent cold restoration, ordinary cold resume or active-turn credential revocation.

For managed policy, the trusted host installs a secondary loader against its admitted owner before sharing ThreadManager. ThreadRegistry keeps per-domain revision and refresh-barrier state under the existing registry lock. Thread extension data marks membership; default and secondary refresh fanout only targets their own domain. Secondary startup re-observes its own loader, checks the account network controller, and revalidates the owner before publication/registration. A missing or stale secondary source is rejected rather than using the primary loader. Existing unmanaged embeddings with no managed loader retain the previous fixture behaviour. Internal sessions retain inherited policy; no independent external source is added. The default owner path and public RPC schemas are unchanged.

A focused native regression exercises distinct local managed policy text, concurrent primary refresh/startup during a blocked secondary refresh, failed source isolation, missing domain rejection and owner invalidation during refresh. It runs in the pinned qualification pipeline. Receipt schema v2 adds this evidence; existing schema v1 receipts remain verifiable. The ignored real-account test now installs its actual ConfigManager loaders; it is not automatically requested. Compilation, regression execution, actual real managed-policy qualification and deployment remain outstanding at this implementation snapshot. The new registry does not replace Atlas authorisation, and the host remains responsible for composing common local restrictions. Domain enrolment is currently pre-start only, not dynamic account registration or a lifetime revocation fence.

### Qualification correction and cold-parent recovery — 22:29 SGT

The e84bb00f candidate failed Core compilation at 21:57:05: the new AccountGuardianDomain declaration and AccountAdmission::is_current method were absent. Neither the Guardian regression nor the expanded lifecycle regression ran. Revision 4ff5f678 supplies the missing definitions and adds explicit rejection of named unloaded parents in the three inherited-auth paths. It carries the parent's retained owner into the spawn request. Parentless ordinary startup retains default behaviour. Cold resume now checks existing account-scoped session headers after the warm-reuse branch, including previously registered stopped sessions. The test covers missing-parent denial, loaded-parent owner inheritance and unrelated-account denial for a scoped header. These checks do not constitute general persistent ownership enforcement: histories without that marker, paginated sources without a header, revert and daemon recovery still require reconciliation. The complete new revision is undergoing pinned qualification; both hosts remain on the prior qualified package.

### Restart qualification — 17 December, 00:35 SGT

Revision 4ff5f678 compiled Core but stopped on a single boxed SessionMeta fixture type error at 22:36:23. Revision 912bf32f corrects the fixture and preserves ordinary resume of scoped headers without recorded creator IDs (including API-key history). Plugin-home regression passed again at 00:33:52. Guardian and lifecycle qualification are still running; the deployed receipts remain unchanged.

Revision f32120bd extends the disk-backed lifecycle regression to open a fresh native ThreadManager, fresh synthetic credential contexts and a newly constructed persistent store over the existing fixture home. It must reject the wrong account for both legacy and paginated histories, resume the original thread IDs with the correct account and verify the subsequent native provider request's identity. The original threads are shut down before the fresh manager starts. This is a test of persistent recovery across runtime reconstruction, not a full App Server process restart or live daemon recovery. The follow-up pinned qualification has been registered after the currently active candidate.

Native daemon recovery already persists root IDs and interrupted-turn metadata in its atomic snapshot and routes restoration through ThreadResumeTarget::DaemonRecovery. It currently uses the default ConfigManager and AuthManager, and consumes the snapshot before restoration. The eventual production integration must resolve the admitted original account before loading configuration, use the existing resume permits and continuation checks, and retain/report unresolved recovery rather than replaying blindly. No new recovery service or history format is needed. Actual restart with both admitted accounts and native RPC continuation remains outstanding.

### Native usage observation — 17 December, 06:24 SGT

The operator-only integration/account-usage.py reads the backend's actual native account/rateLimits/read response through the existing Unix WebSocket and an explicitly configured independent native stdio process. It emits distinct account fingerprints and preserves identity-validated ordinaryUsageAllowed, nullable observations, window utilisation, reset epochs, and credits separately. Both real reads succeeded; no model turns were submitted. Four focused offline tests passed. Personal account details and usage values are not included in public documentation. This is independent reporting, not scheduling, allowance pooling, automatic fallback, or a production secondary account selector. A06 remains partially remediated: the production thread-specific RPC still selects the default account, and cost attribution remains outstanding.

### Bounded commissioning preflight — 17 December

The primary-only integration/commission-probe.mjs consumes the existing native entitlement response on the same connection used for a fixed read-only ephemeral probe. It verifies the operator's expected account fingerprint, requires authoritative ordinary usage permission, verifies effective thread scope and rechecks identity/permission immediately before submission. Four disposable RPC fixture cases passed (blocked, unknown/mismatched, changed before turn, and eligible completion). The real primary check denied creation before any thread or turn was allocated. No real inference, credit expenditure or alternate-account switch was requested. This is a client-side preflight, not atomic server-side admission or production secondary routing. The latter remains open under A05/A06. Qualification now runs these focused tests alongside existing native tests.

### Native ordinary worker admission — 17 December

The next candidate moves the ordinary-usage check into the existing App Server account and request processors, under a trusted startup-only setting. It retains AccountAdmission before the native usage observation, uses the same default provider configuration for the backend read, and passes the checked context into root startup. Direct turn/start validates the retained thread owner and provider again before submission. An unknown, exhausted, mismatched or spend-controlled decision fails closed, even with credits remaining. The implementation does not select a secondary account, transfer a denied assignment, modify credentials, or alter native interactive defaults.

The guard is scoped to thread/start and turn/start in opted-in servers. It is not an atomic entitlement reservation or complete admission enforcement across internal agents, queues, review, realtime, steering and recovery. No production secondary-account RPC is exposed. A focused native backend fixture for the blocked case is now required in receipt schema v3; prior receipts remain readable. The new source awaits compilation and qualification. The live daemons have not been opted into this mode. The existing client preflight remains useful for explicit account checking and receipt reporting.

### Installed native worker admission acceptance — 17 December

Revision 97734185 passed native RPC denial qualification and was published at 07:25:53 SGT. Both Atlas and Fedora subsequently reported the same qualified package. The operator setting remains opt-in; it was not enabled on either existing daemon. The installed native binary was independently exercised in a disposable stdio App Server using a synthetic identity and loopback backend. Both ordinary entitlement and Responses requests must carry the same expected account and bearer. The test admits a root, completes one OK turn, transitions the same mock entitlement to exhausted, then rejects a second turn and root without additional model requests. The mock provides native workspace discovery and distinct loopback origins, without modifying routing implementation. Qualification now requires this test under receipt schema v4. This tests the native eligible and blocked paths, not live quota transfer, atomic provider billing, or secondary-account RPC admission.

### Thread-specific usage ownership — 17 December

Revision 99f700c9 passed pinned qualification and published at 07:53:29 SGT. The next candidate prevents account/rateLimits/read with threadId from silently returning the daemon default account's allowance for a thread owned by another credential source. It checks the native thread auth manager and any retained account admission, including rechecking before and after backend reads. Ordinary unbound default threads preserve compatibility. The current RPC does not grant access to independent-account usage merely because a client knows a thread ID; that requires a separately authorised context. A focused unit regression distinguishes separate credential sources even with identical fixture credentials. The existing native smoke test additionally verifies the assigned thread's usage response before and after synthetic exhaustion. Receipt schema v5 requires the owner regression. These new changes await qualification; no live account selection, inference, or changes to MCP isolation are included.

### First delegated audit finding — 17 December

Revision e044509b qualified at 08:14:58 SGT and was applied on Atlas; Fedora promotion was still in progress at the initial check. The first real delegated read-only audit identified incomplete creator identity checks in cold recovery. The follow-up shares a single complete, non-empty user/workspace matcher between the explicit account-bound history verifier and the scoped cold-resume header check. When a scoped header has at least one creator tag, both must be present and match; entirely untagged history retains its existing compatibility behaviour. The Guardian/lifecycle regression now covers matching pairs, partial pairs, empty values, mismatches, and absent authentication using synthetic credentials. This change is limited to the recorded binding check, not a new access grant or selector. Headerless paginated/legacy compatibility, original-header resolution on revert and full daemon restoration remain separate recovery concerns. No live account or MCP changes are involved.

## Worker allocation

The workforce commissioner resolves project authority and independently authorised workers. It does not own inference accounts or provider credentials. A worker publishes its supported capabilities and admission state; native ownership and admission evidence remain within that worker. Assignment authority must atomically claim an accepted assignment and retain its worker binding. Pending unassigned work and already bound deferred work are separate states. An unavailable or unauthorised assignment does not generate a native thread or turn. After acceptance the binding is immutable and uncertain effects require reconciliation. Provider terms, native entitlement and resource permissions remain enforced.

```mermaid
flowchart TD
    A["Authenticated assignment intake"] --> B["Resolve project and workforce authority"]
    B --> C{"Worker accepts authorised work?"}
    C -->|No| D["Pending unassigned"]
    C -->|Yes| E["Retain worker binding"]
    E --> F["Worker-owned native execution"]
    F --> G["Retrieve result via retained binding"]
    E --> H["Bound deferred work, if temporarily unavailable"]
    H --> F
```

### Observations and admission

Keep worker availability, provider entitlement, concurrency and project authority distinct. The worker's runtime validates its own native identity and provider entitlement before execution. Unknown entitlement remains unknown. For Codex, native per-owner usage observations retain window timestamps and attribution; they do not establish estate authority or change an assignment's binding. The commissioner consumes a worker admission outcome rather than credentials or subscription details. Use native AgentTurnAdmission and AgentUsageAccounting where applicable, and existing canonical assignment authority for atomic claims and receipts.

### Acceptance

The milestone is an actual authenticated MCP commission, independently authorised execution and completed result retrieval from the retained worker. Exercise duplicate requests, revocation, unavailable admission and recovery. Synthetic component qualification alone cannot establish that outcome. The live direct member interface is distinct from the unactivated production workforce coordinator.

## Native package promotion and restart

The release-management investigation on 16 December changes the deployment design. Codex already manages complete, versioned daemon packages and provides an explicit local-package installation path. Reuse that mechanism rather than introduce another release directory, symlink controller or daemon supervisor.

### Native package ownership

The [daemon crate documentation](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-daemon/README.md) describes the managed lifecycle. The native layout is:

```text
CODEX_HOME/
  packages/app-server-daemon/
    current -> releases/<selected-package>
    releases/
      <version>-<target>/
      local-<content-digest>-<target>/
    install.lock
    auto-update-version       # present for eligible stable latest selection
    selection-history
  app-server-daemon/
    settings.json
    daemon.lock
    app-server.pid
    app-server-updater.pid
  app-server-control/
    app-server-control.sock
  sessions/                   # native persisted conversation state
```

During the initial package investigation, the installed daemon on the qualification host used 0.177.4, the dedicated package directory and a Unix control socket. Six upstream releases were present at inspection. At that time, the native updater and server were both running from the selected release. The existing external watchdog only checks whether that daemon is available and invokes its native start command when required. It does not own package selection.

The package contains the executable, execution server, code-mode host, sandbox resources, ripgrep and package metadata. Credentials, transcripts, account ownership, assignment references and runtime logs are not release artefacts. Keep these in their appropriate protected native storage. An account's credential source remains distinct from the shared project's history.

### One package for CLI and App Server

The Codex CLI, TUI and App Server are operating modes of the same executable. The complete package also supplies the companion binaries and resources. On the qualification host, the managed client launcher already executes the selected package's bin/codex and explicitly connects ordinary interactive sessions to the native control socket. Before the coordinated upgrade, the managed launcher and running server both reported 0.177.4. The separately installed system CLI reported 0.175.0.

Preserve this existing launcher behaviour. A release promotion should not require a second CLI build or independent client deployment. After promotion, compare the selected executable and actual running process identity, the CLI version and native daemon version response; also verify the interactive connection reaches the intended socket. Audit any remaining direct system-CLI references before relying on version alignment. Independent installations need not be removed, but must not accidentally serve as the managed client or launch a competing embedded server.

The current cross-host release process is documented in the [release guide](../integration/README.md).

### Build and select a complete package

The upstream [package builder](https://github.com/openai/codex/blob/rust-v0.177.4/scripts/build_codex_package.py), its [argument parser](https://github.com/openai/codex/blob/rust-v0.177.4/scripts/codex_package/cli.py) and [release build actions](https://github.com/openai/codex/tree/rust-v0.177.4/.github/actions) already assemble the required layout. Use the fork's pinned source and toolchain with the native release build or package builder. A bare executable or Cargo target directory is not a deployable package.

A candidate build may use the following native packaging and promotion interface, with an explicitly selected target and fresh output directory. These commands illustrate the upstream release-profile packaging contract. The current fork uses the qualified GNU development-profile package through the [release guide](../integration/README.md).

```sh
python3 scripts/build_codex_package.py \
  --target x86_64-unknown-linux-musl \
  --cargo-profile release \
  --package-dir "$PACKAGE_DIR"

CODEX_HOME="$QUALIFICATION_HOME" \
  "$PACKAGE_DIR/bin/codex" app-server daemon update --from-cli --yes
```

The [native package replacement implementation](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-daemon/src/prepare_install.rs) stages and validates the complete package, hashes the package tree, publishes a local content-addressed release, serialises lifecycle and installer operations, and atomically selects the new current symlink on Unix. It stops the previous updater and gracefully stops a running server before replacement. It restarts only a previously running daemon and probes readiness. It does not guarantee automatic rollback if the replacement has been selected but fails to start.

Use `update --from-cli` for explicit fork promotion and rollback from a retained known-good complete package. A local package selection clears the stable-channel auto-update marker and stays pinned. Plain `daemon update` deliberately returns the installation to production updates, even when automatic updates are disabled in settings. Do not use that command as the normal fork release mechanism.

Native pruning validates release history and process identities before retiring an idle package. It is not a guarantee of indefinite retention. Retain the tested package artefact and its digest independently of the managed installation, and record the previous compatible package. A binary rollback does not reverse SQLite or other persistent-state migrations. Verify rollback against realistic non-secret test state before promotion.

### Verified package selection and rollback

A disposable, credential-free Codex home was used to exercise the installed upstream packages on 16 December. The native CLI selected 0.177.3, promoted 0.177.4, then reselected 0.177.3. All three update commands returned updated with the intended installedVersion and null runningVersion. The selected executable reported the expected version at each step. Both content-addressed releases remained present; the auto-update marker and auth.json remained absent. The temporary home was removed. The production daemon still reported running 0.177.4 afterwards.

The first attempt used daemon version against the stopped disposable server and returned a missing-socket error after successful package selection. The corrected check uses the selected binary's --version in stopped installations. This distinction matters for automation: installed package verification and running server readiness are separate.

This experiment proves native package copying, selection, pinning and re-selection without inference or live credentials. It does not prove running-daemon restart, schema downgrade or preservation of an active multi-account worker.

### Graceful drain and continuation

Codex has a native shutdown protocol, not merely a process kill. The [App Server shutdown loop](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/lib.rs) calls begin_drain on [TurnAdmission](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/turn_admission.rs). New client turns and runtime changes are rejected while already admitted submissions and running assistant turns are tracked. Once both counts reach zero, the server disconnects clients and exits. The managed daemon can force termination when its grace period expires.

The [settings implementation](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-daemon/src/settings.rs) defaults to 60 seconds and permits 0–300 seconds for shutdown grace. During the initial inspection, the host used the default 60-second grace and native automatic updates. The coordinated release cycle subsequently set 300 seconds and took over scheduling. A normal update can therefore interrupt long-running work. The source does not establish an unlimited drain, an in-memory turn transfer or zero-downtime rolling restart for a single daemon.

The [native snapshot](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/request_processors/daemon_snapshot.rs) saves successfully persisted, non-ephemeral root threads that are not pending unload. It records interrupted turn information where available. The successor consumes the snapshot and restores roots through ordinary cold-resume semantics in the background, without waiting for a client reconnect. The [continuation handler](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/request_processors/daemon_continuation.rs) can close an unfinished recorded turn as interrupted and start a new continuation. It checks that the previous turn was neither completed nor superseded, that the local executor selection matches and that the permission profile is unchanged. The model is instructed to check current state before repeating effects.

Automatic continuation currently requires a matching local environment with thread-owned configuration. Remote/delegated execution is not covered by this path. Ephemeral workers and non-root agents are not directly restored by the root snapshot. Native child reload, graph and completion behaviour must be qualified separately. Snapshot persistence can fail or be interrupted; recovery is best effort rather than a transaction spanning external side effects.

```mermaid
flowchart TD
    Package["Build and verify complete native package"] --> Stage["Native stage and content-addressed release"]
    Stage --> Drain["Close admission and drain existing work"]
    Drain --> Snapshot["Persist eligible root threads and interruption metadata"]
    Snapshot --> Exit["Old server exits, or bounded force termination"]
    Exit --> Select["Select pinned package through native current"]
    Select --> Ready["Start and verify native RPC readiness"]
    Ready --> Resolve["Resolve original credential context before restoration"]
    Resolve --> Restore["Restore eligible roots and reconcile unfinished work"]
    Restore --> Check["Verify account attribution, workers and native clients"]
    Check -->|Failed acceptance| Rollback["Reselect compatible known-good package"]
```

Credential resolution in this diagram is an integration requirement, not an existing multi-account feature. The native [recovery snapshot format](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-transport/src/daemon_recovery.rs) stores thread IDs and interrupted-turn settings, not an account selector. The [message processor](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/src/message_processor.rs) restores them through the standard thread resume processor. That processor currently has the server's shared AuthManager. The proposed account selection work must cover this automatic restore path as well as ordinary client resume. Use native persisted creator identity and authorised account resolution; do not add a second recovery service or silently restore another account's worker under primary credentials.

### Release acceptance

Extend existing upstream test suites rather than create another deployment framework. Relevant sources are [daemon update recovery](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server/tests/suite/v2/daemon_update_recovery.rs) and [package lifecycle tests](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/cli/tests/app_server_daemon/package.rs). They cover graceful completion, restoring loaded threads and goals without a client, child results received during drain, interrupted work, force termination, and explicit package replacement. These upstream tests were inspected, not executed in this review.

| Check | Evidence required |
| --- | --- |
| Native pinned package promotion and rollback | Passed for stopped, disposable home using upstream 0.177.3 and 0.177.4; repeat with the selected deployment packages |
| Graceful drain | New submissions rejected, admitted work completes, native client reconnects |
| Account-aware restoration | Both account-bound roots restore under their original eligible credentials; no default-account fallback |
| Interrupted work | Native recovery resumes only eligible work; no duplicate committed external effects; delegated workers are reconciled |
| Rollback compatibility | Known-good package can read the resulting persistent state and restore authorised sessions |
| Update ownership | Selected local package remains pinned when required; native updater policy and existing supervisor match the chosen release strategy |
| CLI and daemon alignment | Managed CLI/TUI, daemon process and companion resources resolve one selected package; actual native connection confirmed |
| Runtime readiness | Actual selected package revision/digest, RPC handshake, bounded worker smoke and per-account attribution |

These checks refine PA-07 and PA-08. They must be exercised against the real candidate before production promotion. The existing managed daemon is the deployment target. Do not introduce an additional runtime solely to simulate rolling replacement.

## Research and decisions

### Alternatives

| Option | Assessment |
| --- | --- |
| One CLI process or App Server per account | Useful as a baseline and independent login boundary; does not meet the selected single-daemon native graph requirement |
| Global account switching | Native feature, but pauses admission and unloads threads; unsuitable for concurrent workers |
| Custom inference-provider proxy | Mock providers prove thread-specific routing; a proxy does not by itself solve native ChatGPT account authentication, refresh or account-scoped features |
| Shared App Server with account-bound threads | Selected target; reuses existing thread-specific auth abstractions, but requires full native lifecycle qualification |
| Unmodified upstream with native configuration/extensions | Preferred implementation route if stock activation and account-aware lifecycle can be demonstrated |
| Thin integration or upstream-compatible fork patch | Use where native contracts need wiring or a small coherent extension; retain only changes justified by acceptance |
| Separate worker orchestration platform | Unnecessary for the initial milestone; risks duplicating native thread state and project task authority |

The release review favours an extension-first implementation: native credential ownership, thread lifecycle, agent control and host admission/accounting already exist. The remaining candidate changes are root actor selection, authorised resume/fork resolution, account-bound usage reads and any necessary host integration. The initial generic Core patch has now passed real inference and lifecycle tests; continue to justify further patches against native contracts before introducing new protocol or storage concepts. Zero upstream modifications is desirable, not a constraint that justifies needless adapter complexity.

### Source and research references

- [Upstream Codex App Server documentation](https://developers.openai.com/codex/app-server/) and [authentication guide](authentication.md).
- [Inspected upstream revision](https://github.com/openai/codex/tree/fe8f9448813cdac15889a14285ddbdc0871bb65f) and [managed release source](https://github.com/openai/codex/tree/rust-v0.177.4).
- Native source seams are linked in the [native contracts](#native-implementation-seams). Generate the schema from the actual candidate with `codex app-server generate-json-schema --experimental --out <directory>` and compare against the release baseline.
- Earlier host research covered native worker coordination, executor environments, credential isolation, assignment authorisation, resource ownership and durable receipts. The relevant decisions and experiment outcomes are consolidated above; the private original records remain historical evidence.
- The [native interface review](federated-workers-interfaces.md) now covers the existing message-board and TUI MCP implementations. Earlier third-party research leads include [codex-app-server-mcp](https://github.com/j-pollack/codex-app-server-mcp), [codex-sendmessage](https://github.com/fezdk/codex-sendmessage) and [zai-one/codex-mcp](https://github.com/zai-one/codex-mcp). These links are research leads, not adopted dependencies or independently executed implementations.



## Initial cross-host transfer receipt

- SSH aliases work in both directions between the two hosts.
- Both hosts are Linux x86_64.
- The Atlas upstream 0.177.4 managed package was transferred to Fedora and independently hash-verified.
- Package digest (transport manifest): `b20f66fd9217acb7f22a9a19754a76258da1830b4665f4938e278fb044efc421`.
- Native pinning and installed version 0.177.4 were verified in an empty disposable Fedora home. No daemon or inference was started in that home.
- The existing live Fedora daemon remained on 0.177.3; no live restart was requested.

This initial test established package delivery, not live upgrade acceptance. The later live promotion is recorded in the [release guide](../integration/README.md#qualification).

### Trusted native context enrolment

The initial ThreadAccountRegistry implementation binds a trusted host alias to
a captured native owner and distinct ConfigManager. Duplicate homes, duplicate
user/workspace identities and unknown aliases are rejected; owner changes are
not silently accepted. It installs account-specific Guardian loaders before
ThreadManager publication using existing native APIs. The operator-only native
qualification now resolves its two explicit owners through this registry. A
three-context synthetic identity regression is included in native qualification.
This is an internal registry slice, not production enrolment or a shared quota
allocator. No production RPC routes or personal subscription scheduling have
been added. The rolling release must pass native qualification before promotion.

### Deferred direct assignment admission

An authenticated direct member commission can retain a pending assignment
without creating a native thread when the original worker's ordinary usage is
blocked. The private request receipt binds the brief, native owner and project.
Explicit resume uses that same request and worker, revalidates authority and
native entitlement, and serialises attempts. A changed owner or project is
rejected; uncertain effects require reconciliation. This is not automatic
workforce placement. Cross-member authority and live execution acceptance
remain outstanding.
