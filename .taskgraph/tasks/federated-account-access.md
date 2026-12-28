---
id: "federated-account-access"
permid: "pg:4620136c-5425-4789-a7c1-31f48d879fff"
title: "Use estate account authority for repositories and lasting work sessions"
stage: "engineering"
status: review
priority: "high"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-28"
review_links:
  - https://github.com/pipewrk/codex/pull/4
  - https://github.com/theGeekist/estate-operations/pull/18
  - https://github.com/theGeekist/atlas-hub/pull/9
  - https://github.com/pipewrk/codex/pull/6
on_merge: manual
remaining_work: "Review Codex #6, then publish the Codex adapter and trusted
  control hook, Estate Operations and Communications through the existing
  release sequence. Hub is published at 63d6c7e9. Verify actual account
  repository discovery, repeated accepted-session authorisation and native
  recipient delivery. Preserve original account ownership and grant state. Chris
  native acceptance, both Trix/Quip Dot round trips and independent email
  qualification remain outstanding."
---

# federated-account-access: Use estate account authority for repositories and lasting work sessions

## Objective

Make repositories already accessible under an account's Atlas federation and native permissions discoverable and usable through Codex without separate project eligibility enrolment. Reuse the existing Pocket ID, Unix and native account authority. Retain accepted work across ordinary token renewal, with genuine revocation and account isolation enforced. Deliver a focused reviewed adapter change, documentation and exact targeted acceptance evidence.

## Why this exists

Jason reports that manual Codex project enrolment and repeated authorisation prevent productive work. The estate administrator policy already makes native resource ownership authoritative and forbids a second membership or approval policy. Automatic Communications delivery must inherit that same account authority.

## Inputs

- Owner direction in the Communications enrolment recovery conversation:
  inherit Atlas federation and RBAC, make accessible repositories available
  without custom project eligibility enrolment, and remove repeated account
  authorisation from ordinary accepted work.
- Existing repository governance: AGENTS.md, docs/federated-workers.md,
  docs/federated-workers-current.md and docs/federated-workers-convergence.md.
- Installed administrator policy:
  /srv/estate-operations/config/deploy/administrator-policy.json.
- Canonical workforce reconciler in theGeekist/estate-operations.
- Existing Codex identity policy, native project RPC, owner-local brokers,
  accepted-session pins and private runner grant database.
- Existing Hub workforce continuation in theGeekist/atlas-hub.

## In scope

- Adapt the canonical workforce projection into the existing Codex resource
  configuration, including dynamic membership and safe native adapter reloads.
- Discover accessible Git roots under the account's actual Unix authority;
  resolve instructions without native project enrolment or a TaskGraph manifest.
- Reuse or create the exact owner-local native context when accepted work needs it.
- Retain one renewable Pocket ID runner grant per subject across independently
  accepted sessions, preserving native lifetime and explicit revocation.
- Distinguish temporary authentication outages from genuine credential rejection.
- Let the existing Hub continue directly when account authorisation is reusable.
- Document the authority model, release order, recovery and live evidence.

## Out of scope

- A new membership registry, role system, per-account quota or project allowlist.
- Switching provider accounts, granting one member another account's private data,
  changing existing Trix/Quip subscriptions or touching the estate mail route.
- Replacing native App Servers, moving execution to Fedora or commissioning workers.
- Declaring the original Communications acceptance complete from filesystem tests.

## Acceptance criteria

- Accessible estate and personal repository locations appear under the correct
  native UID without separate Codex eligibility enrolment.
- Instruction reads do not create projects; accepted work creates or reuses the
  exact native context with idempotent replay and no arbitrary project selection.
- Existing native project IDs and optional TaskGraph references remain usable.
- Canonical member addition/removal propagates without per-person Codex edits or
  invalidating an unrelated account; own UID/subject reassignment fails closed.
- Repeated accepted sessions use the same account grant; concurrent renewal,
  temporary outages and restart retain authorisation and original native pins.
- Genuine revocation requires fresh account authorisation; one renewal restores
  still-accepted sessions while explicitly closed sessions remain closed.
- Hub first-authorisation and reused-authorisation journeys both preserve the
  exact authenticated subject and accepted session.
- Reviewed releases are published through their existing mechanisms and actual
  account repository/session acceptance is recorded before this task is done.

