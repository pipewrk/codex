# Native worker MCP adapter

Live resource: https://codex.realtasia.sg/mcp. Issuer: https://id.realtasia.sg.
The existing Pocket ID resource uses its exact delegated scope
`urn:realtasia:codex:workers` plus `openid` and `groups`. The unprivileged
credential-free ingress verifies the bearer and current workforce membership.
Each per-member broker independently verifies the original token and subject.

## Work and chat titles

On a new direct `member_commission`, supply a short, non-sensitive
`assignmentTitle` such as `Repair inbox registration`. It appears in the
native catalogue as `Work · Project · gpt-6-luna high · Repair inbox registration`
when those settings are effective. Omit it on continuations. The same
request ID retains its label across pending resume and replay. Without a
label, the broker uses the TaskGraph task slug or the mode and a request
reference. It never copies the brief into a title.

Naming is a best-effort metadata write after acceptance. Existing names,
continuations and ordinary chats are left alone. Search for `Work ·` to
distinguish commissioned threads. Source and originator are unreliable for
this purpose. For exact catalogue checks use `includedThreadIds` on the
original host without narrowing sources to exec and appServer.

## Direct worker selection

Use `member_capabilities` with the intended hostId to see that owner's visible
native models, supported efforts, execution profile and CLI names observed
in the broker PATH. CLI visibility cannot establish credentials or capacity.

For a direct owner commission, optionally supply both `model` and `effort`
on `member_commission`, for example `gpt-6-luna` and `high` where listed.
Omit both to use native defaults on a new thread or inherit selection on a
continuation. A changed pair conflicts with replay of the same request ID.
Pending resume retains the selection. The broker checks current catalogue
membership and verifies the effective settings before submitting inference.
Compare `requestedModel` and `effectiveModel` on the receipt when present.
An unsupported pair or a native mismatch stops submission. These controls
do not alter account placement, delegated session grants or permissions.

## Regular ChatGPT conversations

The [native ChatGPT transport](chatgpt/README.md) adds owner-local read, send
and durable receipt operations to the existing member broker. The qualified
write path uses an Atlas-local Linux desktop attached to the existing native
account. Each member retains independent authority and state. Public rollout
and independent member acceptance are recorded with the owning task; no native
cloud-task enrolment or Communications subscription is implied.

## Communications inbox delivery

The [Communications integration](../../docs/communications-native-inboxes.md)
connects the canonical inbox outbox to each existing owner-local broker. It uses
the owner's connected Communications MCP to verify the route and message.
The paired Communications release adds registration for exact regular ChatGPT
destinations. Existing event inboxes, worker permissions and resource grants
retain their own contracts. See that guide for rollout and live acceptance.

## Federated account access

The [account authority guide](../../docs/federated-account-access.md) describes
the candidate adapter for automatic repository availability and reusable account
authorisation. It consumes the existing estate workforce and Unix permissions.
Native work contexts are created when accepted work needs them. The guide also
records the three-repository deployment order and grant-store compatibility.

## Responsibilities and current deployment

The [current evidence inventory](../../docs/federated-workers-current.md)
records the deployed adapter revision, qualified capabilities and remaining
limits. The live resource currently composes authenticated ingress, per-member
broker and original-recipient session runner:

- `estate-ingress.mjs`, `ingress-tools.mjs` and `workforce-requests.mjs`
  route authenticated direct work and independently accepted sessions/jobs.
- `estate-member.mjs`, `member-work.mjs`, `member-session-runner.mjs`
  and `native-worker.mjs` retain native account/project/receipt and execute
  under the actual member's existing native authority.
- `worker-context.mjs` supplies actual environment and outcome guidance;
  `member-activity.mjs`, `native-events.mjs` and
  `workforce-collaboration.mjs` observe or steer exact native turns.
- `taskgraph-binding.mjs`, `standalone-publication.mjs` and
  `taskgraph-pulse-{export,import}.mjs` project optional verified evidence.
- `commission.mjs`, `workforce-binding.mjs` and restricted native inspection
  remain earlier candidate/test seams, not an alternative deployed executor.

Direct member work selects an accessible repository or its existing native
project. Review and implementation describe the assignment's intent. Both use
the configured native host execution profile. The accepted recipient session
pins owner/project,
permits durable jobs and continuation, and can opt in to collaboration and
TaskGraph evidence. Native execution and project grants remain authoritative.
A temporary capacity denial does not switch accounts or replay an uncertain
effect. Actual independent colleague acceptance is still outstanding.

See the later operation-specific sections for request fields and examples.
The earlier dated implementation notes are chronological evidence, not
current capability restrictions. The [convergence proposal](../../docs/federated-workers-convergence.md)
compares these existing seams with the PulseGraph native host and upstream
runtime contracts; it does not change the deployed API.

### Deployment-owned identity policy

The root-owned `/etc/atlas-codex/identity.json` retains the existing Pocket ID
resource and exact delegated grants. When federation is activated, the estate
workforce reconciler derives its members, administrator group and policy path
from canonical authority. `identity.example.json` remains a deployment template.
It is not an additional membership registry.

The directory and regular file must be root-owned with no group/other writes.
The ingress and member brokers verify the original token and current projection
independently. Membership changes are read live. Changes to the authentication
contract require an adapter reload through the fixed installed hook. See the
account authority guide for rollout and recovery. Keep live identifiers and
credentials out of the portable package.


## Qualification and acceptance

Run `npm ci --ignore-scripts` and `npm test` in this directory. Run
`node integration/tests/member-work-native-smoke.mjs /usr/local/bin/codex`
from the repository root to verify direct and explicitly bound native
commissioning, pending/resume, completion, result retrieval, and idempotency
with isolated synthetic provider responses. No live inference is used in
that harness.

