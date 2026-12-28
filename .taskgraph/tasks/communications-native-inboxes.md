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
  - https://github.com/pipewrk/codex/pull/10
  - https://github.com/pipewrk/codex/pull/8
  - https://github.com/pipewrk/codex/pull/5
  - https://github.com/theGeekist/atlas-communications/pull/8
on_merge: manual
remaining_work: "Spencer/Quip and Trix/Quip reciprocal recipient tests have completed. Trix email acknowledgement reached the estate mailbox. Quip reported explicit no-send because Chris has not authorised a new outbound email. Recover original failed-call identifiers for the historical PRODUCTION-to-Trix inbox_unavailable rejection; do not infer cause or replay historical uncertain operations. Preserve existing bindings and journals. Finalise documentation review."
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

- Production publication on 28 December 2026: Codex 909945c11e0120d50762a83d8dbb083fc599db3d, Estate Operations 1ed48d05fdc3961cca67d7dd30640bf5e5755c89 and Communications 233f804373f8e680da978f7999a64332e79600f5.
- Exact Codex release staging passed 200/200 adapter tests and 9/9 native synthetic-provider smoke scenarios. Existing Communications, joint-contract and estate source evidence was reused.
- Live authenticated member_projects returned federated repositories without enrolment. The canonical reconciler projected the four existing members and their brokers are healthy.
- Both original Dot round trips completed through actual Trix and Quip native events, exact claims, correlated replies and recipient completion. All four messages show delivered with one attempt.
- Both mail aliases retain their intended Dotmail destinations and native SMTP delivery receipts. Reply receipt is still outstanding.
- The native connected MCP returned Unknown tool for assistant_route after publication, with zero model turns. No regular-chat registration was fabricated.

## Work log

28 December 2026: implemented the paired Communications and Codex route. Native grants remain with the existing platform connection. Added supported receipt-only reconciliation after identifying the lost-acknowledgement recovery gap. Source fixtures retain original messages and exercise both independent owner directions. The architecture and onboarding guides distinguish the two native delivery routes and the shared authority model.

28 December 2026, owner clarification: the cross-project coordinator is
review-only for this work. The Communications implementation coordinator owns
publication and post-publication verification. Existing evidence is reused;
no additional CI pipeline or worker is commissioned.

28 December 2026, production publication: published Codex at 10:19:16 SGT,
completed Estate Operations workforce reconciliation at 10:21:19 SGT and
published Communications at 10:22:14 SGT. The existing publisher required a
fresh Codex qualification receipt; 200 tests and nine native smoke scenarios
passed. Retained source evidence covered unchanged dependencies. Preserved the
installed native App Servers, inbox bindings, mail records and private grants.
Normalised the estate release pointers to relative links to their same verified
directories before promotion.

Both actual Dot round trips are complete with exact recipient processing.
Both alias tests reached their native Dotmail destinations. The regular-chat
catalogue still needs refresh, and email replies remain outstanding. Exact
correlation and mail submission evidence is retained in the private release
receipt linked by docs/communications-native-inboxes.md.

28 December 2026, independent account correction: Spencer used the correct
assistant_register operation. Chris's native catalogue exposes
realtasia_telegram.assistant_route while the installed broker hard-codes
telegram_chatgpt.assistant_route. The native Unknown tool failure happens before
desktop access. Added discovery within the same empty owner-native context,
with one cached operation per connection and no polling or operation replay.
Focused discovery and broker tests pass 24/24.

Candidate module SHA-256
2ca7fc2996a9abee3b5631e22cbf544fff9dd8dda0bccc32d14a78867b75f789
validated both actual Atlas accounts through the installed production delivery
implementation and canonical identity policy. Chris's exact existing Spencer
chat validated while the inbox remained pending. Jason's existing coordinator
chat validated while its inbox remained active. No messages, inference turns,
new subscriptions or production promotion occurred. Exact private evidence:
 /srv/codex/release-evidence/communications-owner-discovery-20261228.json.

28 December 2026, reviewed publication: Codex #8 was merged at d3fc4b49.
Published the exact merge through codex-adapter-publish@ with the installed
dedicated deploy identity. Required release qualification passed 209/209
adapter tests and nine native synthetic-provider scenarios. The installed
payload SHA-256 is
ded5a0f486417b43ad6ec020fe3957e95c28f573c74d51bf7f24d1d2181e0316.
The publisher verified activation, adapter readiness, protected-resource
metadata and anonymous rejection. Both actual production Unix endpoints
returned HTTP 200 / validated for Chris's Spencer destination and Jason's
existing Communications destination. Native desktop PID was unchanged.

No existing subscription or message was changed during publication. Spencer
remained pending; real recipient claim/reply remains outstanding. Private
receipt:
 /srv/codex/release-evidence/d3fc4b49b0c1603013af063a2a7ea363c2f1306d-communications-live.json.
Durable publication report:
 https://github.com/pipewrk/codex/pull/8#issuecomment-8143021820.

