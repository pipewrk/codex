---
id: "native-reconciliation"
title: "Resolve uncertain native receipts without replay"
stage: "engineering"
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
  - "integration/worker-mcp/member-work.mjs"
  - "integration/worker-mcp/member-work.test.mjs"
  - "integration/worker-mcp/native-worker.mjs"
  - "integration/tests/member-work-native-smoke.mjs"
  - ".taskgraph/tasks/native-reconciliation.md"
---

# native-reconciliation: Resolve uncertain native receipts without replay

## Objective

Provide read-only native receipt reconciliation using original request, thread and turn correlation. Resume or release coordination claims only after authoritative evidence; make unavailable or ambiguous outcomes understandable.

## Why this exists

Persistent claims prevent duplicate effects but the supported operator resolution path is incomplete.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): C02–C03, F04.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Trace native client message correlation and retained receipt. Resolve uncertain effect using existing owner-scoped native readback; never infer nonexecution from missing output or automatically replay.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- Lost response and restart leave one retained attempt; supported reconciliation reports conclusive native result or explicit unresolved state. No arbitrary force-release.

## Verification

- Test native readback, lost response, pending/revoked session and repeated reconciliation using isolated fixtures.

## Work log

19 December 2026 — Durable claims and conservative recovery deployed; conclusive native lookup/operator resolution remains open.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


19 December — actual standalone dogfood under Jason's own native provider
account produced a completed investigative turn, not an implemented task.
MCP readback returned unavailable because the native thread had unloaded and
thread-scoped rate limits returned thread not found. Candidate remediation:
owner-verified cold history, paginated exact clientTurnId reconciliation,
retained receipt and explicit unresolved outcomes; no native replay. Tests
cover missing, duplicate and unavailable history. A lost thread creation
response with no retained native thread ID remains unresolved. Separate
real delivery and independent member acceptance remain outstanding.


19 December — Luna implementation worker completed a real two-turn
assignment under Jason's existing native account, with coordinator
intervention on the same thread. Replaced ownerless resume-file locks
with descriptor-held kernel flock on stable per-request inodes. Native
host tests cover cross-process exclusion, independent request IDs, holder
process death, startup failure and quiescent legacy migration. Interrupted
receipt candidates preserve identity and possible thread correlation;
ambiguous candidates stay unresolved, and a committed turn cannot be
downgraded. The worker passed 25 focused tests; independent host full
suite and installed native smoke are recorded in the release evidence.
Lost thread creation without retained correlation remains unresolved;
no account switching or native replay. Upgrade and rollback require
quiescent incompatible writers, not another authority grant.


20 December — 5b8d0e0d retains the deployed cold-history and kernel-lock
repairs. The remaining narrow gap is a lost native thread/start reply with
no conclusive thread correlation. Compare actual installed protocol support
and upstream receipt contract. Capture-only lifecycle hooks may supply
correlation hints, not authority to replay. Preserve existing durable
receipts and claim semantics; no extra gate.
