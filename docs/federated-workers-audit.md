# Federated workers — audit baseline

Audit of b680e3cb, 17 December 2026. Original response preserved below; visual components represented in Markdown. Progress is maintained separately in [the remediation checklist](federated-workers-remediation.md).

---

I've now completed a deeper source-level pass against `b680e3cb`. This changes my assessment in several important ways.

**The fundamental design is worth preserving. The current implementation is not yet ready to be extracted wholesale into a plugin.** We need to distinguish native correctness fixes from experimental federation code and estate-specific infrastructure.

## 1. Findings requiring remediation

| Severity | Finding | Evidence |
|---|---|---|
| Critical | Production assignment authority is not integrated | MCP commissioning depends on injected resolvers without a production composition |
| High | Account-aware recovery is incomplete | Resume, fork, daemon restoration and revert still have separate native paths |
| High | Ordinary-use admission is narrower than its name suggests | Only two App Server entry points invoke the new admission mechanism |
| High | Durable commissioning receipts are unproven | The current tests use an in-memory authority |
| High | Rolling updates have an admission race | Idle observations precede promotion but do not exclude newly arriving work |
| Medium | MCP error semantics are inconsistent | Replaying a rejected commission returns `isError: false` |
| Medium | Usage reporting loses uncertainty | Unknown spend-control state can be reported as allowed |
| Medium | Packaging relies on an ambient dependency | `ws` resolves from the host's system packages |
| Medium | Release evidence is incomplete | The qualification receipt does not cover all MCP integration tests |

These are findings from the actual source, not a generic readiness checklist.

## 2. Native Rust implementation

### Account ownership

The introduction of `AccountAdmission` is one of our better architectural decisions. It retains the authenticated owner and validates that ownership across asynchronous operations.

However, we currently have two distinct execution paths: ordinary native operations and explicitly admitted account-bound operations. They have not converged sufficiently.

| Lifecycle operation | Assessment |
|---|---|
| Root thread creation | Implemented and qualified |
| Child worker creation | Owner inheritance implemented |
| Guardian policy publication | Account-domain isolation tested |
| Warm resume | Ownership checks implemented |
| Cold resume | Partially qualified |
| Persisted fork | Inconsistent creator validation |
| Daemon restoration | Incomplete integration |
| Paginated revert | Incomplete integration |

Relevant source: [thread_manager.rs](https://github.com/pipewrk/codex/blob/b680e3cb/codex-rs/core/src/thread_manager.rs), [thread_account.rs](https://github.com/pipewrk/codex/blob/b680e3cb/codex-rs/app-server/src/thread_account.rs) and [message_processor.rs](https://github.com/pipewrk/codex/blob/b680e3cb/codex-rs/app-server/src/message_processor.rs).

The problem is duplicated lifecycle policy. Ideally, ownership validation belongs at a common native boundary rather than being independently reconstructed by each request processor.

We should resolve this before relying on a single App Server to host multiple independently authenticated contexts.

## 3. MCP implementation

I reproduced two defects using synthetic fixtures during this audit.

**Commission receipt replay**

Initial rejection and subsequent replay do not have equivalent error semantics.

```json
{
  "status": "ordinary_blocked",
  "isError": false
}
```

**Usage observation**

The backend reports an unknown spend-control state, but the adapter reports ordinary usage as allowed. These states should remain distinct.

More fundamentally, the MCP currently has three separately implemented concerns:

- Authentication of the commissioning principal.
- Resolution of the authorised assignment.
- Execution through the native App Server.

The separation is correct. Their production composition is missing.

The adapter also needs explicit output schemas, bounded request lifetimes, consistent errors, durable receipt reconciliation and native capability negotiation. Hardcoded model selection and estate-specific identity configuration should not live in the portable core.

Sources: [commission.mjs](https://github.com/pipewrk/codex/blob/b680e3cb/integration/worker-mcp/commission.mjs), [tools.mjs](https://github.com/pipewrk/codex/blob/b680e3cb/integration/worker-mcp/tools.mjs), [http.mjs](https://github.com/pipewrk/codex/blob/b680e3cb/integration/worker-mcp/http.mjs).

## 4. Duplication and extraction opportunities

This is where I think we can substantially simplify the implementation.

**Portable orchestration**

Assignment lifecycle, worker communication, receipts and reconciliation.

↓

**Native Codex client**

One reusable, typed App Server transport. Replace our duplicated WebSocket and JSON-RPC clients.

↓

| **Stock Codex** | **Extended Codex** |
|---|---|
| Default supported runtime | Optional qualified capabilities |

Estate-specific identity, project authority and deployment remain injected integrations.

We currently have variations of native RPC clients across commissioning, usage observation, worker discovery and rolling maintenance. Consolidating these will remove a substantial amount of incidental complexity.

## 5. Test integrity

Fresh results from this audit:

| | |
|---|---|
| MCP integration suite | **13/13** |
| Release contract suite | **3/3** |
| Git diff integrity | **Passed** |
| Newly reproduced defects | **2** |

The existing tests demonstrate useful functionality. They do not establish complete production correctness.

In particular, several Rust tests exercise internal account-bound methods directly rather than the public App Server lifecycle that consumers will actually use.

## 6. Remediation sequence

| Phase | Objective |
|---|---|
| A | Consolidate native RPC clients and correct response contracts |
| B | Audit ownership across every lifecycle operation |
| C | Qualify durable receipts, concurrency and crash recovery |
| D | Close rolling-update admission races |
| E | Establish compatibility against unmodified Codex |
| F | Extract portable components and prepare plugin packaging |

**I would not add new product capabilities until phases A–C are addressed.** We have enough functionality to benefit from consolidation now.

This pass inspected the native ownership changes, lifecycle dispatch, MCP handlers, authentication, release scripts and qualification contracts. It was not a complete line-by-line review of all 70 changed files, and I have not rerun the entire Rust suite or modified production code.

The repository remains clean. We should treat this as the beginning of a systematic remediation cycle rather than another architectural expansion.
