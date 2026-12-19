---
id: "plugin-boundary"
title: "Qualify the stock Codex and plugin boundary"
stage: "architecture"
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
  - "integration/tests/**"
  - "integration/contracts/**"
  - "docs/federated-workers-reference.md"
  - ".taskgraph/tasks/plugin-boundary.md"
---

# plugin-boundary: Qualify the stock Codex and plugin boundary

## Objective

Compare release-matched stock Codex with the extended runtime using identical isolated native client and commissioning fixtures. Determine the smallest necessary native patch set and supported plugin extension seam.

## Why this exists

Plugin-first was the original extraction objective. Do not retain native changes solely because they exist; do not remove qualified fixes without equivalent evidence.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): E01–E03; A06; F01a.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Run identical non-inference stock and extended protocol fixtures first; qualify only independently authorised inference where necessary. Inspect actual native plugin/extension loading contracts; distinguish native UI plugins from host extension/MCP integration.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- Version-matched matrix covers project discovery, thread start/resume/result, native admission, plugin loading and optional TaskGraph. Every retained patch has an observed failing stock case or explicit supported requirement; unknown is not a failure.

## Verification

- Use existing release-matched smoke fixtures, typed remote client test and worker-mcp tests. Record binary/source digests and stock/extended outcomes.

## Work log

19 December 2026 — Source inventory complete; stock-vs-extended test and plugin boundary decision remain open.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Compare stock 0.178.0 and the extended distribution
against current member, recipient, continuation and activity fixtures. Also
qualify actual native hook registration/trust and event coverage for the
evidence convergence task. The PulseGraph host and llm-core/AIFSD receiving
contracts are relevant to the choice of integration seam; stock compatibility
can proceed independently. Do not assume that a plugin is necessarily the
final shipping boundary.
