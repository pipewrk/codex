---
id: "native-correctness"
title: "Retain only justified native ownership and lifecycle fixes"
stage: "engineering"
status: "proposed"
priority: "normal"
depends_on:
  - "plugin-boundary"
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-20"
required_reading:
  - path: docs/federated-workers-current.md
    reason: Preserve actual release evidence and unqualified boundaries.
  - path: docs/federated-workers-convergence.md
    reason: Compare existing integration seams without presuming a merger.
write_scope:
  - "codex-rs/**"
  - ".taskgraph/tasks/native-correctness.md"
  - "docs/federated-workers-reference.md"
---

# native-correctness: Retain only justified native ownership and lifecycle fixes

## Objective

Qualify remaining native lifecycle, identity and plugin-home changes against the stock/extended comparison. Separate generic upstream correctness candidates from experimental changes.

## Why this exists

Current separate member runtimes may not need single-daemon multi-account patches. Preserve independent authentication and existing thread continuity.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): B01–B10; F02–F03.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Group the 19 native changed paths into account ownership/admission, plugin-store home, lifecycle recovery, test/probe and lockfile deltas. Determine which fixes remain necessary with one independently owned daemon per member.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- Stock and retained patch regressions cover root, child, warm/cold resume, fork, restore, revert, native admission and plugin-home isolation. Each native change has a justified keep/remove/upstream disposition.

## Verification

- Use native release-matched ownership tests and an isolated runtime; no production session migration until qualified.

## Work log

19 December 2026 — Native account-bound changes and earlier test evidence exist. Full single-daemon recovery qualification remains incomplete and is not a prerequisite for separate member runtimes.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Native release comparison still has 19 changed codex-rs
paths (3,127 insertions, 264 deletions). Independent native member daemons
are deployed; reassess each retained patch, not the entire workforce adapter.
Compare exact upstream runtime requirements with the receiving qualified
llm-core/AIFSD adapter; do not discard native protections on a name match.
