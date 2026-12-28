# Use Atlas account authority in Codex

This adapter makes the repositories available to an Atlas account available
through Codex. The estate owns membership and RBAC. Unix permissions determine
which repository locations the account can read or change. Codex records a
native project when work needs one.

The federation and account-renewal implementation is published. The Hub consumer
is live at `63d6c7e9`, Codex at `909945c1` and Estate Operations at `1ed48d05`.
Publication and outstanding actual account acceptance are recorded in
[the owning task](../.taskgraph/tasks/federated-account-access.md).

## What changes for a member

1. Connect Codex with the existing Pocket ID account.
2. `member_projects` shows accessible estate repositories alongside existing
   native work contexts. A repository does not need Codex enrolment or a
   TaskGraph manifest to appear.
3. Read its instructions with `member_project_context`. This read does not
   create a native project. Repository discovery and instruction reading also
   work when the native App Server is temporarily unavailable.
4. Select that repository for an authorised assignment. The adapter reuses the
   owner's exact native context or creates it through native `project/create`.
   The resulting owner, project and thread remain pinned to the work receipt.
5. For a colleague's work, the existing recipient accepts the session objective.
   Their first background-work authorisation uses the existing Pocket ID flow.
   Later accepted sessions reuse that account's renewable grant.

There is no additional Codex membership list to maintain and no per-account
repository or workforce count quota in this adapter. An existing native project
is a work context. It does not supply filesystem access or another person's
provider account.

## Which system owns each decision

| Decision | Existing authority | Adapter behaviour |
| --- | --- | --- |
| Estate membership | Pocket ID and the estate workforce reconciler | Consume the current verified issuer/subject binding. |
| Administrative RBAC | Installed estate administrator policy | Use its administrator group and native Unix projection. |
| Repository access | The account's UID, groups, mounts and ACLs | Discover accessible locations and check native access again when resolving work. |
| Model/provider access | The owner's native Codex account | Use that owner's App Server and its existing grants. |
| A colleague's assignment | Existing accepted work session | Keep the accepted objective, participants and original native owner/project pins. |
| Background authorisation | Existing Pocket ID runner client | Reuse and renew the account grant; enforce the same resource and runner scope. |
| Estate inventory disclosure | Existing explicit inventory-reader projection | Preserve it; repository availability does not broaden inventory access. |

Unix names locate native accounts. They are not membership eligibility rules.
The central workforce reconciler already qualifies the member and binds their
issuer/subject to a stable native account.

New federated work uses `:danger-full-access` under that member's Unix identity
unless the installed host configuration explicitly selects another native
profile. This lets the host's existing groups, ACLs and scoped sudo policy
determine authority. Review and implementation remain assignment intentions.
The requested brief must still be honoured. Existing receipts retain their
recorded profile; no active turn's permissions are rewritten.

## Repository availability and native contexts

The adapter reads the installed root-owned estate policy at
`/srv/estate-operations/config/deploy/administrator-policy.json`. Discovery
uses its shared source locations, workspace mounts and native catalogue roots,
plus the member's own `~/Repos` and namespace directories. It does not scan the
whole host or other members' private homes.

Each accessible Git root has a `repo:/absolute/path` reference. The result shows
whether the root is writable and whether an exact native context already
exists. These are repository locations: two bind mounts can expose the same
underlying checkout through different paths.

The accepted repository reference remains the assignment's exact project
address through manual dispatch, background dispatch, activity and continuation.
Its existing 4,096-character input contract applies at each of those boundaries.
The native project ID is retained separately in the receipt. Dispatch must not
apply the shorter native-ID validation to a repository path or truncate it.

The discovery index is not an access allowlist. An explicitly selected
accessible Git root also resolves. `taskgraph:<id>` remains available for a
repository with a TaskGraph identity, including one not yet in the native
catalogue. Exact native project IDs remain supported.

When accepted work needs a context, the adapter reads the complete native
catalogue. It reuses an exact root match. Otherwise it calls native
`project/create` with a stable idempotency key derived from the canonical root.
It then reads the project back and rechecks the root. Ambiguous matches require
resolution; the adapter does not choose an arbitrary project or mutate another
project to make it fit. No native context is created by listing or reading
instructions.

Existing owner/project fingerprints, continuations, claims and uncertain-effect
receipts keep their existing meaning. A permission failure prevents new access;
it does not delete work history.

## Account authorisation that survives ordinary renewal

The runner uses its existing private `grants.sqlite`. The account grant lives
once per Pocket ID subject in `account_grants`. The existing `grants` rows retain
each accepted session's activation, lifecycle and scheduling receipt.

```mermaid
flowchart TD
    A["Pocket ID account grant"] --> B["Existing session runner"]
    B --> C["Accepted session and native pins"]
    B --> D["Another accepted session and native pins"]
    C --> E["Owner's native runtime"]
    D --> E
```

Refresh is serialised per account. Concurrent sessions do not race the same
rotating refresh token. Native token lifetime is preserved. If the issuer omits
a replacement refresh token, the runner retains the current one.

Temporary identity or MCP failures retain the grant and the accepted work. The
resource reports authentication availability failures as HTTP 503, so an outage
does not masquerade as a revoked credential. A token rotated before UserInfo
becomes unavailable is saved privately as unverified. It cannot dispatch work
until validation succeeds. If that pending access token expires, the runner
renews it with the retained refresh token first.

A successful Pocket ID exchange is also retained if native session activation
is temporarily unavailable. Retrying activation can therefore reuse the grant.
It does not fabricate an accepted activation.

A genuine issuer rejection withdraws the account credential and marks affected
sessions for reauthorisation. One fresh account authorisation makes the still
accepted sessions eligible to resume. Each session rechecks its original native
owner/project binding and obtains a fresh activation ID. Late failure reports
cannot invalidate the replacement activation. Explicitly revoked or closed
sessions remain closed.

