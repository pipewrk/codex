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

## Bounded native Goals

The installed Codex 0.178.0 fixture exercised a materialised disposable
thread with the native max_goal_token_budget set to 100. Native rejected
101, created a paused goal at 100 without inference, and activation
started two automatic turns on the same thread, each with turn_trigger
goal. Synthetic accounting of 60 tokens per response stopped at
budgetLimited with 120 accounted tokens; the budget is a native
accounting-boundary threshold, not an exact per-response hard cap.
The fixture clears the goal and uses no actual account or credentials.
The installed native implementation already supports paused, active,
blocked, complete, usageLimited and budgetLimited.

Production commissioning has NOT enabled goal continuation. The current
receipt and hook observer establish an individual native turn, not an
entire multi-turn goal. Before enabling Goals for commissioned work,
retain one authorised assignment/host/member/project/thread binding,
an explicit finite coordinator budget and objective (native limit 4000
characters), exact native goal lifecycle and each continuation turn.
Check activation versus existing active work, pause/stop, account and
managed-policy changes, duplicate/restart recovery and budget exhaustion.
Use native lifecycle, not a second polling or automatic resubmission
scheduler. Keep assignment evidence, goal completion and independent
human acceptance distinct. Do not publish the first Stop as the
completed assignment when a goal is active. Do not silently refill
budgets, change the objective or switch workers.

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
