---
id: "native-chatgpt-delivery"
permid: "pg:a30eec19-253e-4e71-9415-2515f48eb8f0"
title: "Deliver messages to existing ChatGPT conversations from Atlas"
stage: "engineering"
status: review
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-28"
review_links:
  - https://github.com/pipewrk/codex/pull/3
on_merge: manual
remaining_work: Publish the reviewed adapter through the existing Atlas release mechanism;
  install the owner user unit and verified vendor payload; refresh and invoke
  the public MCP tools; qualify Chris's own authorised native session. The
  separate Communications bindings, actual Dot round trips and estate mail
  acceptance remain outstanding.
---

# Deliver messages to existing ChatGPT conversations from Atlas

Reuse the existing Pocket ID ingress and per-member native session. No carrier inference, new identity registry, conversation quota, account substitution or changes to Trix and Quip subscriptions. Qualify recipient acknowledgement, restart-safe duplicate handling and denial of cross-member calls.

## Objective

Deliver an owner-authenticated native ChatGPT transport through the existing
Atlas Codex member broker. Each member uses their existing native account and
an Atlas-local desktop process. Preserve exact conversation addressing and
durable duplicate suppression.

## Why this exists

The available regular-chat cloud-task enrolment surface failed before creating
a subscription. A native desktop IPC test reached an existing coordinator
conversation. Jason requires Atlas to own execution and each member to retain
independent identity. Fedora must not be a runtime dependency.

## Inputs

- [Existing architecture](../../docs/federated-workers.md).
- [Broker and ingress contract](../../integration/worker-mcp/README.md).
- [Native transport and operating guide](../../integration/worker-mcp/chatgpt/README.md).
- [Existing release mechanism](../../integration/worker-mcp/deploy/README.md).
- [Communications qualification prototype](https://github.com/theGeekist/atlas-communications/pull/7).

## In scope

- Exact regular ChatGPT read, send and retained-receipt tools in the current
  owner broker and existing Pocket ID ingress.
- Atlas-local native desktop lifecycle using the same native account and
  control socket. No inference carrier or account substitution.
- Versioned adapter packaging, per-member private state, release instructions
  and focused delivery/identity/recovery evidence.

## Out of scope

- Native App Server rebuilds or replacement.
- A second inbox or identity registry, host selector or conversation quota.
- Changes to Trix/Quip bindings, Communications rooms, mail or native callbacks.
- Claiming that the regular-chat cloud-task surface has become available.

## Acceptance criteria

- The public Codex MCP routes each operation only to the authenticated
  member's own existing broker and native session.
- An exact existing regular ChatGPT conversation receives a message and a
  correlated reply from Atlas with zero carrier model turns.
- Concurrent and restarted requests with the same operation ID cannot cause
  duplicate delivery. Uncertain outcomes remain retained.
- Cross-member calls, native-home mismatch and policy withdrawal cannot
  disclose data or dispatch a message.
- The reviewed release preserves existing native daemons, worker/session
  flows and Communications bindings. Each member's live acceptance is recorded.

## Verification

- Focused transport/member/HTTP composition suite: 27/27 passing.
- Full adapter suite: 162/162 passing.
- Native user-unit verification and git diff whitespace check pass.
- Actual Atlas native send received exactly one correlated completed
  acknowledgement: ACK COMMS-ATLAS-DESKTOP-20261228-01.
- Candidate member adapter read the same live conversation.
- Candidate member adapter repeated the completed operation and returned its
  original receipt with duplicate=true and zero native connections.
- The failed direct HTTP send returned 403 and produced no user message.
- Source base 9a493eef includes live adapter release 3746fabf. Their adapter
  difference is documentation and an existing workforce regression test.
- Ingress and both member broker PIDs remain unchanged. No native daemon
  restart or live subscription mutation was performed.

## Work log

28 December 2026: implemented the native transport in the Codex broker slice.
The component includes the Communications prototype's retained-receipt fix.
The unmodified Linux desktop 26.1120.50957 is qualified on Atlas against the
existing native 0.178.0 session. The package and actual receipt are described
in the operating guide; private message IDs and credentials remain outside Git.

## Review

[Atlas broker PR #3](https://github.com/pipewrk/codex/pull/3).

## Handoff

Review the linked PR, then use the existing immutable adapter publisher and
native user-unit mechanism. The Atlas qualification desktop is not a new
public MCP release. The live adapter still serves 3746fabf until promotion.

Outstanding: reviewed publication, refreshed public MCP tool invocation,
Chris's independent native session acceptance, and the separate Communications
enrolment/round-trip/mail work. Merge requires manual acceptance of this task;
it does not by itself prove these remaining live outcomes.