The Hub consumes the typed `activated: true` response and returns directly to
the exact local session page. It verifies the returned session ID. Initial
authorisation retains the existing PKCE redirect. No new login screen or
per-session OAuth client is introduced.

## Native estate reconciliation

The existing root-only workforce reconciler projects its verified active
members into `/etc/atlas-codex/identity.json`. It preserves the Codex resource,
clients, scopes and runner configuration. It derives `requiredGroup` and
`federationPolicy` from the installed estate authority.

The adapter reads membership changes live. Adding or removing an unrelated
member does not invalidate another account's session or require restarting its
native runtime. A broker rejects reassignment of its own UID/name to another
subject.

The first activation changes the authentication contract and needs an adapter
reload. The reconciler retains a root-owned pending-operation receipt until the
fixed adapter-control hook succeeds. Failed reloads retry on the next existing
reconciliation. Ordinary membership changes only enable missing member sockets.
They do not start inference or eagerly enrol projects.

The fixed control hook derives member adapter units from the same root-owned
projection. It verifies their real Unix names and UIDs. It controls the ingress,
member brokers and session runner only. It does not control native App Servers
or desktop services. Health requires every projected adapter to be active.

## Release order and recovery

The review coordinator provides independent review for these changes.
The Communications implementation coordinator owns publication after merge,
runtime reconciliation and live acceptance. Publish the reviewed dependencies
through the existing mechanisms without another owner confirmation.

Reuse qualified evidence for unchanged source. Additional verification covers
affected behaviour and the existing release contract. Adapter-only publication
does not require rebuilding the native Codex binaries.

Use the existing immutable publication mechanisms in this order:

1. Publish the Hub consumer. It accepts both the existing first-authorisation
   redirect and the new reused-authorisation result.
2. Publish the Codex adapter and install its reviewed root-owned adapter-control
   hook through `deploy/install-authority.sh`.
3. Publish Estate Operations. Its existing workforce reconciliation projects
   the canonical members and federation path, then reloads adapters once.
4. Publish the merged Communications outbox adapter once the compatible Codex
   endpoint and member authority are active. Follow the
   [native inbox guide](communications-native-inboxes.md).
5. Refresh the connector catalogue if needed. Qualify repository discovery,
   repeated accepted-session activation and exact-recipient delivery under the
   actual accounts.

The estate adapter leaves configuration untouched until both the new Codex
module and its trusted control hook are installed. No native daemon restart,
routing change or credential copy is part of this rollout.

Keep existing receipts and the private grant database. Older per-session
credential rows remain readable until renewal. New grants are stored at account
level and their session token columns are cleared. An older runner cannot
consume that state. Before any account grant has been written, ordinary
pre-consumer rollback is possible. After use, prefer a forward fix with the new
store reader. Do not restore an older database containing stale rotated refresh
tokens or claim an arbitrary cross-version rollback is safe.

A removed member's history remains intact. Their live membership and native
resource grants govern further access independently.

## Relationship to Communications

Communications owns inbox identities, rooms, durable messages, exact addressing,
claims, replies and delivery correlation. Codex owns delivery to an exact
existing ChatGPT conversation through that owner's authorised Atlas native
session. Both consume the existing Pocket ID identity. Their API resource
grants remain separate; a Communications bearer is not a Codex bearer.

The Atlas native delivery tools and Jason's recipient acknowledgement are
already qualified. The automatic Communications outbox route is merged in
[Codex #5](https://github.com/pipewrk/codex/pull/5) and
[Communications #8](https://github.com/theGeekist/atlas-communications/pull/8).
The automatic route is published with Codex `909945c1` and Communications
`233f8043`. Both actual Trix/Quip Dot event round trips completed, with one
delivery attempt per message. Both estate aliases also delivered their neutral
checks to the established Dotmail destinations; email replies remain open.

The new regular-chat route still needs the refreshed app catalogue and real
recipient claim/reply through each independent native account. Chris's native
Atlas connection remains a separate acceptance item. The
[native inbox guide](communications-native-inboxes.md#production-publication-and-live-acceptance)
records the release and precise remaining work. Email correspondence does not
grant execution authority.

The federation adapter gives those routes a consistent account authority. It
does not replace verified native Dot event subscriptions or make Trix the sole
controller.

## Live account observations

After publication, the authenticated `member_projects` MCP returned Jason's
accessible federated repositories without project enrolment. The canonical
workforce reconciler projected all four existing estate members, and all four
member brokers are healthy.

The live listing currently reports `writable: false` from the member broker's
read-only mount namespace. The host-side candidate probe and the native
execution context have different mount views. This field is descriptive and
does not gate dispatch, but it must not be presented as proof that the member
lacks write access. Qualify or correct that observation without weakening the
broker's filesystem protection.

Repeated accepted-session authorisation through the actual accounts, native
provider continuity and Chris's independent native acceptance remain open.
The source fixtures cover these contracts; they do not replace those journeys.

## Verification

Run `npm test` in `integration/worker-mcp`. The suite covers existing worker
behaviour plus discovery, context creation, dynamic membership, account reuse,
refresh rotation, genuine revocation, temporary failure and account isolation.

In Estate Operations, run
`unshare --user --map-root-user python3 -B tools/test_codex_authority.py`.
The disposable user namespace exercises real file ownership checks, atomic
projection and failed-reload recovery without host-root changes. Retain the
existing workforce and OPKSSH tests.

In Atlas Hub, run `node --test estate-hub/workforce-routes.test.mjs`.
Actual account and repository observations are recorded separately in the task;
fixture success is not independent native provider acceptance.