Production workforce acceptance requires an actual authenticated MCP
commission through the deployed resource, independent worker authority and
admission, completed native execution and result retrieval through the
retained worker. Verify duplicate suppression, denied admission, revocation
and recovery through the same route. Passing component tests does not close
this milestone.


## Dated implementation and operation notes

The dated entries below retain their original qualification boundaries; consult
the current inventory and later operation sections for deployed behaviour.

### Workforce authority contract — 18 December

The workforce resolver now requires the canonical accepted assignment to
bind issuer, commissioning subject, project ID, request ID, SHA-256 of
the exact accepted brief, worker ID, opaque owner reference, authority
revision and expiry. Claim/read adapters must obtain these from the
existing independent assignment acceptance authority, not synthesise a
grant from the request. The runtime resolver must attest real assignment
scope. After resolving the worker, the coordinator re-reads the canonical
grant and rejects changed or withdrawn authority. Existing bindings
remain fixed. Direct member commissioning keeps its original semantics.

Qualification: all 39 MCP tests passed, including changed brief,
missing digest, changed revision and withdrawn grant denial. The
installed native binary passed the existing direct/bound commissioning,
pending/resume, result and duplicate smoke using a disposable DynamicUser
unit with PrivateNetwork and synthetic provider credentials. No live
inference, entitlement changes, new worker grants or production broker
activation were performed in this slice.

The live member broker still constructs createDirectMemberWork only.
Production workforce acceptance requires a real independently authorised
assignment authority and an execution identity whose provider permits that
work. Neither a workforce login nor the existence of another personal
runtime supplies those prerequisites. Do not synthesize accepted grants,
automatically place exhausted personal work under another identity, or
treat this fixture as proof of a live cross-member commissioning path.


### Voluntary workforce request intake

The existing protected ingress also supports a provider-neutral colleague
handoff. An authenticated member explicitly addresses a new project request
to another enrolled member, who independently confirms that they are
authorised to undertake the project work and personally accepts or declines
it. Only the sender and named recipient can read the brief or shared report.
The original recipient and brief are immutable, including after failure.
A completed or failed request is terminal. No automatic worker placement,
inference invocation, entitlement query, credential selection or transfer
of exhausted work occurs through this interface.

- workforce_members: enrolled workforce aliases, not account capacity.
- workforce_request: stable request UUID, named recipient, project reference
  and explicitly shared brief; initial status pending.
- workforce_inbox / workforce_read: participant-scoped status and result.
- workforce_accept: recipient's explicit acceptance or refusal.
- workforce_report: accepting recipient reports completed or failed work.
- workforce_cancel: sender withdraws an unaccepted request.