## Verification

- Codex: npm test in integration/worker-mcp: 184/184 passing, no skips.
- Estate authority: unshare --user --map-root-user python3 -B
  tools/test_codex_authority.py: 11/11 passing. Disposable fixtures exercise
  ownership, atomic projection, no-op reconciliation, concurrent file change,
  missing old-version components, member additions and failed-reload retry.
- Estate workforce: ESTATE_CONTENT_ROOT=/srv/atlas-estate python3 -B
  tools/test_workforce.py: 41/41 passing.
- Estate OPKSSH: python3 -B tools/test_opkssh_policy.py: 12/12 passing.
- Hub: node --test estate-hub/workforce-routes.test.mjs: 8/8 passing.
- All three git diff --check invocations pass; the scoped release sudoers file
  passes visudo -cf.
- Read-only candidate discovery on Atlas: Jason UID 1000 sees 75 repository
  locations; Chris UID 1001 sees 13. Actual root writeability is reported.
  Chris cannot access Jason's private Codex checkout through this adapter.
  Bind-mount paths may refer to the same underlying repository.
- These account observations read no provider credentials, invoked no native
  project mutation and performed no inference. They do not prove Chris's
  independent provider login or the original ChatGPT recipient journey.

- Corrective dispatch regression: long accessible repo:/ references previously
  failed manual dispatch with native_project_id_required and left the background
  runner at zero dispatches. Both paths now pass through the native project
  resolver, exact owner/thread retention and private collaboration continuation.
- Corrective focused command, run in integration/worker-mcp:
  node --test federated-projects.test.mjs workforce-requests.test.mjs
  workforce-collaboration.test.mjs session-runner.test.mjs
  member-work.test.mjs member-activity.test.mjs: 73/73 passing, no skips.
  This includes foreign-account rejection, revocation, duplicate continuation,
  persistent pins and account-grant recovery. Native provider responses are
  fixtures; this is source acceptance, not a live account delivery claim.
- Existing Communications review evidence is retained. This correction changes
  two repository-reference guards and their regression coverage; it does not
  repeat or supersede the merged messaging qualification.

## Work log

28 December 2026: implemented in the three existing owning checkouts. No worker
or additional worktree was commissioned. Canonical workforce projection replaces
manual Codex membership maintenance. Native project creation is deferred until
accepted work. Renewal is serialised per account and preserves rotated tokens
across temporary validation failures. Successful account authorisation survives
temporary activation failure. Expired pending access tokens refresh before
validation. Existing direct work, accepted pins and runtime controls remain.

The guide docs/federated-account-access.md explains the complete flow and the
relationship to Communications. The prior native-chatgpt-delivery task retains
its deployed recipient acknowledgement and replay evidence.

28 December 2026, release follow-up: Codex #4 and #5, Estate Operations #18,
Hub #9 and Communications #8 are merged. Hub is published at 63d6c7e9.
The independent review found an inherited dispatch defect: intake and pins
accepted repository references up to 4,096 characters, but execution still
applied the native-ID 128-character check. The private collaboration envelope
had the same stale check. Both now follow the accepted reference contract.
Exact subject, accepted-session, account, project, thread and receipt checks
remain intact. No live subscription, service or provider account was changed.

28 December 2026, owner clarification: the cross-project coordinator is
review-only for this work. The Communications implementation coordinator owns
publication and post-publication verification. Existing evidence is reused;
no additional CI pipeline or worker is commissioned.

## Handoff

The review coordinator reviews the narrow dispatch correction.
The Communications implementation coordinator owns publication after merge:
Codex adapter and trusted control hook, Estate Operations, then Communications.
The Hub consumer is already published. Continue publication without another
owner confirmation. Verify live account discovery and reused session
authorisation through the existing public paths.

The grant store remains private. New account-level rows cannot be consumed by
an older runner after renewal; preserve them and use a forward fix if required.
The old per-session rows are readable until renewed. Do not restore stale
rotated credentials during rollback.

Remaining original work: publish and qualify the merged automatic
Communications outbox route, Chris's independent native session, both actual
Trix/Quip Dot round trips, independent estate alias email qualification and the
complete onboarding journey. Keep these visible; this task does not close them.
