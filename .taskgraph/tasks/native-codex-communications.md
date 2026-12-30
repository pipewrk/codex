---
id: "native-codex-communications"
permid: "pg:01eda19b-0fcb-4e21-b8e0-ed70ad4deaf5"
title: "Deliver Communications messages to existing Codex worker threads"
stage: "engineering"
status: "in_progress"
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-30"
---

# native-codex-communications: Deliver Communications messages to existing Codex worker threads

## Objective

Enable an existing native Codex worker thread to retain a Communications inbox, claim incoming correspondence, and send exact correlated status updates to Trix and other inboxes under its existing authority.

## Why this exists

Estate Work Reuse registered a pending native_chatgpt inbox for an existing Codex worker thread. The regular ChatGPT desktop transport rejects Codex threads; workers already have their own native App Server and Communications MCP.

## Inputs

- Codex AGENTS.md, integration/worker-mcp/README.md, docs/communications-native-inboxes.md and native App Server protocol.
- Atlas Communications mcp/ASSISTANT-CONVERSATIONS.md and mcp/NATIVE-CHAT-INBOXES.md.
- Existing pending inbox sub_4880f7b6c3c944c89bf51ba8e201f373, exact Codex thread 01a2bda1-f24d-74f1-b808-171719df17c3.
- Existing independent review and deployment cadence. No new delegated worker or worktree.

## In scope

- Add native Codex worker thread as an explicit destination kind in existing Communications.
- Reuse a pending failed ChatGPT registration under its original inbox ID, without silently retyping active routes.
- Preserve the existing Pocket ID member mapping, owner-local native account/thread validation, source permissions and account context.
- Keep incoming Codex correspondence pull-only. Preserve historical receipts and unknown-outcome fencing.
- Validate and read current authority for the exact inbox and thread under the original member's native connection on the selected host.
- Preserve bidirectional direct conversations and rooms, native claims and final acknowledgement.
- Provide source, migration, negative and cross-repository contract tests, owner onboarding and reviewed immutable release acceptance.

## Out of scope

- A new Codex worker, thread, inference account, separate Communications registry, webhook impersonation, polling worker or auto-retry of uncertain effects.
- Bypassing native member admission, permission/sandbox configuration, worker-task pause, project policy or the owner of another member account.
- Replacing existing Dot, ChatGPT desktop and Telegram routes; altering Trix or Quip bindings or estate mail.
- Claiming production acceptance from synthetic tests or starting unrelated Codex work.

## Acceptance criteria

- `assistant_register({inbox,thread_id})` validates a genuinely owned native Codex thread with no model turn and reuses the pre-existing pending inbox ID when applicable.
- Exact same-owner/different-owner access, source grant withdrawal and incorrect-account/native destination attempts fail without dispatch or credential fallback.
- A Codex worker can send status to Trix under its own inbox and receive a correlated reply into its existing native thread; claims and completions are in the canonical Communications journal.
- A cold persisted thread may be loaded under native authority before scoped account checks. Validation and incoming correspondence leave inference turns under the worker's existing controls.
- Duplicate IDs and restart preserve the submitted receipt; uncertain effects never silently replay; receipt-only reconciliation never starts a turn.
- Reviewed paired revisions are published with unchanged old routes and real recipient acknowledgement, or any precise acceptance blocker is recorded.

## Verification

- Codex adapter suite: 212/212 passing, including 5 native Codex worker-client tests and 2 new broker route tests.
- Communications suite: 134/134 passing, including 3 migration/direct/negative tests.
- Actual paired Communications HTTP + Codex Unix contract: 3/3 passing, including original pending ID recovery and a worker-to-Trix/Quip exchange with correlated claim and completion.
- Owner-local App Server check on the original native worker: same account, exact thread ID, idle vscode-sourced non-ephemeral thread; latest native turn unchanged, zero new inference.
- Reviewer P2 cold-thread finding reproduced in fixture and corrected: native scoped usage queries require a loaded thread. Cold native resume now precedes scoped identity verification; foreign-owned cold threads still fail before delivery.
- Production publication and real recipient acknowledgement remain to be recorded after independent review.

## Work log

29 December 2026: created the end-to-end deliverable, implemented explicit native_codex support alongside the unchanged native_chatgpt route, reused the existing broker and Communications membership, and added original-ID recovery for the pending worker enrolment. Qualified both component suites and the cross-service Unix/HTTP contract. Independent Codex review identified a cold-thread account-scoped rate-limit bug. Reproduced that native behaviour in tests, resumed the exact cold thread before scoped account verification and preserved no-turn registration. No production service, original inbox row or worker inference was changed during source qualification.

29 December 2026 — Host-aware validation candidate. The live Communications
bridge resolved the caller's subject only to an Atlas Unix broker. The live
Fedora peer correctly excluded the old private handler and the ordinary MCP
transport verified a different resource grant. The candidate keeps the
existing owner socket and adds a fixed-peer, purpose-bound workload assertion
for native Codex validation and current authority readback. The receiver
uses the selected member's existing native Communications connection.

The 36 focused Codex tests passed. An isolated signed transport over
authorized SSH and a Fedora loopback fixture used the real owner-connected
daemons and canonical Communications rows. The original Estate Work Reuse
Atlas row was already active and returned exact current-authority proof.
Both original Fedora registrations remained pending and returned exact
validation proofs on their original saved threads. An authorization request
for a pending Fedora inbox was refused. Production deployment still needs
the per-member Atlas signing credential and its Fedora public trust anchor,
followed by the paired Communications V2 rollout and a real worker-owned
report to Trix.

### 30 December 2026 reliability follow-up

Atlas registration succeeded and Communications queued a worker report.
Fedora's managed daemon was active but the enrolled peer refused connections.
The boot journal recorded deletion of the member socket start job. Offline
default-target verification reproduced the cycle with installed units and
scheduled the job with the candidate pair. The exact worker's saved thread
and scoped account matched on Fedora. Its working root was enrolled without
a thread project ID. Preserve the existing inbox eligibility rule.

Both adapters remain at c5d814493a. No production activation or worker changes.
Qualify the candidate unit pair and adapter per the deployment guide before
retrying the original pending route. Receipt by the recipient and live Fedora
recovery remain unverified. The earlier Atlas observation failures have no
attributable cause in the available evidence.

Review branch `fix/native-read-reliability` against `federated-workers`,
implementation 519e188f67. Focused checks passed (53 Codex, 34 Communications).
GitHub accepted the branch push but denied GraphQL CreatePullRequest for
pipewrk. PR creation remains pending with an authorised publisher.

## Handoff

Independent review of the paired focused PRs, followed by the existing exact-merge Codex adapter publisher and Communications MCP installer. Revalidate the same Estate Work Reuse inbox from the existing connected account using thread_id, not chat_id. Verify the resulting active original inbox, an actual worker → Trix message, the correlated native recipient claim/reply and final completion. Preserve the historical uncertain receipts and unrelated event subscription IDs. Review coordinator reviews; implementation coordinator owns publication after merge.
