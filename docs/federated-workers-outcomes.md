# Commissioned outcomes, native continuation and coordinator notification

## Commissioning contract — 20 December 2026

The native session audit found six Luna worker threads with 43 started
turns across Atlas and Fedora, and approximately 129 cumulative minutes
between successive worker turns (not wall-clock time). The original
adapter coupled assignment intent to native sandbox restrictions. That
coupling is removed in the deployed 3152ee64 release. The coordinator
contract at 386ca662 gives the complete-outcome guidance both in MCP
initialisation and in the commission/tool schema. The worker receives
the same guidance plus actual executing host context. Keep normal
repository checks, native managed policy, existing member identity and
genuine authorisation authoritative; do not create artificial file or
role gates. Native host execution uses the configured named profile
(default :danger-full-access) with no routine sandbox escalation.
Native profile selection does not confer OS privileges. CLI/desktop
initiation paths must be qualified separately, not assumed equivalent.

A live loaded Atlas worker returned its original :workspace settings
when resumed with :danger-full-access. The native thread/settings/update
operation applied the enrolled profile for future turns, and the next
native resume returned the correct project, checkout, approval policy
and dangerFullAccess sandbox. The adapter now reconciles this case on
the exact original idle thread with current owner/project checks,
an active-goal exclusion, native readback and denial preservation.
It does not rewrite the running turn or issue a replacement worker.

## Native Goals — capability research, not workload policy

The installed Codex 0.178.0 fixture now exercises native goal
completion without a token budget or turn-count restriction. A paused
goal is created on an existing disposable thread with no tokenBudget
parameter and no configured maximum. Activation produces automatic
continuation. The synthetic provider finishes an intermediate turn,
then calls the actual native goals.update_goal tool with status complete.
The fixture verifies two native continuation turns, three provider
responses, terminal goal state and tokenBudget null. The observed native
goal progress counter was 120 while the three independently retained
response records totalled 180 tokens. Goal accounting may be observed
at a different boundary; use native response records for usage
telemetry rather than inferring an execution budget. The earlier
100-token fixture was historical mechanism research, not policy, and
is superseded by this qualification. No live inference or real
credentials are used.

Production commissioning has NOT enabled goal continuation. The current
receipt and hook observer establish an individual native turn, not an
entire multi-turn goal. Before enabling Goals for commissioned work,
retain one authorised assignment/host/member/project/thread binding,
the actual assignment objective (native limit 4000 characters), exact
native goal lifecycle and each continuation turn. No mandatory budget
or turn count has been approved. Do not infer a limit from this fixture.
Check activation versus existing active work, pause/stop, account and
managed-policy changes, duplicate/restart recovery and budget exhaustion.
Use native lifecycle, not a second polling or automatic resubmission
scheduler. Keep assignment evidence, goal completion and independent
human acceptance distinct. Do not publish the first Stop as the
completed assignment when a goal is active. Preserve any explicitly
chosen user budget and existing native policy; do not invent or silently
change workload limits, objectives or workers.

### Native owner defaults — 20 December 2026

Both Atlas and Fedora were updated using the actual owner-local
App Server config/batchWrite operation. Config readback verifies
default_permissions :danger-full-access and approval_policy never.
A new empty ephemeral thread on each host, without a permission
override, independently verified the actual named profile, approval
policy and dangerFullAccess sandbox. No model response was requested
and neither native daemon was restarted. Existing active turns retain
their native settings. Previous user config files were backed up in
each owner's private config-backups directory. No colleague's
configuration was altered. This aligns newly created CLI, remote and
MCP owner work; explicit native or managed overrides still apply.

### Observed workload — 20 December 2026

Read-only transcript accounting of the same six worker threads over
06:28–08:28 SGT: 43 turns started, 40 completed. Mean 7.17 turns per
thread, median 3.5, observed maximum 27. Completed turns consumed
30,560,666 cumulative tokens (mean 764,017; median 539,174; nearest-rank
p90 1,387,789; maximum 4,349,173). Input 30,459,429, of which
29,906,882 cached; output 101,237. Including in-progress turns, the
largest observed thread consumed 23,253,054 tokens. These are native
usage counters, not billable tokens or a representative population
of completed assignments. No counter resets or unattributed usage
were observed in the sample. No production budget or turn limit is
derived from these statistics. A workload policy requires research
and owner direction; measurement does not authorise a constraint.
The 100-token fixture was only a synthetic mechanism test.

### Historical archive telemetry

