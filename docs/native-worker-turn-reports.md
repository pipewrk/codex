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
Recognizable credentials and oversized text are withheld. Before enqueueing,
the broker checks the complete serialized CloudEvent against the Events HTTP
limit of 65,536 UTF-8 bytes. A summary that would exceed that limit becomes a
`withheld` event with the same turn ID and event ID. An already queued payload
keeps its original bytes until broker storage is confirmed. The outbox then
retains the event identity, fingerprint and storage sequence without the
local text payload.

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
reconciliation of pending custody. The broker replays pending publication on
startup or a new native hook wake. Transient publication failures and
unconfirmed storage receipts also schedule one retry at a time after 1, 2,
4, 8, 16 and 30 seconds. The retry reads only the pending outbox and rechecks
the existing route. A denied route or exhausted retry window leaves custody
pending. The native observer cancels the timer on close. The producer runs
no periodic history or usage poll.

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

## Atlas capture repair

A retained owner hook pin used the old `/opt/codex/worker-mcp/releases` spelling
for a release now stored under `/srv/codex/releases`. Node resolves the script
URL through the symlink but retains the original argument. The old entry-point
check treated that invocation as an import and exited successfully without
reading the hook input. Exact-byte tests with the running managed binary
confirmed that the native command started and completed with the old path.
Using the canonical path produced the hint and terminal readback. The CLI
regression covers a directory alias as well as the normal capture checks.

For an existing pin, resolve the old installed script and verify the same
member, immutable release, directory ownership and existing native trust.
Back up the member's hook declaration privately. Atomically replace only the
script path on the exact Stop and Interrupt commands. Read both declarations
through `hooks/list` and use `config/batchWrite` to update their two trust
hashes at the current user-config version. Verify both entries are enabled
and trusted. No daemon or broker restart is needed for fresh managed threads.
Loaded threads may still have their earlier hook snapshot. Coordinate native
configuration refresh with their owners at a safe boundary.

To roll back, compare with the known installed declaration before restoring
the private backup. Use the same native owner to restore and verify the
original two trust hashes. Keep the pinned release and receipts through the
repair and rollback. Do not change unrelated declarations.

The fresh production Atlas qualification after repair produced a native Stop
hint and the broker recorded verified terminal history for the same turn
836 ms later. The original member result returned only the expected final
visible sentence. The local hook event is verified. The Events publisher
credential and paired Communications webhook receipt are separate production
acceptance. Chris and delegated session coverage still require independent
owner-scoped qualification.
