# Native worker turn reports

The existing member broker watches its own durable native Stop and Interrupt
hints. The proposed producer also accepts native `turn/completed` on an
existing worker connection and verified terminal history from the normal
`member_result` readback. These are distinct evidence boundaries. Stop may
run before native history is terminal. A disconnected worker RPC can miss
`turn/completed`. The broker checks the original member account, project,
thread and exact turn again before reporting. An intermediate native Goal turn
must be present in the retained Goal lineage. Terminal errors keep their real
status. A result read can recover a missed notification without replaying work.

The hook retains IDs only. The producer reads the last visible assistant
message from the exact verified turn. It omits other assistant messages,
commentary, reasoning, tool output, the hook's raw stdin and transcript paths.
Recognizable credentials and oversized text are withheld. The pending private
outbox keeps the projected message until broker storage is confirmed. It
then retains the event identity, fingerprint and storage sequence without
the local text payload.

## Existing service binding

Keep the installed per-member hook declaration and its native trust. The
current capture path tracks direct member commissions. Enable a member's
producer only with the reviewed `worker-turn-events.json` systemd credential
on the existing member broker. Its fields are `url` for the existing
private Events endpoint, the isolated `codex-stop-*.publisher` role in
`user`, its protected `pass`, the exact dot `inboxId` and the bound
native `ownerFingerprint`. The ingress derives issuer, member and host from
existing authority. The publisher validates the original owner's active
webhook inbox using that owner's existing Communications connection before
each transfer. Jason's binding points to Trix. Chris's binding points to Quip.
The current code enables the Atlas producer only. Setup and acceptance for
Chris require his own native hook trust and inbox binding.

The event uses source `urn:realtasia:codex:worker-turn` and type
`sg.realtasia.codex.worker.turn.ended.v1`. The ID hashes the exact issuer,
subject, infrastructure host, thread and turn. Stop, Interrupt, Completion
and History therefore share the same effect key. Route changes require
reconciliation of pending custody. Reconnect or a new native hook wake can
replay pending publication. The producer runs no periodic history poll.

## Paired Communications activation

The Communications consumer must bind its durable subscription to the
selected member's workload resource, check the exact event source, type,
member and verified dot inbox, and commit one direct webhook delivery intent
under the stable event ID before acknowledging. Reuse the existing
Communications journal and current Trix/Quip callback verification. An ordinary
ChatGPT conversation, intermediate chat and native wake have no role in the
handoff. Keep ordinary native inboxes pull-only. Test producer response loss,
consumer acknowledgement loss, reconnect, route withdrawal, and a wrong-owner
delivery before switching the scoped binding. A broker storage receipt and a
Dot receipt are separate outcomes.

The first live Atlas request completed with the intended visible message and
the production owner webhook was verified. The trusted Stop declaration was
visible, but this request produced no Stop hint or observed Stop receipt.
The installed-binary isolated synthetic-provider smoke did exercise an actual
Stop hook and independent readback. This source slice preserves that
distinction. Production hook occurrence and actual paired Dot delivery need
recorded acceptance before rollout. Delegated session coverage requires
its own native receipt scope. The quota adapter also requires a proven
account-scoped native feed before forwarding quota data outside the broker.
