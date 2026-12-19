---
id: "commissioning-acceptance"
title: "Qualify deployed commissioning and recovery with independent members"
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
  - "integration/tests/member-work-native-smoke.mjs"
  - "integration/worker-mcp/*test.mjs"
  - ".taskgraph/tasks/commissioning-acceptance.md"
---

# commissioning-acceptance: Qualify deployed commissioning and recovery with independent members

## Objective

Verify current connector discovery and one independently authorised bounded project assignment through result, recovery, optional TaskGraph evidence and human review. Preserve standalone commissioning and accepted work through transient unavailability.

## Why this exists

Production adapter is deployed and fixture-qualified; actual independent member acceptance remains outstanding. No new permission registry or per-job prompt.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): C01/C04, D04/D05, PA-04, PA-09–11; estate J10.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Use existing individually authorised member session, native project grants and one bounded task. Verify connector discovery, offer, decision, dispatch, result, optional evidence and human review. Exercise waiting and original-owner renewal without real quota exhaustion.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- An actual participant-authorised native result and readback; duplicate suppression, revoked access denial and retained task identity; TaskGraph optional. The estate journey keeps its native predecessor dependency.

## Verification

- 84 existing integration tests; installed native smoke, authenticated discovery and independent live journey evidence.

## Work log

19 December 2026 — Deployed adapter 2933b24f; fixture-tested queue, recovery, task binding and claims. Live independent recipient run pending.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Current baseline 5b8d0e0d: 84/84 integration tests,
installed-binary synthetic recipient collaboration and actual own-account
native worker implementation. Actual authenticated independent recipient
acceptance, original-recipient project mapping, concurrent work attribution
and human review remain open. Exercise the current 30-operation surface and
latest argument discovery. No capacity-exhaustion test against a real account.
Qualify existing routes while the convergence proposal is examined; this is
not a requirement to wait for PulseGraph migration.
