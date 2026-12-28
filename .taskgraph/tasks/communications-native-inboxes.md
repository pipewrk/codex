---
id: "communications-native-inboxes"
permid: "pg:9696a2d6-50ad-4cd4-beae-c63dab98d25e"
title: "Deliver Communications inbox messages to each owner's existing ChatGPT
  conversations"
stage: "engineering"
status: review
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-28"
review_links:
  - https://github.com/pipewrk/codex/pull/5
  - https://github.com/theGeekist/atlas-communications/pull/8
on_merge: manual
remaining_work: Reviewed publication of the paired Codex and Communications changes, the
  reviewed Communications socket-group unit update, refresh of each owner's
  existing app, real recipient claim/reply through each independent native
  account, original Trix/Quip Dot round trips and independent estate email
  qualification. Preserve live inbox IDs and native journals; do not resend
  uncertain operations under replacement IDs.
---

# communications-native-inboxes: Deliver Communications inbox messages to each owner's existing ChatGPT conversations

## Objective

Deliver an existing Communications inbox's messages to its owner's exact regular ChatGPT conversation through the Atlas Codex broker. Use the same Pocket ID authority and native connected MCP. Preserve the established event inboxes, rooms and claim/reply lifecycle.

## Why this exists

The Atlas native desktop transport works, and workers already have their owner's connected MCPs. Automatic outbox delivery was the remaining integration gap. The regular-chat native task attempt failed validation before a subscription was created. An independently owned native route lets regular conversations collaborate without requiring Trix to forward traffic.

## Inputs

- AGENTS.md and integration/worker-mcp/README.md.
- docs/federated-account-access.md and the merged account-authority adapter.
- docs/communications-native-inboxes.md and integration/worker-mcp/chatgpt/README.md.
- theGeekist/atlas-communications: mcp/ASSISTANT-CONVERSATIONS.md and mcp/NATIVE-CHAT-INBOXES.md.
- Existing native-chatgpt-delivery work and its retained Atlas recipient acknowledgement.
- Jason's direction: existing identity and policies, Atlas execution, no new roster, quota or roles, no worker delegation, preserve live Trix and Quip bindings.

## In scope

- Add a native destination kind to the existing Communications inbox table and dispatch through the existing outbox.
- Register, inspect, rename, retire and revalidate an exact owned route; reconcile the original native receipt without another send.
- Verify recipient authority through the broker owner's existing native Communications MCP connection.
- Use the existing per-member Unix socket, native desktop transport and durable receipt journal.
- Qualify same-owner distinct inboxes, independently owned recipients, rooms, restart, duplicate suppression and interrupted lifecycle operations.
- Publish paired focused PRs and document the complete onboarding, release and recovery journey.

## Out of scope

- New identity registries, roles, project enrolment gates, conversation quotas or model workers.
- Replacing native App Servers, moving execution to Fedora or copying account credentials.
- Modifying existing Trix/Quip subscriptions, Telegram consumers or estate mail routing during source implementation.
- Claiming that a cloud-task subscription or real recipient acknowledgement exists from synthetic evidence.

## Acceptance criteria

- An authenticated owner can register one exact regular ChatGPT destination and repeat the operation without another active route.
- Pending validation, rename, retirement and re-enrolment retain canonical inbox identity and history.
- Each broker independently verifies issuer, subject, route and exact recipient message through its own connected MCP.
- Same-owner inboxes and independent owners exchange correlated messages with atomic claim, reply and final completion.
- Rooms use the existing per-recipient outbox across event and native chat routes.
- Restart and uncertain dispatch never create a replacement native send; confirmed original receipts reconcile through a supported operation.
- Reviewed publication and real recipient claim/reply are recorded separately for each owner.

## Verification

- Codex adapter npm test: 199/199 passed, no skips.
- Communications npm test: 131/131 passed, no skips.
- Cross-repository integration/native-inboxes.test.mjs: 2/2 passed through actual Communications HTTP and Codex Unix handlers with synthetic native accounts/providers.
- Root-owned projection and socket checks: 4/4 passed with unshare --user --map-root-user; host ownership unchanged.
- Codex entrypoint syntax, Communications release shell syntax and git diff checks passed.
- Communications systemd unit validation returned zero; it emitted existing unrelated host-unit warnings.
- Existing installed Atlas App Server read Communications get_profile through Jason's native connected account in an empty context with zero model turns.
- No live inbox mutation, new real message, deployment or native daemon restart was performed for this source slice.

## Work log

28 December 2026: implemented the paired Communications and Codex route. Native grants remain with the existing platform connection. Added supported receipt-only reconciliation after identifying the lost-acknowledgement recovery gap. Source fixtures retain original messages and exercise both independent owner directions. The architecture and onboarding guides distinguish the two native delivery routes and the shared authority model.

28 December 2026, owner clarification: the cross-project coordinator is
review-only for this work. The Communications implementation coordinator owns
publication and post-publication verification. Existing evidence is reused;
no additional CI pipeline or worker is commissioned.

## Handoff

Codex #5 and Communications #8 are merged. The review coordinator reviews
the outstanding Codex #6 dispatch correction. The Communications implementation
coordinator owns publication after merge: Codex and its trusted control hook,
Estate Operations, then Communications. Continue without another owner
confirmation. Apply the reviewed Communications supplementary socket group
through its existing canonical unit and installer, then refresh each owner's
existing app.

Reuse the qualified source evidence. Keep TaskGraph completion manual until
real recipient acceptance is recorded. Chris's own native account acceptance,
the original Trix/Quip Dot round trips and independent estate email qualification
remain outstanding. Do not resend an uncertain operation under a new ID.
