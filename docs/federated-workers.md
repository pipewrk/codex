# Federated Codex workers

Architecture and delivery direction · 20 December 2026

See [Federated Events integration](federated-events.md) for asynchronous notification and receipt boundaries.

We want a collaborative engineering workforce: commission, observe,
intervene, continue and verify independently authorised workers on their
actual hosts. An authenticated commissioner coordinates work, not inference
identities. Native Codex owns authentication, admission, execution,
permissions and persistent thread ownership. Separate member runtimes work
today; a single multi-account App Server is not a prerequisite.

The [current implementation inventory](federated-workers-current.md) is the
authoritative record of what has been built and qualified. The
[convergence ADR](../.taskgraph/decisions/ADR-001-pulsegraph-convergence.md)
and [cross-examination](federated-workers-convergence.md) propose the next
direction with the TaskGraph coordinator, not a decided repository merger.
The original 16 December implementation plan and research remain available
in [the prior architecture revision](https://github.com/pipewrk/codex/blob/5b8d0e0df7ed9d0b4b3be0d931f02c3f596837ce/docs/federated-workers.md)
and [native reference](federated-workers-reference.md).

## Present architecture

```mermaid
flowchart TB
    C["Authenticated MCP commissioner"] --> I["Ingress / durable session and request"]
    I --> O["Own member broker"]
    I --> S["Independently accepted recipient session"]
    S --> R["Original recipient runner and broker"]
    O --> N["Owner-native Codex App Server"]
    R --> M["Recipient-native Codex App Server"]
    N --> E["Original native receipt and observation"]
    M --> E
    E --> I
    I -->|Opted-in task evidence| T["TaskGraph ledger / Pulse projection"]
```

Pocket ID and existing host authority establish the principal and membership.
The recipient accepts a session scoped to its project and brief. Native
admission and project permissions govern effects. Direct member work needs
no TaskGraph binding. Accepted assignments retain owner, project and thread
identity through temporary unavailability, restart, continuation and recovery.
A pending unassigned offer is not a deferred accepted job. No credential
sharing, account switching or quota pooling.

A worker receives grounded context: actual host, user, workspace, effective
mode, available tools and governing instructions. Implementation workers
own changes, tests and repair; they should diagnose apparent environment
blockers and keep independent work moving. A coordinator observes native
activity and can supply context to the exact active turn. Completion of
inference, engineering delivery and human acceptance remain different facts.

## Convergence direction

Pulse is TaskGraph's operational experience. Its existing MCP upgrade
proposes a lightweight authenticated Rust host adapter; our existing
execution and collaboration path is a concrete provider/host integration
to compare with it. The accepted TaskGraph ADR-005/006 boundaries separate
TaskGraph task/evidence identity from upstream llm-core/AIFSD runtime
semantics and qualification. Explore a common PulseGraph-facing MCP
experience, shared context and provider event evidence, rather than add
another orchestration product.

Hooks and App Server events are complementary capture sources. Native
history reconciles missing or ambiguous observations. Durable event hints
should wake existing consumers, with exact readback and replay, not lead to
a perpetual per-worker polling loop or imply acceptance. The
[proposed ADR](../.taskgraph/decisions/ADR-001-pulsegraph-convergence.md)
records candidate ownership, migration alternatives and evidence requirements.

## Production acceptance

The original PA checks below remain evidence targets, not a single global
admission gate. Check each applicable outcome against the current release,
and mark partial evidence explicitly.

| ID | Acceptance | Required evidence |
| --- | --- | --- |
| PA-01 | Independently authorised workers execute overlapping turns | Both native runtime/account references, time intervals and results |
| PA-02 | Correct inference identity and usage | Native identity and account-correlated usage observations, no secrets |
| PA-03 | Cross-member communication | Correlated message or steer, original transcript and response |
| PA-04 | Real collaborative engineering delivery | Assignment, actual artefacts, revisions, tests and review |
| PA-05 | Native shell under assigned authority | Actual command, side effect and denial outside effective scope |
| PA-06 | Independent authentication lifecycle | Native renewal, revocation and failure isolation |
| PA-07 | Cold resume, fork and descendants preserve binding | Candidate restart, resumed/child/fork attribution and mismatch denial |
| PA-08 | Existing native clients and sessions remain functional | Before/after client, history, recovery and rollback evidence |
| PA-09 | Account-specific capacity | Native usage snapshots; unknown and denied remain explicit |
| PA-10 | Revocation/expiry stops unauthorised new effects | Refusal, original receipts retained; cancellation effect independently observed |
| PA-11 | Shared work preserves private boundaries | Authorised shared artefacts/observations; unrelated private history and credentials denied |

Record exact source, runtime and adapter versions, tests, effective identity,
native receipt, side effects and untested cases. No raw private transcripts
or credentials in Git. Do not infer that an old audit finding is closed
because a related fixture passed.

## Delivery and reading

- [Repository plan](../.taskgraph/project.json) and [remaining findings](federated-workers-remediation.md).
- [Native interface research](federated-workers-interfaces.md) and
  [runtime governance](federated-workers-governance.md).
- [Worker adapter contract and qualification](../integration/worker-mcp/README.md).
- [Release and maintenance guide](../integration/README.md).
