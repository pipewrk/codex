# Federated Codex workers

**Architecture and delivery plan · 16 December 2026**

Atlas is a shared engineering workforce. An SSO-authenticated commissioner submits project work; independently authorised workers accept assignments through their own runtime and return results. The commissioner coordinates work, not inference identities. Native Codex owns authentication, execution, project permissions and persistent thread ownership. Other worker implementations can implement the same lifecycle. A single native App Server is an implementation option, not an estate prerequisite.

## Architecture

```mermaid
flowchart TB
    Client["MCP commissioner"] --> Identity["Pocket ID workforce identity"]
    Identity --> Assignment["Durable assignment intake"]
    Assignment --> Authority["Existing project and workforce authority"]
    Authority --> Admission["Independently authorised worker acceptance"]
    Admission -->|Accepted| Binding["Retain worker binding"]
    Admission -->|Not available| Pending["Pending assignment"]
    Binding --> Runtime["Worker-owned execution and native admission"]
    Runtime --> Result["Result through original binding"]
```

Pocket ID establishes the commissioning principal and workforce membership. Existing estate authority establishes the project and operation grants; a worker's own admission enforces provider and runtime requirements. TaskGraph may coordinate assignment dependencies but direct commissioning does not require it. Pending unassigned work is distinct from work already accepted by a particular worker. Existing bindings survive temporary unavailability, restart and recovery. Native operating system and application permissions remain authoritative.

## Current implementation

The live MCP endpoint offers explicitly direct member commissioning, native project discovery, pending assignment resumption and result retrieval. Its generic worker lifecycle requires an explicit authority resolver and has no implicit default-worker fallback. The production cross-member resolver and unassigned-work intake have not been activated. Native account contexts, scoped Guardian domains, durable receipts and rolling releases are independent supporting capabilities. Component qualification is not production workforce acceptance.

## What Codex already provides

| Native capability | Our use |
| --- | --- |
| Saved accounts, AuthManager and AuthOwner | Login storage, refresh and identity tracking |
| RuntimeAuthManager and ProviderAuthContext | Account-specific runtime and provider requests |
| NetworkPolicy and managed configuration | Account-bound transport and requirements |
| ThreadManager, ThreadStore and creator metadata | Native lifecycle and persistent identity |
| AgentControl, AgentGraphStore and message board | Worker collaboration and lineage |
| Host admission, reservations and usage accounting | Authorised placement and execution |
| Native executor, goals and queue | Shell work and continuation |
| Managed package lifecycle and recovery | Shared releases and restart |