This is a communication and acceptance receipt store (SQLite in the existing
ingress service's private systemd StateDirectory), not a project permission
grant, native execution receipt or substitute for TaskGraph. The project
reference is supplied by the sender and is not itself an ACL. Existing
TaskGraph and native service/project authorities remain authoritative.
A worker independently undertakes authorised work using their own interface;
the report is voluntary and not independently verified native output.
No automatic execution or quota-based scheduler is exposed.

The ingress uses the existing official stateless MCP SDK. Own-runtime tools
forward only the original authenticated caller's bearer to their own existing
broker, which independently revalidates it. No token is retained in SQLite.
The shared request tools remain usable if the caller's native broker is
unavailable. The new fixture covers restart durability, duplicate requests,
immutable recipient and brief, recipient-only acceptance and result,
third-party denial, withdrawal, and the actual SDK/Unix broker composition.

### Human work inbox — 18 December

The protected Hub can present the existing voluntary requests through
`/resources/workforce`. The collaboration-only Unix socket
`/run/atlas-workforce-hub.sock` accepts only the exact current Hub client,
issuer, audience, scopes, enrolled subject and live membership; it never
calls a member broker and never accepts a Hub token on the Codex MCP.
The recipient sees the immutable brief and submits an explicit same-origin
accept or decline. A five-minute, single-use challenge binds the exact
request, recipient subject and brief digest; the SQLite transaction records
the decision and its service-attested provenance atomically. MCP participants
read the same decision receipt; old rows are not retroactively attested.
Work assignments retain their identity and remain pending until explicitly
accepted, declined or cancelled, including across broker restarts. Only the
short-lived approval challenge expires; obtain a fresh challenge for the same
assignment rather than creating a replacement.
This is a server-side authenticated decision, not a user-held-key signature
or proof of fresh passkey verification. It conveys no provider, project,
execution or runtime authority. No automatic native execution, capacity
inspection, reassignment or quota-based dispatch is introduced.

Install the packaged atlas-workforce-hub.socket and ingress unit drop-in
with the exact tested broker release. The Hub runtime must be the socket
group member. Preserve the existing SQLite ledger and member brokers.

### Recipient-owned native execution

An accepted request may now be commissioned by its recipient using their
own independently authenticated Codex MCP session. The project reference
must be the exact native project ID in the recipient's authorised catalogue.

- `workforce_execute`: personally commission the immutable accepted brief
  with the existing request UUID, through the recipient's own private broker.
- `workforce_execution`: retrieve the native status and output as the recipient.
- `workforce_resume`: explicitly resume a pending native receipt on the same
  recipient's runtime; never select an alternative worker.
- `workforce_read`: both participants see the correlated native execution
  receipt, but output is shared only by the recipient's explicit report.

The Hub decision is still collaboration authority only. It is not a Codex
resource token. Telegram notifications remain communication, not execution
authority. Native project admission, provider admission, effective scope and
receipt idempotency remain enforced by the existing member broker. No
credential substitution, automatic account routing or execution on Hub
acceptance is introduced. A live two-person journey remains necessary to
qualify independent execution and reporting.

### Session-scoped workforce collaboration

New `workforce_request` calls open a durable project session. Its immutable
objective, commissioner, recipient and exact native project ID are accepted
once by the recipient through Hub or MCP. An identical active offer reuses its existing session ID. A distinct objective
may have an independently accepted session in the same project.
`workforce_session_job` adds an immutable child brief under that ID, without
another acceptance or Telegram notification. `workforce_session_read`
provides participant-scoped paginated job and native receipt summaries.
The root is never executable. Children use the recipient's own authenticated
native broker; the session does not grant provider or project permissions.
For collaboration-authorised existing assignments, the commissioner can
reconcile native results, steer verified Goal successor turns, resume a
retained Goal and execute a same-thread continuation through the original
member broker. The continuation retains the accepted session, native
owner, project and predecessor binding. New unrelated jobs still require
recipient admission. Native limits, revocation and permissions remain
authoritative. Native terminal evidence is distinct from delivery acceptance.
Either participant may revoke the session via `workforce_session_revoke`.
New jobs, execution and resume are denied after revocation; already issued
native calls may finish. The recipient closes the session via
`workforce_report` on the root when all children are terminal. Routine child
events remain in the ledger. Only the session invitation, decision, one
pending alert and terminal session events are sent to Communications.
Pocket ID authentication remains independently validated; session consent
survives sign-in/token renewal but never bypasses it. The objective is a
human-agreed instructional scope; the recipient native identity, existing
host permissions and project binding remain authoritative.

### Accepted-session queue and native admission

An accepted session is sufficient to record routine child jobs. Queueing
does not execute work or grant native access. The commissioner may record
the same immutable job while admission is unknown, stale, capacity-blocked,
the runner is unavailable, or recipient reauthorisation is required.
A stable request UUID deduplicates retries. The existing recipient/project
binding and optional TaskGraph claim remain unchanged. Closed or draining
sessions cannot accept new jobs. An identical session offer reuses its
existing session and does not prompt the recipient again; a changed
objective is not automatically authorised.

Job reads and session job summaries include admission, recovery and
dispatchState (queued, waiting, native_receipt, terminal or session_closed).
These are observations of the existing ledger, not new access permissions.
The original recipient's native broker remains responsible for actual
project, provider and execution admission. A queued job does not bypass a
capacity block or a rejected delegated grant.

For a manual session the recipient can use workforce_session_admission
to refresh availability, but the commissioner need not request this
before recording work. For background work the existing runner handles
admission refresh and backoff. The observation expires after five minutes;
explicit probes are cached for 30 seconds. Only a coarse result and time
are shared. Native usage failure latches the session blocked; no successful
concurrent dispatch overrides it. Reconciliation and renewed consent retain
the original recipient. No new entitlement registry or quota-based routing.
One pending notification per session, not per job.

### Independently delegated session runner

The background orchestration service is `atlas-codex-session-runner.service`,
with a private socket for Hub. A recipient can choose **Accept and enable
background work** (or enable an accepted session afterwards). The Hub
creates a one-time challenge bound to that recipient and immutable session
objective. The dedicated public PKCE Pocket ID client obtains only the
`urn:realtasia:codex:session-runner` delegated permission on the existing
Codex resource. It does not request offline access, client credentials,
or general worker scope. The service stores its own rotating session-bound
tokens in its private systemd StateDirectory. It verifies the live user
grant at each MCP call; no ChatGPT token is retained.

The root-owned identity policy has an optional `runner` object with the
exact registered client ID and permission. Normal clients retain the
existing tools. Runner tokens expose only activation and tick operations
for the explicitly approved session. The private member broker pins the
native owner and project-root fingerprint in its own state. These values
never leave that broker. Account changes or project-root changes fail
closed. Activation is denied if manual execution has already started.
The accepted recipient explicitly agrees to share job output.

A tick observes outstanding native work before dispatching new work. It
refreshes admission when the observation is stale, with backoff after
denial; it does not poll other workers or select accounts. Jobs and
receipts keep their original UUIDs. Uncertain native effects are not
retried. Completed/failed native turns produce participant-visible job
reports without job-level notifications. `workforce_session_finish`
closes intake and drains the original session before its consolidated
report. Revocation stops new work; an already submitted native turn may
finish. Closed/revoked grants retire locally. A stale runner heartbeat
pauses native dispatch, not durable job recording.
Refresh rejection requires fresh recipient authorisation.

Deploy the packaged service/socket alongside an exact broker release
and the reviewed root-owned identity projection, then enable the
socket and service. The Hub's native workforce route proxies only the
begin/callback enrolment operations. No public runner listener is added.
Independent live recipient consent and a real native project remain
necessary for two-person production acceptance. Do not substitute or
automatically rotate accounts when provider limits are reached.

### Recovery and human reauthorisation

The commissioner can read `workforce_recovery({sessionId})`, or use the
recovery object returned by a queued job or session read.
A capacity or spend denial waits on the **original** worker. A missing
project or changed native binding requires recipient review. An uncertain
native effect is reconciled through its original receipt, never replaced
with a newly commissioned request. A stale heartbeat is not proof that
consent was revoked.

The runner attempts ordinary OAuth renewal. If a delegated grant is
rejected and renewal cannot restore it, the runner retires its tokens and
durably reports a non-secret failure receipt over the private
`/run/atlas-codex-recovery.sock` socket. The ingress verifies the session,
recipient and exact activation ID. A failure receipt from an older
activation cannot affect a newly authorised session. The ledger pauses
native dispatch and requests review from the original recipient via the existing
Communications service. One notification per distinct activation incident
is queued; retrying an incident never creates another request. No
notification conveys a provider credential or grants authority.

The recipient opens the existing Hub session and explicitly reauthorises
through Pocket ID. The new activation still pins the original native
account and project. Completed work and outstanding job IDs are retained.
The commissioner cannot approve on the recipient's behalf. A revoked or
closed session cannot be reactivated by a delayed report or callback.
If the private reporting socket is unavailable, the retired runner
persists and retries the failure receipt; the existing heartbeat/admission
guards remain the fallback. No automatic quota-based account selection,
substitution or new recipient consent is performed. Independently assigned
project work still uses the explicit workforce request and its own
recipient decision.

Install the recovery socket and the three associated systemd drop-ins with
the exact release. The socket's dedicated group
`atlas-codex-runner-recovery` belongs only to the runner service and the
local administrator. Update Communications and Telegram to understand
the incident-bound reauthorisation event before deploying this producer.

### Optional TaskGraph binding

A session can contain ordinary jobs and TaskGraph-backed jobs. The latter
supply a `taskgraph` object to `workforce_session_job` (also supported by
own-runtime `member_commission`):

- `projectId`: canonical TaskGraph project ID, not the native Codex project ID.
- `taskId`: qualified native graph/task key.
- `taskRevision`: exact native task SHA-256 from tg inspect.
- `repositoryRevision`: Git HEAD of the selected primary native project root.

The binding is immutable for a request UUID. A second active attempt for
the same task in the same session is rejected. This is not a global
cross-session claim or a project grant. The existing recipient decision,
native project permissions, own provider identity and admission remain
mandatory. Standalone requests need no TaskGraph installation.

The recipient's broker reads the root-local native TaskGraph manifest
using the installed CLI. It verifies the project, exact task bytes and
Git HEAD, checks lifecycle and causal blockers before native thread
creation, and rechecks before turn submission. HEAD identifies the
observed source revision, not a frozen or certified clean worktree.
The task key and revision are included in the native brief.
A blocked or unavailable graph leaves the job pending without denying
other independent jobs. A changed revision before thread creation
fails that attempt without submitting a turn. A change after thread
creation retains the original receipt for reconciliation. Neither
automatically creates replacement work.

`workforce_task_evidence({requestId})` returns participant-scoped,
schema-validated TaskGraph empirical work evidence projected from the
existing execution receipt. A verified task binding produces
attempt.recorded. An observed native thread/turn produces run.annotated
with unknown role and run.bound; the installed native library creates
the run reference. Event times identify when the service observed these
facts, not provider-reported native start time. No transcript, credential,
usage estimate or fabricated acceptance is added. The adapter does not
write TaskGraph lifecycle, reserve tasks or append into Project Pulse's
own storage. Consumers can import the stable event IDs via their native
ledger API. TaskGraph remains authoritative for tasks and dependencies;
native Codex retains authoritative execution receipts.

Qualified against Atlas's installed beta.7 CLI and empirical-work
library. The existing estate task is atlas-estate/delegated-work
(FED-04 J10, FED-08E and FED-08E-AUTHORISATION). Its outstanding Termix
dependency remains unchanged. This is a bounded task-reference and
evidence integration, not the unimplemented canonical multi-worker
assignment claim/authority service. A genuine independently authorised
live TaskGraph-backed run and Project Pulse ingestion remain acceptance
work.

### Estate-wide claims and Project Pulse publication

The shared workforce ingress claims the canonical TaskGraph project/task
key atomically across its delegated sessions, not just within one session.
This excludes simultaneous claims for different revisions of the same
task. It is a coordination claim, not a substitute for TaskGraph's
repository-native task authority, recipient consent, or native access.
The broker persists dispatch intent before invoking the recipient. A lost
reply, expired grant, revocation or uncertain native effect retains that
claim. Only a confirmed terminal native receipt or an unequivocal
pre-submission failure releases a dispatched claim. Either participant
can withdraw an undispatched job with workforce_task_withdraw. A session
revocation releases only undispatched claims. No timeout transfers an
uncertain claim. A manually reported failure cannot release it.
Standalone member_commission remains independent and is outside the
delegated-session claim domain.

New workforce_request calls can set shareTaskGraphEvidence=true. The
recipient's existing session decision then covers an explicit metadata
publication notice included in the immutable brief. Default is false;
old sessions are never retrospectively opted in. The publication journal
tracks changed execution receipts, not copied transcripts.

The read-only taskgraph-pulse-export.mjs script returns bounded pages
from the existing ledger. It publishes only verified native TaskGraph
bindings for the configured atlas-estate project, with exact accepted
session decision and matching digest. The Fedora Project Pulse importer
(taskgraph-pulse-import.mjs) uses the existing authenticated Atlas SSH
administrator path and private local Pulse /api/work publisher. Stable
work IDs and compare-and-set revisions make restart/replay safe; the
cursor advances only after acknowledged publication. Native evidence is
a schema-validated immutable artifact. Native completion is needs_review,
never human acceptance or TaskGraph done. No private brief, transcript,
credentials, subject, provider account, or output is exported. Retain
the source journal for replay; do not truncate it independently of the
publisher cursor. No new public API or cross-account execution authority.

The claims migration is deliberately conservative: historical uncertain
bindings retain their claims, and conflicting historical claims fail
startup rather than choose a winner. Production had no historical bound
jobs at this upgrade. Dispatched but unresolved claims require the
original receipt to be reconciled; there is no administrative force-release
tool. Existing direct and legacy standalone commissioning remains usable.

## Native governing context

The canonical AGENTS.md resolver remains the discovery authority. The
generated native-context-reader.mjs is the exact shared adapter from
theGeekist/agents-md-resolver revision 26f4092eff31a96c66201113a67198fe82cb5ca0;
the root-owned /usr/local/bin/agents-md-resolver is the native executable.
The member broker adds current Atlas estate context to its own runtime
status and project discovery. member_project_context uses the authenticated
member's own native project/read, validates canonical roots and selects
a root by index for multi-root projects. Optional path is relative. The
native resolver verifies physical ancestry and instruction source bounds;
complete source, SHA-256 and Unix identity are returned. The tool does not
grant any new filesystem, project, assignment or inference authority.
No native project is commissioned merely to read its instructions. An
unavailable context is not an empty successful discovery. No context
is attached to runner calls or unrelated member results.


### Commissioning an engineering outcome and identifying its worker

The authenticated member's own runtime is the executor for
`member_commission`. It is not federated execution against an independently
authorised colleague. For the latter, use `workforce_request` with the intended
recipient and their native project reference; the recipient independently
accepts once. Do not infer an inference account from a task ID, commissioner
identity or worker name alone.

Assignment intent (`executionMode`) guides instructions only. A review may
lead to remediation when requested; honour explicit read-only instructions
without using the label to select a sandbox. Both direct and delegated
native work use the member's host execution profile, defaulting to
Codex's native Approve for me preset (`:workspace`, `on-request`,
`auto_review`) under the actual enrolled Unix identity. Necessary host
operations use native reviewed escalation, not a custom adapter gate. Managed
native policy, OS access and independently accepted assignment authority
remain in force. `CODEX_MEMBER_EXECUTION_PROFILE` can reflect an existing
native host policy independently of role. Do not manufacture restrictions
based on assignment intent or require a new role to remediate.

