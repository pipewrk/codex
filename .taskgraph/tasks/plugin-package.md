---
id: "plugin-package"
title: "Package and accept the minimal supported plugin distribution"
stage: "delivery"
status: "proposed"
priority: "normal"
depends_on:
  - "portable-adapter"
  - "native-correctness"
  - "release-qualification"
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
  - "docs/federated-workers-interfaces.md"
  - ".taskgraph/tasks/plugin-package.md"
---

# plugin-package: Package and accept the minimal supported plugin distribution

## Objective

Deliver the smallest independently versioned integration using supported native plugin/MCP contracts, with stock compatibility where qualified and optional native fixes only where needed.

## Why this exists

Complete the original extraction evaluation and reduce recurring fork maintenance without disrupting existing consumers.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): F02a–F03a; original extraction objective.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Use the qualified native seam and minimal portable adapter. Keep estate identity and communications integrations outside generic Core.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- Installable independently versioned package with stock/optional extension compatibility matrix; no duplicated runtime services; all affected consumers verified.

## Verification

- Clean installation, native discovery, standalone and consented commissioning, upgrade and rollback.

## Work log

19 December 2026 — Not packaged as a standalone plugin yet. Depends only on the actual compatibility, portability and release prerequisites.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Packaging remains open. Compare a single PulseGraph-facing
plugin/product, a separately released provider package, and shared facades
against the joint evidence before choosing. The proposal is not an accepted
merge; do not ship a duplicate independent integration solely because an
older plan anticipated one. No requirement to block existing installations.