The [native source reference](federated-workers-reference.md#native-implementation-seams) links each contract to the inspected release and records its limitations. The [native interface review](federated-workers-interfaces.md) records the existing MCP adapter, TOML configuration, YAML authoring examples and schema contracts for future estate integration.

### The remaining integration

The 0.178.0 release can save two independent logins, but its switch validator still accepts only the active session. The feature `chatgpt_account_switching` is disabled by default. It is not a concurrent worker selector.

Stock Core accepts an explicit AuthManager for resume. Our patch adds explicit root and fork paths, but ordinary RPC and some descendant/recovery paths still use default or parent selection. The stock App Server constructs its extension registry in Rust; we have not found a configuration-only injection path for arbitrary external Rust implementations.

Each native worker resolves its own managed configuration, network policy and transport. Credential ownership remains internal to the runtime. The native provider and several extensions already consume thread-scoped authentication. Other paths, including first-party usage reads and cost telemetry, need account-attribution checks.

Reuse the existing contracts before introducing new storage, protocol fields or services. Preserve immutable creator provenance. A small compatible patch is preferable to an elaborate adapter that duplicates native behaviour.

## Implementation plan

The [first native Core patch](https://github.com/pipewrk/codex/commit/7a0a9dd54ff4ee454d6b6541d50f273e99a5e4dd) is merged and deployed. The native account-bound lifecycle implementation now covers root creation, legacy fork, unloaded resume and reference-backed fork. Real in-memory lifecycle and disk-backed legacy regression evidence is recorded in the reference. Reference-backed fork, App Server context, stored-owner resolution and plugin-home projection passed their focused tests. Revision 0ff79848 is the qualified native implementation baseline, now packaged by 2d25a273. The 8c304fcb qualification stopped on test assertion compilation. The following retained-admission and Guardian-domain implementation corrects those assertions and enters qualification. The live dispatcher still uses the default owner; external selection and account-aware policy refresh remain to implement. No public federation API is enabled.

### 1. Qualify the native baseline

Use release-matched 0.178.0 fixtures and the existing upstream tests. Run the dual-provider baseline, qualify MultiAgentV2 and the message-board backends, and identify which extension contracts stock App Server actually activates. Retain the now-passing delegated shell test as a baseline and qualify the real assignment boundary.

**Evidence:** Native test results, a stock-versus-extension capability matrix and a justified integration choice. Record source revision, toolchain and candidate digest. Keep production workers undisturbed.

### 2. Establish independent account contexts

Start with two synthetic managed identities in one ThreadManager. Reuse saved-session storage where it supports independent grant ownership; otherwise use the existing independently authorised credential homes. Exercise refresh, distinct managed policies, account-bound transport and targeted revocation. Use native single-owner refresh coordination rather than copying live credentials.

**Evidence:** Overlapping fixture inference, correct attribution, independent renewal and failure isolation. Qualify native saved-account enrolment and its two-login limit before adopting that store; independent existing homes have already supported real tests.

### 3. Bind native threads to accounts

Connect authorised account resolution to root start, cold resume, fork and automatic recovery. Reuse creator metadata where sufficient. Check credential-bearing extensions and preserve account-specific policy. Introduce only the missing native integration.

**Evidence:** Two overlapping authorised native turns through the candidate worker interface, with correct identity and usage attribution.

### 4. Make workers collaborate

Give two workers a shared project assignment. One can implement a component while the other develops acceptance tests. Exercise native messaging, steering, cancellation, child creation, handoff, shell execution and durable recovery. Preserve the original assignment grant throughout.

**Evidence:** A working artefact, tests, source revisions and native thread references; actual shell results; permission-denial and revocation checks.

### 5. Connect workforce commissioning

Commission an assignment independently of the worker executing it. Resolve eligible workers through existing estate authority, then accept a new assignment under an independently authorised worker's native admission. Retain the worker binding once accepted. If no authorised worker accepts, distinguish pending unassigned work from deferred work on an already bound worker. Do not change existing bindings or repeat uncertain submissions. Native provider requirements and project grants remain authoritative.

**Evidence:** Real authenticated MCP commissioning, a worker's independent acceptance and completed native result, original-binding result retrieval, concurrent duplicate suppression, and explicit denial/revocation evidence. See the [workforce contract](federated-workers-reference.md#worker-allocation).

### 6. Deliver through the managed runtime

Publish a complete native package through the existing release cycle. Verify both hosts, CLI/TUI, Desktop/mobile connections, session continuity and rollback. Exercise account-aware recovery and maintenance with active goals, queued messages and child workers.

**Evidence:** The actual candidate runs on both hosts. Existing primary sessions remain usable; both eligible accounts collaborate without changing their identities. Record whether stock Codex was sufficient or a patch was required.

## Production acceptance

The production workforce milestone requires a complete authenticated MCP assignment-to-result journey. The following eleven native and estate acceptance checks remain open at their full scope. Real Core inference, real in-memory lifecycle, disk-backed legacy regression and deployment evidence establish partial completion of PA-01, PA-02, PA-07 and PA-08. They do not establish a production dual-account RPC journey or the other authority and collaboration guarantees.

| ID | Acceptance | Required evidence |
| --- | --- | --- |
| PA-01 | Two independently authorised workers execute overlapping turns | Worker and runtime references; both thread/turn IDs, overlapping time intervals and successful results |
| PA-02 | Inference identity and usage are correctly attributed | Independent native identity observations; account-correlated request and usage evidence without secrets |
| PA-03 | Native worker communication functions across accounts | Correlated message, steer or follow-up; recipient transcript and actual response |
| PA-04 | Workers complete a real project assignment together | Assignment reference, project artefacts, revisions, tests and successor evidence |
| PA-05 | Native shell execution succeeds under the assigned grant | Actual command result, target identity and expected side effect; denial outside scope |
| PA-06 | Authentication lifecycle is independent | Native refresh evidence for both accounts; logout/revocation/failure isolation and no cross-account refresh |
| PA-07 | Cold resume, fork and descendant execution preserve binding | Candidate restart, both resumed turns, explicit child/fork attribution and mismatch denial |
| PA-08 | Existing primary sessions and native clients remain functional | Before/after client and transcript checks, native communication, recovery and rollback rehearsal |
| PA-09 | Capacity observations remain account-specific | Two native usage snapshots, timestamps and account references; unknown/denied cases |
| PA-10 | Assignment expiry and revocation prevent new effects | Revoked grant rejected, executing descendants stopped where required, no unauthorised side effects |
| PA-11 | Project sharing preserves private boundaries | Shared authorised artefacts and transcripts accessible; unrelated history, credentials and unassigned resources denied |

A qualification receipt should name the candidate commit and binary digest, source baseline, test environment, observed process and socket, redacted account aliases, thread and assignment references, start/end timestamps, outcome and links to relevant native artefacts. Record failed and unrun checks explicitly. Never store credentials, bearer headers or raw private transcripts in the public repository.

## Operations and recovery

The [release guide](../integration/README.md) is the operational entry point. Atlas and Fedora use the same complete Linux x86_64 package and retain independent runtime state. The coordinator checks releases every 15 minutes, steers active workers to checkpoints, waits for native idle, promotes the package and resumes acknowledged unfinished roots.

The first live promotion had no loaded workers. Checkpoint recovery has passed a synthetic RPC test, not a live assignment. Native goals and queued work can dispatch during idle, and stock admission closure is not atomic with the coordinator's idle observation. These are explicit maintenance tests, not reasons to replace native lifecycle management.

On failure, distinguish unavailable authentication, denied usage, expired grants, execution errors and transport closure. Reconcile external effects before retrying; a native interrupted turn does not establish that its side effects were cancelled.

## Further reading

- [Native source findings and qualification evidence](federated-workers-reference.md)
- [Cross-host release and maintenance guide](../integration/README.md)
- [Release-aware feature policy](../integration/feature-policy.md)

The Atlas coordinator owns capability federation, personal connections and service-side escalation. Codex continues independently with native account admission and lifecycle; shared capability integration will be qualified jointly, not used as a dependency for unrelated Core changes.