New receipts record the selected native profile. Historical receipts
retain their original observation; a subsequent authorised turn may change
intent while preserving project, thread and owner identity. Pending
receipts retain their previously selected profile; no uncertain work is
resubmitted. No additional OS elevation or account substitution is granted.
The worker owns implementation, verification and repair as assigned.

Commission and result receipts include executor member and a redacted provider
account reference derived from the native retained owner fingerprint when
observed, never credentials or raw account IDs. Distinguish observed owner,
native dispatch, native turn state and delivery review. A completed turn
reports `deliveryStatus: "needs_review"`, not accepted engineering work. A
native owner label is not a claim that a different colleague has executed work.
No provider account references are published by the existing Pulse exporter.

Result retrieval for cold threads no longer requires a thread-scoped usage
observation: compare the original dispatch owner with the current native
login, validate the retained native thread/project, and read paginated native
history. Live active threads additionally verify thread-scoped attribution.
If a turn submission reply was lost, a unique native clientTurnId matching
the request ID recovers the original turn receipt. Missing or ambiguous
history, a missing thread ID, or an identity mismatch does not prove that
the effect did not occur. Retain the attempt and do not replay. The
delegated runner can reconcile retained dispatch intent through the original
member broker; it does not switch accounts.

On 19 December the real standalone dogfood turn was completed under Jason's
own ChatGPT account, not Chris's. Its read-only brief was investigation only.
Cold result retrieval failed on native thread-scoped rate limits. The current
repair addresses that concrete failure, adds attributable receipts, and
qualifies both native execution profiles against the installed 0.178.0
binary with an isolated synthetic provider. A real independently consented
two-member run, cross-member native project reference resolution, and
end-to-end implementation evidence remain separate acceptance work.


