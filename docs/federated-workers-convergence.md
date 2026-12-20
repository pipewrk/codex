# Codex / PulseGraph cross-examination

20 December 2026 — repository-owned technical proposal for the Codex and
TaskGraph coordinators. This document records a common examination agenda,
not an approved merger. The [proposed ADR](../.taskgraph/decisions/ADR-001-pulsegraph-convergence.md)
defines the proposed boundaries; [current implementation](federated-workers-current.md)
defines the evidence available today.

## Current comparison

Codex source and deployed adapter: [5b8d0e0d](https://github.com/pipewrk/codex/commit/5b8d0e0df7ed9d0b4b3be0d931f02c3f596837ce).
Native distribution 0.178.0. TaskGraph's observed Fedora checkout:
`plan/reconcile-native-enrichment-20261220`, now pushed at
[57f6c110](https://github.com/theGeekist/task-graph/commit/57f6c110478d9ef59acbe67d919ed8aab58d69fe)
above the merged [PR #52 baseline](https://github.com/theGeekist/task-graph/pull/52).
The [qualified-runtime integration brief](https://github.com/theGeekist/task-graph/blob/57f6c110478d9ef59acbe67d919ed8aab58d69fe/.taskgraph/tasks/integrate-qualified-native-runtime.md)
is proposed on that branch; the coordinator's migration reconciliation
records prior upstream acceptance while preserving receiving-consumer work.
A pushed planning branch is not merged implementation or a deployed route. The existing
[PulseGraph native host brief](https://github.com/theGeekist/task-graph/blob/fbd8ce8/.taskgraph/tasks/pulsegraph-native-host.md)
records the Rust stdio host, shared repository-context resolver, configured
local roots, six native read operations and Fedora qualification. Its remote
identity/transport/write parity remains distinct work. The active proposal
also includes one PulseGraph/TaskGraph product and plugin/MCP/skills experience.

| Capability | Codex incumbent | PulseGraph/upstream boundary to examine |
| --- | --- | --- |
| Discovery and context | Native projects, shared canonical task reference resolved inside recipient catalogue; worker context includes actual host, member, tools, mode and governing paths. | Native configured repositories and host identity, shared resolver, exact task context; align project references without conflating native UUIDs and graph keys. |
| Commission and accept | Existing authenticated sponsor/recipient session, optional collaboration and evidence scope, durable silent jobs. | Host application composition and existing native task operations; preserve separate recipient decision and provider admission. |
| Execution and continuation | Member broker, native host execution independent of assignment intent, explicit thread/turn and continuation lineage. | llm-core/AIFSD qualified native operations; determine which incumbent adapter code can be replaced and which host-owned state remains. |
| Observe and steer | Exact-turn native history, bounded active notification windows, original recipient relay; durable steer intent. | Provider runtime observations/delivery receipts; common Pulse workbench view and authorised intervention, not direct access to another user's socket. |
| Terminal evidence | Delegated result observation; standalone metadata journal on normal calls, no unattended terminal observer. | Existing TaskGraph run telemetry and empirical-work ledger; provider lifecycle hooks and native history, event-driven source hints and exact reads. |
| Release | Node adapter and Fedora importer independently selected; extended native binary managed separately. | Lightweight Rust host and shared gateway; package parity, actual host identity, idle compute, separate adapter/native release. |

## Code seams to cross-examine

- [worker-context.mjs](../integration/worker-mcp/worker-context.mjs) constructs
  actual executing context and delivery guidance. Compare shared resolver and
  provider-neutral harness annotations; don't copy estate-specific paths into a
  generic provider library.
- [native-worker.mjs](../integration/worker-mcp/native-worker.mjs),
  [member-work.mjs](../integration/worker-mcp/member-work.mjs) and
  [member-activity.mjs](../integration/worker-mcp/member-activity.mjs) provide
  native RPC, project resolution, dispatch, durable receipts and observation.
  The typed Rust proof and historical test-only candidate clients also need
  comparison; production is JavaScript today.
- [workforce-requests.mjs](../integration/worker-mcp/workforce-requests.mjs),
  [member-session-runner.mjs](../integration/worker-mcp/member-session-runner.mjs)
  and [workforce-collaboration.mjs](../integration/worker-mcp/workforce-collaboration.mjs)
  own current accepted-session transport, recipient pinning and delivery intent.
  Preserve private state and idempotency through any change.
- [native-events.mjs](../integration/worker-mcp/native-events.mjs) captures
  bounded native event windows. Codex source already defines SessionStart,
  SessionEnd, PostToolUse, SubagentStart/Stop, Stop and Interrupt hook families
  in [hooks.rs](../codex-rs/protocol/src/hooks.rs) and native hook config/trust
  in [hook_config.rs](../codex-rs/config/src/hook_config.rs). The existence of
  these definitions does not prove hooks are enrolled or that a live hook
  produces a correlated terminal receipt. Qualify those facts first.
- [taskgraph-binding.mjs](../integration/worker-mcp/taskgraph-binding.mjs),
  [standalone-publication.mjs](../integration/worker-mcp/standalone-publication.mjs),
  [taskgraph-pulse-export.mjs](../integration/worker-mcp/taskgraph-pulse-export.mjs)
  and [taskgraph-pulse-import.mjs](../integration/worker-mcp/taskgraph-pulse-import.mjs)
  project verified optional task binding into the existing ledger and Pulse.
  This is a transitional host adapter, not a new permanent portable event schema.
  Compare with TaskGraph's live producer task and upstream native runtime port.

## Questions for both coordinators

1. Can Pulse's existing gateway and Rust host carry the same recipient-bound
   worker operations under independently authenticated host identities, with
   the same refusals and private state, rather than creating another daemon?
2. Which provider-neutral runtime operations and capture/delivery contracts
   are already accepted in llm-core/AIFSD? Identify exact package versions,
   source revisions, qualification receipts, existing fixtures and real
   consumers. Which Codex adapter functions are redundant, and which host
   responsibilities are not represented upstream?
3. Can hook/lifecycle observations wake the existing TaskGraph/Pulse evidence
   trail instead of periodic result checks? Prove native event identity,
   assignment annotation, bounded fail-open capture, restart replay and exact
   terminal reconciliation. Keep native history as the authority for lost
   acknowledgements. Do not conflate telemetry and delivery.
4. What shared MCP tool names, schemas, context/identity and error semantics
   would be retained or translated? Demonstrate native discovery, direct and
   delegated work, resume, steer, revocation, no-capacity and failure isolation
   with the original owner. Standalone and graph-bound work both matter.
5. Where should portable adapter code, host composition and product facade
   live? Compare one repo/product, separately versioned provider package,
   and shared facade first. Record concrete code/operations eliminated,
   idle/working RSS and CPU, deployable artefact size, and rollback behaviour.

## First joint slice

Reuse the existing [live evidence producer task](https://github.com/theGeekist/task-graph/blob/fbd8ce8/.taskgraph/tasks/live-work-evidence-producer-qualification.md),
[ADR-005](https://github.com/theGeekist/task-graph/blob/fbd8ce8/.taskgraph/decisions/ADR-005-current-velocity-and-projection.md)
and [ADR-006](https://github.com/theGeekist/task-graph/blob/fbd8ce8/.taskgraph/decisions/ADR-006-provisional-native-agent-runtime-integration.md).
Choose one opted-in existing worker attempt as the receiving example.
Bind native event identity to task/attempt/run annotations, capture a
lifecycle hint and reconcile the original native receipt, publish the
native ledger evidence and show it in Pulse. Then demonstrate coordinator
intervention through the accepted session. Compare the actual incumbent
and candidate outcomes on the same intended operation. Use synthetic
providers for failure and concurrency tests, and a real independently
authorised journey for the human acceptance evidence. No invented
acceptance or forced account use.

The [runtime-evidence-convergence](../.taskgraph/tasks/runtime-evidence-convergence.md)
and [pulse-mcp-convergence](../.taskgraph/tasks/pulse-mcp-convergence.md)
tasks hold the Codex-side work. Other coordinators own their native briefs.
Keep unrelated changes and existing releases intact. Do not treat this
document as a dependency gate for existing standalone work.


## Receiving fixture checkpoint — 20 December

The Codex side now supplies `native-hook-hint.mjs` and an installed-binary
native smoke path proving the actual trusted Stop hook, a durable exact-turn
hint and independent native result observation. The native fixture also
verifies a disposable TaskGraph/Git binding through the current publication
journal, exporter and CAS projection to needs_review, without publishing
synthetic records to the production workbench. A sink refusal does not
interrupt native execution. This provides a concrete regression fixture for
the joint runtime port; do not interpret it as deployment of a new watcher.
Preserve fail-open, identity and provenance behaviour when replacing the
fixture seam with qualified shared runtime capture and host composition.