Read-only analysis of 741 qualified snapshots available through the
existing Conversation History MCP and its backing native capture on
Fedora. Deduplicate by native creator scope and thread ID, then by
thread/turn/response ID. Use owned native token_usage_record usage,
not indexed message chunks or sums of cumulative counters. Exclude
inherited or foreign-thread records. At observation: 627 distinct
threads, 114 repeated snapshots, zero parse errors or conflicting
response usage records. These are archive coverage observations, not
a complete estate census or evidence that every session is a worker.

73 non-Guardian threads: 645 started turns, 548 completed with usage.
Mean 8.8 starts/thread, median 4, maximum 76. Completed turns account
for 4,098,587,135 cumulative tokens (mean 7,479,174; median 2,408,183;
nearest-rank p90 19,500,844; maximum 197,112,665), including 4,002,161,580
cached input tokens and 18,362,126 output tokens. The non-Guardian
population includes interactive and commissioned sessions. A
conservative candidate-worker subset (explicit commissioning marker,
exec origin or named coordinator origin) has 20 threads, 45 started
turns and 37 completed with usage. Seven threads have the explicit
commissioner marker. These heuristics are not complete worker
attribution and must not be used for admission decisions.

554 distinct Guardian threads: 15,817 started turns, 15,806 completed,
15,688 completed with native response usage. Guardian and worker
consumption must be separately reported; approval reviews are not
worker invocations. The searchable history collection preserves source
references and normalized messages; the existing native archive
preserves the actual per-response usage and lifecycle. The ThreadShelf
native adapter already verifies snapshot identity, counts usage records
and excludes raw reasoning from indexing. Reuse that capture boundary
for telemetry instead of creating a second collector or treating
search chunks as execution observations. The observations above do
not derive any token budget, turn limit or execution policy.


### Operational telemetry

Direct owner member_result and the existing owner-local hook observation
now include best-effort usageTelemetry from the original native
token_usage_record, using the exact retained thread and turn, native
session owner, and latest complete usage record. The counters include
input, cached input, cache write input, output, reasoning output and
total. Thread totals are the cumulative counters at that response,
not a sum of previously reported turns. The native history remains
the source of truth for aggregate analytics. No additional capture
daemon, model request, usage gate, goal budget or turn limit is
introduced. Missing, legacy, inaccessible or changing telemetry is
not an execution failure. It must not prevent result publication or
completion. Raw transcript content, provider identity and tokens are
not exported. Delegated sponsors receive no additional account-usage
visibility. Observation uses the existing native read deadline only;
it does not bound the worker. Historical reporting should build on
qualified archive snapshots, not duplicate the archive importer.

## Coordinator wakeup

Native Stop hooks already generate durable owner-local observations.
They do not wake ChatGPT conversations. The existing Atlas
Communications owner-scoped MCP Events and transactional notification
outbox are the intended transport seams, not a reason to introduce
another daemon. Existing workforce Telegram notices go to the human
member, and do not establish model-visible coordinator delivery.

Live 20 December discovery: assistant_inboxes exposes the enrolled
Jason dot inbox only. The platform Automations list_event_sources
action returned HTTP 404 Action not found. The available notify_parent
action resolves the calling ChatGPT thread's existing parent and cannot
choose arbitrary recipient conversations; Codex commission receipts do
not establish that relationship. Do not impersonate a dot or fabricate
inbox enrolment, callback credentials, conversation identity or wake
receipts. A tool-catalogue cache may still show older commission
descriptions after deployment; re-discover through the connected app.

Preferred end-to-end design: explicit coordinator subscription with
current recipient authorisation, pin its address to the accepted
assignment, emit a stable event for verified completion, genuine
blocking or budget/usage stop, then use the existing Communications
delivery machinery and the actual platform event receiver. Deliver only
opaque request/host/goal/event identifiers; authenticated result
readback provides the evidence. Deduplicate transport and consumption,
replay durable undelivered events after restart; distinguish delivery,
wakeup, claim, and review. Goal intermediate turns are not terminal
assignment notifications. Qualify a live event waking the exact
commissioning conversation before claiming delivery. If the platform
does not expose the subscription path, retain the durable observations
and report that boundary. Do not create periodic polling or relay
messages from another member's identity merely to simulate success.

See the owning Communications MCP ASSISTANT-CONVERSATIONS.md and
NOTIFICATIONS.md and the incumbent hook/receipt tests. Shared PulseGraph
runtime integration remains later; no new notification transport is
deployed by this qualification.