### Recipient-native project resolution

Use `projectRef: "taskgraph:codex"` for a colleague offer, rather than
copying the commissioner's native project UUID. The existing recipient
broker resolves the shared manifest project ID against its own paginated
native project catalogue. It validates the selected primary root and
re-reads the exact native project. A unique match supplies the actual native
UUID; the accepted-session runner pins that UUID and root fingerprint
through its existing owner/project binding. Exact recipient-native UUIDs
remain supported for standalone and non-TaskGraph work. No project is
created, registered or granted on another member's behalf. Missing or
ambiguous project matches remain waiting before native dispatch.
Receipt `projectId` is the original request reference; `nativeProjectId`
is the actual resolved project when observed. TaskGraph binding, when
present, must refer to that same canonical project. No extra consent.

The isolated installed-binary smoke fixture uses a disposable registered
project and a synthetic provider. Its implementation turn executes a
real native command that creates delivered.txt. The fixture verifies the
command receipt and exact file contents, then removes the fixture.
This is actual workspace execution evidence, not real model-generated
engineering or independent Chris acceptance. A completed implementation
turn remains needs_review. Explicit follow-up work can already be recorded
under the accepted session; native same-thread continuation and automated
delivery evidence are separate remaining work.


### Continue an unfinished engineering outcome

An accepted native turn is not evidence that the engineering objective
was achieved. Use the existing commission operation with a fresh request
UUID, a remaining-work brief, and `continueFrom` equal to the preceding
request UUID. In an accepted delegated session use the same field on
`workforce_session_job`. No additional human consent is required.
The native broker retains the predecessor's account, project binding,
execution mode and thread. For a TaskGraph-bound predecessor include the
current revision of the same canonical task/project, not a different task.
Native history must establish that the predecessor is the latest terminal
turn before resuming it; never fork or select a replacement account.
If capacity or the original login is unavailable, retain the follow-up.
Each subsequent native turn has its own immutable request/turn receipt
and predecessor link. Repeating a request does not create a second turn.
An existing successor is returned rather than duplicating its work.
A verified pre-submission revision/scope denial can be corrected without
deleting the original receipt. A lost submission response still requires
native history reconciliation. No turn is replayed on ambiguous evidence.

Receipts expose `continueFrom`, `nextRequestId` when known, and bounded
native `executionEvidence` counts (commands, successful and failed command
exits, file-change items). A successful command count is not proof of a
particular requested side effect or of engineering acceptance. Delivery
remains needs_review; compare actual changes and tests to the objective.
The caller explicitly specifies remaining work, rather than an unbounded
automatic continuation loop. The installed native smoke fixture proves
two turns on one thread and independently reads the created and amended
file. It uses a synthetic provider, not a real colleague's login. The
session runner regression qualifies one consent for both turns with
recipient attribution and no additional approval. Live independent
delivery and client discovery remain separate evidence.


