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
