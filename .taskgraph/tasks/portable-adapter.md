---
id: "portable-adapter"
title: "Consolidate the portable native client and orchestration adapter"
stage: "engineering"
status: "proposed"
priority: "normal"
depends_on:
  - "plugin-boundary"
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-19"
---

# portable-adapter: Consolidate the portable native client and orchestration adapter

## Objective

Evaluate the existing typed native client proof against the deployed JS transport; remove test-only or duplicate commissioning paths only after coverage and consumer parity. Package portable orchestration separately from estate identity and deployment.

## Why this exists

Avoid a second gateway, duplicated RPC implementations or an unnecessary maintained fork.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): A04–A06, A08–A10; F01a.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Trace production composition and transport ownership. Compare the upstream Rust remote-client proof with existing JS transport. Evaluate commission.mjs and workforce-binding.mjs, which currently have test-only callers.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- One supported native transport contract; obsolete paths removed only after consumer/fixture equivalence. Native permissions and optional TaskGraph unchanged. No extra resident gateway or entitlement registry.

## Verification

- Run full integration suite, actual client discovery and isolated stock/extended transport tests, including deadlines, cancellation and sanitised errors.

## Work log

19 December 2026 — Typed read-only Rust proof passed earlier; deployed JS transport has not been replaced.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.