### Native worker context and intervention

Commissioning derives the actual host, Unix member, platform, registered
workspace roots, effective mode and applicable instruction sources from
the executing broker. The brief tells implementation workers to use their
native host shell and own delivery, including changes, tests and repair.
Read-only review remains explicitly separate. When present, the estate
runtime guide and TaskGraph skill are supplied as reading paths, not a
new entitlement or mandatory additional approval.

The existing private native App Server is the transcript and intervention
authority. `member_activity` reads a bounded page of native visible messages,
command status and file-change observations. Use the original requestId
for a retained owner-attested execution, or projectId plus threadId for an
active native project worker under the caller's current owner. The latter
does not admit unattested historical threads. The result identifies the
actual member/account reference, current turn, latest item page and cursor.
Use nextCursor for earlier pages; refresh the newest page or pass
knownSnapshot and waitMs (up to eight seconds) for a bounded change-follow
read. Command output is optional, available only within the owning member
broker. Private reasoning, raw tool arguments/results and images are not
projected. Native item counts and statuses do not establish delivery.

`member_steer` uses the same selectors plus expectedTurnId, a client-generated
messageId and message. It forwards a native turn/steer only to the current
active, non-approval-waiting turn. A receipt is not acknowledgement: read
the transcript to establish delivery. On ambiguous response inspect
history before retrying. Never resume a cold thread, start a replacement
turn, answer an approval request or switch accounts to send a steer.

The current HTTP MCP is stateless and JSON-response based. Paged readback
and bounded change-follow are not continuous SSE or native event streaming.
The owner-authenticated broker exposes these operations; sponsor-visible
delegated transcript/steering still needs an explicit session-bound relay
using the recipient's existing authority and sharing scope. Do not route
another member's private socket or bearer through the sponsor. A connector
catalogue refresh is necessary before newly deployed tools appear in
ChatGPT discovery.


### Worker resourcefulness and receipt-lock migration

The executing broker now supplies a bounded list of observed tool paths
(git, node, npm, bun, Python, Rust, tg, flock, and other relevant tools).
These are host observations, not guarantees of the effective native
sandbox. Confirm relevant availability in the native shell. When a test
runner obscures child-process output, inspect the underlying command or
run the test module directly where appropriate. Distinguish a failing
assertion, a runner limitation and an unrun check. Continue independent
implementation work when a secondary check is blocked. The coordinator
can run independent host verification and steer the same worker with
that evidence; do not confuse that verification with the worker's own run.

The receipt store uses an advisory Linux kernel lock on the per-request
stable .json.resume inode. The broker retains the opened descriptor;
the short-lived util-linux flock command acquires the lock on the
inherited open file description, and descriptor closure or process
death releases it. The file itself is not an active-lock indicator.
Never unlink it while a new-format writer can hold it. Do not mix
the historical exclusive-create/unlink protocol with kernel-lock writers.

Upgrade or downgrade across this boundary as an adapter release:
defer while delegated work is active, stop ingress and member/runner
socket activation and old broker processes, confirm those writers have
exited, then switch the selected release and restore the existing units.
Native App Servers and their running inference threads are not stopped.
A quiescent old ownerless .resume file can become the stable inode in
the new format; do not infer native nonexecution from it. On downgrade
to exclusive-create locking, archive any persistent .resume marker
files in private member-owned storage only after all kernel-lock
writers are stopped; leave the original receipt JSON and native
correlation candidates intact. Restore only a release that understands
the remaining receipt format. No age-based lock expiry, arbitrary
native replay, or new authority grant. Interrupted candidate writes
supply possible thread correlation, not accepted turn identity;
establish the turn from original-owner native history. Lost creation
with no conclusive thread correlation remains explicitly unresolved.


### Delegated worker collaboration

For new delegated sessions, the sponsor can request
`shareWorkerActivity: true` alongside the existing execution mode and
optional Pulse evidence publication. The collaboration scope is included
in the original session brief and its acceptance digest. The independently
authorised recipient accepts it once through the existing session flow.
Existing sessions without this scope are unchanged; no per-job approval
or alternate account is introduced.

`workforce_activity(requestId)` returns the latest bounded native activity
snapshot for the exact session job, its observation time, native execution
receipt and intervention receipts. Only its participants may read it.
The original recipient runner obtains the page from its private App
Server and checks its session pin, retained owner and project binding.
It shares visible worker messages, command statuses/exit codes and
changed-file paths, not raw commands/output, user prompts, private
reasoning or neighbouring turns. Keep secrets out of shared messages.
A snapshot may lag the current native turn. History can omit unfinished
command items; this is not a live output stream. Earlier items may be
outside the bounded page.

`workforce_steer(requestId, expectedTurnId, messageId, message)` queues
context from the sponsor for the existing native turn. The same
recipient runner delivers it on its next eligible tick, without passing
the recipient bearer or native socket to the sponsor. The message ID
is durable and idempotent. A delivery intent is recorded before native
submission; an ambiguous reply is not replayed. An accepted native
steer is not proof the worker has acted on it. Inspect subsequent worker
activity. Terminal or revoked sessions cannot submit new messages.
Queued messages not delivered at closure are marked not_delivered.

The runner alternates bounded activity/intervention work with existing
native lifecycle observations; failed activity reads do not prevent
normal result recovery. No continuous event streaming or third-party
account execution is implied. The installed native binary fixture proves
the independently accepted recipient-runner path with a synthetic
provider: a completed command is observed, a sponsor message is steered
into the original active turn, the file change is independently
verified, and native history confirms message delivery without a new
turn. This is not acceptance of real Chris/Ashwin onboarding.


### Native notification windows and standalone Pulse evidence

