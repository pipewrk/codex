# ADR-001: Converge worker coordination with PulseGraph

Status: proposed — 20 December 2026. For joint cross-examination; no cutover,
repository merger, upstream acceptance or new authority follows from this ADR.

## Context

The deployed Codex worker MCP now provides independently accepted sessions,
recipient-owned native execution, durable request/turn receipts, continuation,
activity, steering and optional TaskGraph/Pulse evidence. The PulseGraph
coordinator is evolving the existing Pulse MCP towards an authenticated small
Rust host runtime, using the real repository directory, shared
repository-context resolver and native TaskGraph operations. Both programmes
need context, event-driven worker evidence, local host identity and reliable
delivery. Duplicating their gateways, orchestration, polling or evidence stores
would increase operational cost and lose native semantics.

TaskGraph's [ADR-005](https://github.com/theGeekist/task-graph/blob/fbd8ce8/.taskgraph/decisions/ADR-005-current-velocity-and-projection.md)
owns task-oriented work facts and separates annotations from observations.
[ADR-006](https://github.com/theGeekist/task-graph/blob/fbd8ce8/.taskgraph/decisions/ADR-006-provisional-native-agent-runtime-integration.md)
places provider-neutral native runtime semantics in llm-core and qualification
and composition in AIFSD. The [current TaskGraph reconciliation](https://github.com/theGeekist/task-graph/commit/57f6c110478d9ef59acbe67d919ed8aab58d69fe) carries forward
the maintainer's earlier upstream acceptance (PR #51); actual consumer
replacement still needs package, fixture and receiving-consumer evidence.
Do not confuse acceptance of the upstream direction with completed migration.

## Proposed decision

Use PulseGraph as the common coordination experience and consider one public
MCP surface for planning, worker assignments, observations and interventions.
Reuse its proposed lightweight host adapter and the established shared
gateway wherever measured parity permits. Do not assume a single native
daemon, a single process or one repository is required. Compare integration
in the TaskGraph repository, a separately released provider package consumed
by PulseGraph, and continued separate facades sharing the same runtime and
evidence ports. Prefer the smallest deployment and maintenance footprint that
preserves real member authority and existing consumers. Decide physical code
placement with the other coordinator after the comparison, not before it.

| Ownership | Contract |
| --- | --- |
| TaskGraph | Native project/task identity, revision, causal plan, task/attempt/run correlation, empirical ledger and explicit acceptance. |
| PulseGraph | The TaskGraph operational experience and MCP presentation; show and coordinate work without becoming a second planner or provider authority. |
| llm-core / AIFSD | Native runtime adapter contracts and qualified routes, portable observation/delivery semantics and shared measurement boundary per ADR-005/006. |
| Codex native runtime | Its account, permissions, thread/turn lifecycle, shell effects and native admission, history and steering. |
| Host composition | Actual Unix/member identity, independently accepted assignment binding, durable delivery intent, protected receipt storage, transport and release. |
| Shared context resolver | Applicable instruction ancestry and provenance; not an access grant or task reading index. |

Standalone Codex execution must continue to work without a TaskGraph project
or Pulse. When a task is bound, retain the native graph key, task/repository
revision and attempt/run annotation. A proposal or plan does not authorise a
native effect. Never select a replacement account for denied or uncertain
work; preserve the original recipient and its native session. Native runtime
admission and existing independently authorised session scope remain in force.

## Evidence and intervention

Prefer capture at the actual provider boundary: native hooks for lifecycle
and tool observations where supported; App Server notifications for live
activity and native delivery; retained native history for reconciliation.
Hooks supplement history rather than replace it. A stop hook is not proof
of delivery, and a steer acceptance is not proof of worker acknowledgement.
Bind task/attempt/run/role/phase/operator context before execution. Retain
unknown when an annotation or native fact is missing. Publish bounded,
source-qualified metadata and protected references, never private raw
prompts, reasoning, credentials or unrelated history.

Qualify a capture-only hook using the native hook config/trust and effective
worker identity. The hook must fail open for execution, append a durable
bounded observation/wake hint, and leave exact state retrieval and
deduplication to the existing evidence consumer. It must not send commands,
decide completion, change lifecycle, grant access or spawn inference. Use
startup/reconnect reconciliation for lost events and idle without a polling
loop per worker. Preserve native activity/steering separately; interactive
transcript streaming is not necessary to obtain terminal evidence.

## Cross-examination and migration

Use the [cross-examination packet](../../docs/federated-workers-convergence.md)
as the joint agenda. First compare exact deployed behaviour against native
host and upstream runtime contracts; then qualify one real receiving path
using retained fixtures and independently authorised execution. Compare
idle/working CPU and RSS, delivery and recovery, identity, context, event
coverage, discovery, release and rollback. Do not remove incumbent routes or
move private state until receiving parity is observed. Reuse existing
repositories, native authority and deployment; no new universal scheduler,
entitlement store, duplicate evidence ledger or mandatory TaskGraph gate.

## Consequences and alternatives

A common experience can simplify commissioning and evidence review while
preserving local standalone use. Native provider-specific code may remain
separate behind a portable contract. Directly embedding all broker logic in
the Rust host could simplify distribution, but risks duplicating upstream
provider adapters and coupling identity and release schedules. A shared
facade alone may leave avoidable duplicate transport and orchestration.
Both remain legitimate candidates; cross-examination must establish the
actual remaining differences and select an incremental migration.
