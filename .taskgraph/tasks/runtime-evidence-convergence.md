---
id: "runtime-evidence-convergence"
title: "Qualify native lifecycle evidence through the shared runtime boundary"
stage: "engineering"
status: "proposed"
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-20"
required_reading:
  - path: docs/federated-workers-convergence.md
    reason: Reuse the TaskGraph live evidence producer and upstream contracts.
  - path: docs/federated-workers-current.md
    reason: Preserve the current native evidence and qualification limits.
  - path: .taskgraph/decisions/ADR-001-pulsegraph-convergence.md
    reason: Compare event producers without introducing another authority.
  - path: integration/worker-mcp/README.md
    reason: Preserve existing receipt and publication semantics.
write_scope:
  - ".taskgraph/tasks/runtime-evidence-convergence.md"
  - "integration/worker-mcp/**"
  - "integration/tests/**"
---

# Qualify native lifecycle evidence through the shared runtime boundary

## Objective

Deliver a low-idle-cost source of task-bound worker progress and terminal
evidence without requiring a coordinator to call member_result. Use existing
native hooks and App Server observations, shared runtime contracts, original
receipt reconciliation and the existing TaskGraph/Pulse evidence consumer.
Coordinate with TaskGraph's live producer and qualified-runtime integration
briefs rather than create a parallel event language.

## Acceptance

- Identify actual installed hook registration, native trust, effective host
  identity, event identity, lifecycle payload and capture coverage. Qualify
  one capture-only lifecycle hook against an isolated real native runtime.
- Assign or correlate exact task/attempt/run/role/phase/operator context at
  dispatch; preserve unbound standalone activity and missing facts. Reuse the
  accepted upstream contract where supported, with exact version and fixture
  provenance. Do not make TaskGraph mandatory for execution.
- A bounded durable event hint wakes exact native receipt readback and
  consented publication; missed/duplicate/out-of-order events and restart
  reconcile without duplicate native effects or stale terminal regression.
  Native result is not human acceptance. No private payload export.
- Prove actual worker activity, terminal observation and publication without
  coordinator polling. Preserve existing direct and delegated operation
  semantics. Qualify capture loss, idle compute, failure isolation and replay;
  telemetry failure does not interrupt engineering execution.
- Compare event-follow and streaming requirements with the provider adapter
  and Pulse workbench. Retain exact native steering delivery separately.

## Boundary

No unbounded listener per worker, hook-based entitlement, automatic lifecycle
completion, or new generic evidence database. Use the existing native store,
journal and receiving port. Cross-examination is a coordination step, not a
new causal prerequisite for current standalone work.


## 20 December — qualified receiving example

The installed 0.178.0 native App Server now exercises its real Stop hook in
an isolated native home using only a synthetic provider. Native hooks/list
discovers the precise declaration, the fixture grants trust through native
config/batchWrite and validates trusted state, then the actual turn writes a
private durable hint. The hook retains only boundary, thread, turn,
deterministic hint identity and capture time; Stop is a wake hint, not
completion. Concurrent identical hints deduplicate; invalid capture location
fails open for the native turn. The native fixture waits for the original
turn completion event and reads the exact owner-bound receipt. A disposable
Git/TaskGraph project verifies the real task revision and source revision;
the existing publication journal, exporter and importer produce needs_review
using a disposable CAS receiver. No invented acceptance, production records
or additional execution.

This closes the native hook feasibility and receiving-fixture portion, not
production integration. Interrupt mapping is unit-tested only. The shared
consumer still needs upstream versions and route receipts, full harness
annotations, production trust/enrolment, durable wake/replay and capture
health, idle measurements and an independent member journey. The standalone
production publisher still observes terminal results on ordinary result calls.
Keep the current deployed release until the shared receiving route qualifies.


## Member-local implementation

The incumbent member broker now has a private event-driven observer,
explicit enrolment and tracked-only capture. A direct member commission
persists its native receipt before tracking; the hook only emits for
tracked threads. Owner-verified native history determines the terminal
observation, not the hook. Startup replays durable hints; exact-turn
mismatch and stale membership refuse readback. The installed binary fixture
proves automatic terminal readback before member_result. 88 integration
tests pass. The first production scope is explicitly enrolled direct
member work; delegated member enrolment, unattended Pulse publication and
upstream consumer integration remain separate. Do not infer human
acceptance or completion of the whole task from this slice.


## Production readback — 20 December

721b6000 deployed to the existing Atlas MCP and member brokers. The actual
owner's native Stop and Interrupt hooks are trusted and enabled; native App
Servers were not restarted. Live authenticated read-only commission
b6e15b92-01e1-4ee9-a738-5a92d3a3165b produced a Stop hint and automatic
exact-turn native-history completion observation before member_result.
Verified readback followed capture by 893 ms. One successful command, no
file changes, needs_review. The authenticated result returned the same hook
observation. This closes the first production owner-local Stop path; do not
claim live Interrupt, independent colleague acceptance or automatic Pulse
publication. Shared runtime/Pulse integration intentionally remains later.


## Host-aware incumbent integration

Keep stable infrastructure host IDs separate from Termix connection
records and subject-to-local-Unix identity. The single ingress candidate
now routes direct member operations with an explicit host selector and
durable per-request host pin. Remote members independently verify the
original resource token at the host-local broker. An offline host never
substitutes another host. The initial Fedora owner receiving path is
separate from delegated workforce and the future shared runtime merger.
