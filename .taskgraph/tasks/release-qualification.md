---
id: "release-qualification"
title: "Qualify independent plugin, policy and native release lifecycle"
stage: "operations"
status: "proposed"
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-20"
required_reading:
  - path: docs/federated-workers-current.md
    reason: Preserve actual release evidence and unqualified boundaries.
  - path: docs/federated-workers-convergence.md
    reason: Compare existing integration seams without presuming a merger.
write_scope:
  - "integration/**"
  - ".taskgraph/tasks/release-qualification.md"
---

# release-qualification: Qualify independent plugin, policy and native release lifecycle

## Objective

Prove policy-only and adapter-only changes do not rebuild or replace native binaries; exercise maintenance admission, active-work deferral, exact release receipts and rollback.

## Why this exists

The managed package path works, but release fences and complete compatibility evidence are still outstanding.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): P02–P06, A07, D01–D02/D05, F05/F09/F15.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Review native and integration build inputs, rolling admission fence and receipt coverage. Reuse the managed release controller.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- Adapter/docs/policy-only changes do not trigger a native rebuild or replace binary; active-work deferral and rollback proved; exact source/binary/adapter revisions recorded.

## Verification

- Existing release/maintenance fixture suites plus controlled isolated rolling qualification; no production downtime for planning.

## Work log

19 December 2026 — 0.178.0 managed distribution and repeated promotion proven; atomic admission fence and complete release evidence remain open.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Adapter-only releases through 5b8d0e0d, including the
matching Fedora importer, did not rebuild or restart the native App Servers.
Receipt lock migration was performed under confirmed quiescence. These are
narrow operational facts, not proof of an atomic native admission fence,
full binary/policy/adapter release independence or rollback parity. Include
the candidate shared host/portable adapter in comparative release evidence
where it changes the affected operation.
