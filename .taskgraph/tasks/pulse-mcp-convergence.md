---
id: "pulse-mcp-convergence"
title: "Cross-examine Codex federation and the PulseGraph native host"
stage: "architecture"
status: "proposed"
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-20"
required_reading:
  - path: docs/federated-workers-convergence.md
    reason: Compare concrete incumbent and receiving interfaces with the other coordinator.
  - path: .taskgraph/decisions/ADR-001-pulsegraph-convergence.md
    reason: Establish candidate ownership and alternatives.
  - path: docs/federated-workers-current.md
    reason: Use exact source and qualification evidence rather than historical assumptions.
write_scope:
  - ".taskgraph/tasks/pulse-mcp-convergence.md"
  - ".taskgraph/decisions/ADR-001-pulsegraph-convergence.md"
  - "docs/federated-workers-convergence.md"
  - "docs/federated-workers.md"
  - "docs/federated-workers-current.md"
  - "README.md"
---

# Cross-examine Codex federation and the PulseGraph native host

## Objective

Agree a joint direction with the TaskGraph coordinator on common product/MCP
surface, lightweight native host and reusable upstream provider integration.
Evaluate actual code, releases and live operations, not just architectural
similarity. Record a proposed component disposition before code migration.

## Acceptance

- Both coordinators compare the exact deployed Codex route and actual
  PulseGraph native-host implementation, current TaskGraph/AIFSD/llm-core
  contracts, schema and release provenance. Distinguish merged, deployed,
  proposed and unqualified work.
- Identify which authority stays native, which state belongs to the host,
  which APIs can be shared and which provider-specific code can move
  upstream. Include real actor and repository context, independently
  accepted sessions, standalone commissioning, exact turn intervention,
  recovery, optional task evidence and review.
- Compare one repository/product integration, shared facade and separately
  versioned provider package using concrete duplication, measured idle/work
  compute, delivery and rollback trade-offs. Select one receiving parity
  slice with the existing TaskGraph producer/runtime tasks.
- Record both coordinators' findings and unresolved disagreements in the
  repository ADR and relevant native task briefs; do not presume human
  acceptance of the merge. Define a reversible migration and exact tests
  before retiring any incumbent route.

## Boundary

This task owns the Codex-side assessment, not changes to TaskGraph's repository
or acceptance status. Existing working services and independent native clients
stay intact. No new authority, additional gateway, or mandatory TaskGraph
dependency. Actual implementation can proceed in already scoped tasks.