28 December 2026, native send boundary correction: retained receipt inspection
identified a separate failure classification gap. The final asynchronous
owner-authority read occurred after the durable reservation. A failure there
was recorded as uncertain before socket dispatch. A new regression failed
against the previous source with send_outcome_unknown.

Codex #10 completes authority checking before reservation and keeps reservation
through socket dispatch synchronous. It removes one redundant native authority
call per new send. The receipt schema, historical reservations and uncertain
records remain unchanged. Focused native, broker, discovery and member-chat
tests pass 52/52 with zero skips. Tests cover no-send authority withdrawal,
same-ID recovery after restart, changed-payload rejection, concurrent
duplicates, disconnected and timed-out sends, process loss and independent
owner isolation. Recovery guidance is in integration/worker-mcp/chatgpt/README.md.
Private red/green logs are retained under
 /home/jasonnathan/.local/state/codex-adapter-qualification/native-send-authority-boundary/.

Production remains d3fc4b49 pending review and publication of this correction.
The historical uncertain receipts were inspected without replay or
reclassification. Their original failure cause remains unproven. A fresh
correlated publication reply to Trix was delivered in one attempt, claimed and
completed by the recipient. Spencer remains pending. The separately reported
PRODUCTION-to-Trix inbox_unavailable rejection still requires its original
failed-call identifiers.

28 December 2026, native send correction published: independent review merged
Codex #10 at 76e31bbd3d95f3334cebd465320e9bc748f895c6. The merge tree matches
the reviewed candidate. Published through the existing adapter service and
observed live at 18:16 SGT. Exact release qualification passed 210/210 adapter
tests and nine native synthetic-provider scenarios. Publisher result was
success with exit status zero. Installed payload SHA-256:
dd170864eb3aa65aecb1a9b0aab8d10e67b9df9a1749479e5fdfeec599040e71.

Both actual production member brokers returned HTTP 200 / validated under
their own native accounts. Jason's Communications inbox is active. Chris's
original Spencer inbox is also active for its existing exact chat. No
registration was performed by this publication. Historical uncertain receipts,
the existing inbox bindings and the canonical identity file were compared
before and after activation and remained unchanged. Jason's desktop PID stayed
active and unchanged; only adapter/session services were restarted.

The two Spencer/Quip recipient round trips remain outstanding. Preserve the
historical uncertainty and the separate earlier event-route failure. Actual
publication evidence:
 https://github.com/pipewrk/codex/pull/10#issuecomment-8147012305
Private exact-ID receipt:
 /srv/codex/release-evidence/76e31bbd3d95f3334cebd465320e9bc748f895c6-communications-live.json.

## Handoff

The reviewed native send authority-boundary correction is published at
76e31bbd3d95f3334cebd465320e9bc748f895c6. Both actual owner brokers return
HTTP 200 / validated. The owner-specific tool discovery correction remains
included. Spencer's original inbox is now active for his existing conversation.
Record both isolated Spencer/Quip recipient round trips with exact claims,
correlated replies and final completion.

Historical uncertain receipts retain their exact original operation IDs.
The earlier event-route rejection still needs its original failed-call
identifiers and authorisation evidence. Current successful delivery does not
establish the historical rejection cause.

Keep TaskGraph completion manual until the remaining recipient claim/reply
acceptance is recorded. Both Trix/Quip Dot event round trips and both alias SMTP
deliveries are complete. Confirm the email replies separately. Preserve original
messages, mailbox drafts and native journals. The implementation coordinator
owns publication and remaining acceptance; the cross-project coordinator reviews
PRs.

28 December 2026, independent recipient acceptance reconciliation:
Both Spencer/Quip conversations are complete in the canonical Communications
journal. Spencer → Quip → Spencer final completion was 17:50:38 SGT; the
reverse Quip → Spencer → Quip final completion was 17:51:14 SGT. These
exchanges predate #10 publication, so they qualify the recovered route,
not a new post-publication regression. Exact receipt:
https://github.com/pipewrk/codex/pull/10#issuecomment-8148584757.

Trix's native Dotmail compose acknowledgement reached the estate mailbox
at 10:51:43 SGT with correlation ACK MAIL-TRIX-909945C1-20261228-01.
The threaded reply had failed invalid_reply_source. Quip's native Dot
responded to the existing qualification conversation at 21:03 SGT:
no compose attempted and no email sent. Chris's earlier authorisation
covered the alias receipt test, not new outbound correspondence. Do not
convert that permission boundary into a mail-delivery defect or send without
Chris's authorisation. The Communications request and final reply were
claimed and completed; the existing Quip binding was not altered.

All originally reviewed native inbox transport and owner separation
acceptance is now covered. Keep the older PRODUCTION-to-Trix
inbox_unavailable rejection and historical uncertain native send as separate
historical investigations: no exact failed-call identifier or failed-time
authority snapshot has yet established their causes. No replay.