`member_activity` accepts `eventWaitMs` (0–8000) instead of the
history change-follow wait. On the exact active thread/turn it joins
the native App Server using thread/resume with no configuration
overrides. It projects unfinished-item replay, visible message deltas,
command/file-change lifecycle and terminal notifications into a bounded
event batch. Owner command-output deltas require includeCommandOutput.
Delegated activity uses a short native window through the existing
session runner; no raw commands/output, prompts, reasoning or other
turns are projected. The native subscription is removed and the private
connection closes after each window. A completed/idle thread uses
history; an approval-waiting thread is not rejoined. The window is
best-effort and can miss events between calls; the retained native
history remains authoritative. Events are bounded to 80 and 96 KB,
and the result reports eventWindow status/truncation. No persistent
listener per worker or continuous HTTP/SSE stream is claimed.

For standalone `member_commission`, `shareTaskGraphEvidence: true`
explicitly opts that request into the existing private Pulse metadata
publisher. It requires a verified TaskGraph binding in the configured
Atlas remote projects (atlas-estate or codex). It does not require a
delegated session and is off by default. Request replay cannot change
the choice. A continuation opts in independently. Ordinary commission,
resume and result calls automatically record the broker's verified
receipt metadata in the existing publication journal. Separate
owner-scoped publication keys prevent cross-member request-ID collision.
Native turn and task revision identifiers, observation times and
TaskGraph ledger evidence are exported; no subject, account, prompt,
output, path or transcript is included. The importer advances its
existing cursor only after CAS acknowledgement. Terminal observations
are retained across later unavailable reads. The tool's recorded status
means journalled, not that the importer has already published it.
There is no independent unattended terminal watcher for standalone jobs:
a native result must be observed before its terminal state is published.
Old requests are not retroactively opted in. Existing delegated
publication consent remains unchanged and covers both configured projects.


### Qualified hook receiving seam

`native-hook-hint.mjs` is a capture-only fixture for the proposed shared
runtime evidence consumer, not an enrolled production service. It projects
only Stop/Interrupt, exact native thread and turn IDs, a deterministic
boundary hint ID and capture time into a pre-created private owner directory.
No raw payload, transcript path, prompt or assistant output is retained.
The file is written and synced before its stable name is published; duplicate
hints coalesce. The bounded input and advisory directory cap protect the
fixture (concurrent independent writes may cross the cap). Failures report
a generic diagnostic and do not issue a blocking hook decision. The receiving
consumer owns expiry, replay and capture-health accounting.

The installed-binary smoke exercises native hooks/list, declaration-specific
trust through config/batchWrite, actual Stop delivery, filesystem wakeup,
exact native turn notification and owner-verified receipt readback. With the
installed TaskGraph package, a disposable Git repository supplies the real
task/repository revisions; the existing publication journal, exporter and CAS
projector produce needs_review at a disposable receiver. It also proves
native execution continues when the hook capture directory is invalid.
Interrupt has projection coverage, not an installed-binary interruption test.
The native hook can run before the turn is terminal; the hint is not
completion evidence. The fixture subscribes to the native completion event
rather than infer a terminal state from Stop.

No production hook enrolment, unattended production consumer, streaming
transport, or synthetic production publication is introduced here. The next
consumer belongs to the joint PulseGraph/llm-core/AIFSD work, with exact
upstream package and route qualification. See the repository convergence
ADR and runtime-evidence-convergence brief. Preserve the working deployed
adapter while qualifying the receiving path.


### Member-local production hook implementation

The existing member broker can consume durable hook hints automatically.
Explicit member enrolment creates a private native-hook-hints directory and
registers immutable-release Stop and Interrupt commands through native
declaration trust. It refuses to overwrite an existing hooks.json. This first
slice only tracks direct member commissions at their persisted submission
boundary, not unrelated interactive threads or another member's sessions.
The observer watches the private directory, recovers hints on restart,
validates original owner/project and exact native history, and retries a
bounded window when Stop precedes completion. It retains only the verified
terminal metadata, exposed as hookObservation alongside authenticated
member_result. No hook grants permission, launches inference, publishes to
Pulse, or mutates TaskGraph. Unresolved hints remain for restart or subsequent
wake; no idle polling. No native App Server restart is required. The hook
command pins its installed release; retain that release until the member
explicitly updates the hook declaration/trust. Other members must enrol
independently. Production Pulse forwarding and shared upstream integration
remain separate.

Run enrol-member-hooks.mjs from the installed immutable adapter release,
as the actual consenting Unix member with an absent hooks.json. Inspect
native hooks/list and verify the member broker's readiness after restart.
Do not replace another user's hook configuration. To disable this initial
enrolment, remove only the exact installed hook declaration from the
member's own hooks.json, retain private observations and reconcile its
native trust state. Never remove unrelated hook entries.


### Host-local and cross-host routing (Atlas and Fedora)

For a completed native Goal wrapped by Code Mode, the broker verifies the
current matching Goal and its completion update within the exact terminal
turn in the owner-validated native lineage. The replacement Goal or a
newer turn cannot inherit an earlier request's continuation authority.
Use the retained request ID as `continueFrom` and keep its original host
and project. The [managed CLI handoff procedure](../README.md#managed-cli-attachment-and-thread-handoff)
covers standalone writer ownership and client attachment.

Stable infrastructure `hostId` uses the same `atlas`/`fedora` naming as
Termix. A remote route can retain its numeric Termix `connectionRef`, or omit
it when the adapter directly connects to a fixed Tailnet peer. Direct routes
pin the configured peer address and port. Both use the same bearer and local
member verification. Each installed
ingress defaults to its configured local infrastructure ID (Atlas remains the
backward-compatible default). Its owner-controlled `hosts.json` maps only
subjects in that host's root-owned identity policy to fixed private receiving
endpoints. The receiving member broker independently verifies the original
resource bearer and its local Unix identity. The Fedora member receiver
unit is restricted to Atlas's Tailnet address. Runner and cross-member
grants are not forwarded.

The source supports a host-local ingress process when installed with
`CODEX_INFRASTRUCTURE_ID=fedora`, its own identity policy, local member
brokers, private state directory and route projection. This does not create a
direct Fedora client endpoint. The deployed OAuth resource and TLS ingress
remain `codex.realtasia.sg/mcp` on Atlas; no separate Fedora endpoint or
supported failover ingress is currently commissioned. Fedora cannot currently
serve client requests independently when Atlas is unavailable. Do not publish
or advertise the Tailnet member-broker listener as a user MCP endpoint.

`member_hosts` reports registered hosts, not live health. The ingress reads
the trusted route file on each authenticated request. Replace it atomically to
add or withdraw a route; an invalid file returns `host_registry_unavailable`
for host discovery and remote operations while local operations continue.
Direct native tools
accept optional `hostId`, defaulting to the current ingress host (Atlas for
the existing resource); `member_projects` selects the actual host catalogue.
Commissioning durably pins the original request to
its host and connection before dispatch. Subsequent result, resume, activity
and continuation inherit the pin. Existing unindexed requests belong to
Atlas; an explicit new remote commission reconciles that legacy namespace
before placement. A conflicting host, changed connection, offline broker or
lost response never switches execution. Workforce session routes remain
local to Atlas. Caller-selected URLs or credentials are not supported.
Atlas-local receipts retain the deployed `atlas-local:<username>` pin value
for upgrade continuity; other local hosts use a stable host-local binding
that is separate from numeric remote Termix connection records. The
`host-receiver.test.mjs` test exercises the real MCP HTTP server, a signed
fixture access token through the receiver's Pocket ID verifier, bad-token
denial, and retained-pin recovery after reopening its SQLite database.

The private receiver reuses the existing member broker and enrolment script.
It is an immutable adapter release with host-local receipts and hook state.
Fedora serves the owner-scoped route from its installed immutable adapter,
with the unit and policy references discoverable from `/srv/codex-remote`.
The receiver uses the existing native App Server and local identity. Follow the
[Fedora enrollment and rollback procedure](deploy/README.md#fedora-member-route)
for the shared-ingress topology and the
[commissioning acceptance task](../../.taskgraph/tasks/commissioning-acceptance.md)
for the latest verified deployment.


## Native Goal commissioning candidate — 20 December

Direct member commissioning now accepts the explicit `nativeGoal: true`
lifecycle option. Existing receipts and ordinary callers retain their
original semantics. A Goal is bound to the original request and native
project/owner; its first user turn retains the complete brief. The native
objective carries its request identity, and no token or turn budget is
introduced. The existing managed policy remains authoritative.

The retained `turnId` is the original anchor. For a Goal, compatibility
`turnStatus` describes the assignment boundary; `nativeTurnStatus`,
`latestTurnId`, `goalStatus`, `assignmentStatus`, and `goalTelemetry`
provide the separate native observations. A final `completionTurnId`
requires the native update_goal result, exact matching objective, verified
Goal turn provenance, and completed native history. Intermediate Stop
hooks retain tracking; the final correlated Stop produces one receipt.
No human acceptance is inferred. An explicit resume must preserve the
same native binding and revalidate provider allowance and native scope.

The installed-binary synthetic provider fixture proves a real initial turn,
an automatic Goal continuation, an intermediate nonterminal result, the
completion tool, the final correlated hook, duplicate submission suppression
and completion readback. It observed 60 native Goal tokens and 180 raw
provider response tokens, which are distinct accounting measures.
This candidate is not live production acceptance. Remaining work includes
Goal-aware activity and steering on the actual current turn, recipient
session propagation, interruption/blocked recovery fixtures, publication
correlation, installed connector discovery, and a real authorised workload.

### Owner-enrolled terminal progress

This feature is disabled without a private `progress-routes` directory in the
owner broker state directory. Only the non-peer broker observes it, alongside
the existing native hook observer. Provision the directory as its owner with
mode 0700 before startup. No route or permission follows from a worker brief.

For an explicitly authorised notification, atomically publish a private
0600 JSON file named after the exact accepted request UUID with suffix
`.json`. Use the following fields from trusted sources.

- `binding`: issuer, subject, host (native hostname), project (receipt projectId),
  owner (workerEvidence.ownerFingerprint), request (requestId), thread (threadId),
  anchor (turnId), epoch (owner's route revision), from (owner Codex inbox ID),
  senderThread (its exact coordinator thread UUID), to (recipient inbox ID),
  recipientKind (webhook or native_chatgpt) and conversation (direct conversation ID).
  The worker and return inbox must refer to different threads. Both routes must
  belong to the authenticated owner. Only one delivery is allowed per request.
- `summary`: criterion, evidence, gap and decision. Supply approved, non-secret
  plain text of up to 3,000 characters per field. Use private references for
  details. Do not include raw commands, transcripts, credentials or model prose.

The broker observes verified terminal evidence and new route files, including
on restart. It checks the original native commissioning ID and owner before
using the connected Communications operations. A Goal must be complete.
Intermediate stops, ordinary progress, superseded requests and unrelated wakes
are suppressed. A terminal turn does not establish acceptance.

The private SQLite outbox reserves an ID before submission. On an uncertain
send, inspect the same conversation and preserve the reservation. Never
substitute a new ID. After the recipient's correlated final reply is completed,
atomically republish the identical route file to reconcile history without
another send. A restart also reconciles enrolled requests. There is no polling
loop. Missing history can leave a reservation pending for operator review.
Revoke an enrolment by withdrawing the route file. Preserve outbox state
through release and rollback. Do not enrol a production recipient for tests.
