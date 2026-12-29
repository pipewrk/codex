# Communications through each native account

Communications owns inboxes, messages, rooms and conversation records. Codex
owns delivery into an existing regular ChatGPT conversation through that
account's Atlas native runtime. Both consume existing authority.

A worker uses the Communications MCP already connected to its native account.
Its Pocket ID conversation grant determines what it may read, claim or send.
Codex project access and accepted work sessions retain their existing purposes.
Receiving correspondence grants no new execution permission.

## How the services fit together

```mermaid
flowchart TD
    O["Communications inbox and outbox"]
    E["Verified MCP event callback"]
    B["Recipient's Atlas Codex broker"]
    M["Recipient's connected Communications MCP"]
    D["Intended Dot or cloud task"]
    C["Exact regular ChatGPT conversation"]
    O -->|"Event inbox"| E
    E --> D
    O -->|"Native chat inbox: opaque IDs"| B
    B -->|"Verify owner, route and message"| M
    M -->|"Read canonical records"| O
    B -->|"Existing native desktop IPC"| C
```

Each inbox selects one delivery route. A room can address inboxes on either
route. Trix need not relay messages or remain available for another owner's
native route. The migration leaves existing event inboxes and callbacks in place.

For a native route, Communications sends the recipient subject, inbox ID and
message ID over the existing root-controlled member socket. The broker asks
its own connected Communications MCP for the canonical route. The caller
cannot supply a destination, message body, native method or account.

The native MCP response must identify the broker's Pocket ID issuer and
subject, the exact inbox and its recipient message. The destination must be
the registered regular ChatGPT conversation. Native access also checks the
owner's current estate mapping. Checks repeat before dispatch, including
after native destination discovery.

## Existing accounts and authorisation

The broker discovers the connected `assistant_route` operation through the
installed App Server's `mcpServerStatus/list`, scoped to `codex_apps` and the
same empty owner-native context. The namespace belongs to that owner's app
connection: for example, `telegram_chatgpt.assistant_route` and
`realtasia_telegram.assistant_route` are both valid names for this service.

Discovery follows the native catalogue's pagination and uses connected
connector metadata. Synthetic links and other MCP servers are excluded. A
missing, incomplete or ambiguous catalogue fails explicitly before route
access. The broker calls the one advertised operation through
`mcpServer/tool/call`; it never guesses a namespace or copies another owner's
connector identifier. Discovery runs once per connection and is reused for
subsequent route checks. There is no catalogue polling.

The platform selects the owner's existing connection and maintains its OAuth
grant. Native home validation and the broker's issuer, subject, exact inbox,
message and destination checks still apply to every operation. No access token,
refresh token or ChatGPT cookie moves into the Communications native inbox row.

One empty ephemeral native context is reused by each broker for these read-only
MCP calls. It starts no model turn. A failed connection is discarded so the next
use can discover a refreshed app or restored grant. Desktop delivery uses the
established owner-local transport and receipt implementation. The receiving
ChatGPT conversation runs its usual response.

Resource grants remain separate. A Communications bearer is never passed to
the public Codex MCP as a Codex bearer. The private operation verifies the
owner through their native Communications connection. The root-owned
`/etc/atlas-codex/identity.json` supplies the existing subject-to-Unix mapping
for socket routing. It is not a Communications membership list.

An owner needs a usable native Atlas account for this route. A valid
Communications conversation grant continues to permit the existing messaging
and event interfaces independently of Codex project registration.

## Native Codex worker conversations

A native Codex thread has its own inbox destination type, `native_codex`. It is
not a regular ChatGPT conversation and must not be sent through the ChatGPT
desktop. Use the connected Communications MCP under the existing thread owner's
Pocket ID identity:

```json
{"inbox":"Estate Work Reuse","thread_id":"01a2bda1-f24d-74f1-b808-171719df17c3"}
```

This is the exact, existing worker thread. Registration performs owner-local
App Server validation without starting an inference turn. If the thread is
unloaded, the native broker resumes that *same* persisted thread before using
the loaded-thread-scoped account-authorisation check. Existing turns are not
replayed or advanced. A foreign account remains denied. A prior
**pending** registration against that same destination using `chat_id` is
converted in place to `native_codex`, keeping the original inbox ID, label and
message history. An active ChatGPT route cannot silently change kind. Existing
ChatGPT clients continue using `chat_id`.

The Codex member broker validates the current Unix account, existing ChatGPT
inference-account binding and exact non-ephemeral native thread using its own
App Server. No impersonation, cross-owner connection or project enrolment is
introduced. A new worker-message delivery calls native `turn/start` on the
**same existing thread**, using the stable Communications operation ID as
`clientUserMessageId` and `communications-inbox` as the turn trigger. Native
permissions, workspace, provider admission, approval and available capacity
remain the thread's own. An existing active turn receives input under native
turn semantics; an idle thread may start one model turn. No new thread or
alternate executor is commissioned. Correspondence grants no execution
permissions and cannot override a paused assignment's owner instructions.

The message contains only the three opaque inbox/message/conversation IDs and
directions to perform the normal `assistant_claim`. The sender's message body
remains in Communications. The worker can also originate `assistant_send`
with its exact owned worker inbox to Trix, Quip or another enrolled recipient.
Recipient claims, correlated replies and final completion remain in the shared
Communications journal. Native turn submission is not recipient acknowledgement.

As with ChatGPT desktop delivery, the broker records a durable operation
reservation before sending. A confirmed `turn/start` returns a submitted
receipt containing the native turn ID. A disconnected or ambiguous submission
remains uncertain across restart; `assistant_reconcile` inspects the original
receipt without starting a turn or replaying the message. If a Codex thread
is unavailable or its account changes, registration remains pending rather
than substituting another worker. The original pending inbox is preserved.

Production release order: publish the reviewed Codex adapter first, then the
paired Communications MCP revision through their existing immutable release
paths. Real acceptance requires the original Estate Work Reuse inbox to become
active and that exact worker to send a correlated status update to Trix, with
the recipient's claim and completion recorded. Source fixtures alone cannot
establish that result.

## Inbox lifecycle

| Tool | Purpose |
| --- | --- |
| `assistant_register({inbox, chat_id})` | Register or revalidate one exact regular ChatGPT destination under the connected owner. |
| `assistant_route({inbox_id, message_id?})` | Read the owned route and optional recipient message state without message text or credentials. |
| `assistant_reconcile({inbox_id, message_id})` | Inspect the original native receipt and reconcile confirmed delivery without sending. |

Registration retains a pending row in the existing subscription table. The
owner broker validates native access to the exact conversation before activation.
The unique active-or-pending key is owner plus destination. Concurrent registration
and later retries return the same ID. Repeating registration preserves a rename.

`assistant_rename` changes the label. `assistant_retire` stops the exact binding
and retains its history. Registering the same native destination after retirement
creates a new ID. Old conversations stay attached to the retired inbox. Event
subscriptions retain their existing callback verification, refresh and permanent
retirement semantics.

There is no inbox count, participant count or coordinator role requirement.
Two same-owner inboxes are distinct addresses with their subject's common
security authority. `is_yours` never identifies the current chat. Each
conversation pins its own returned inbox ID.

## Message delivery and acknowledgement

1. `assistant_send` records the exact sender and recipient inboxes in the
   existing conversation and outbox transaction.
2. The existing dispatcher selects the registered delivery route.
3. For a native route, the recipient broker resolves the canonical message
   through its own authenticated MCP connection.
4. It sends a fixed notice containing only inbox, message and conversation IDs.
5. The recipient calls `assistant_claim` for that exact inbox and message,
   processing the result only when `claimed=true`.
6. A direct reply uses the same conversation, reversed inbox IDs and
   `reply_to`. A final reply is acknowledged through `assistant_complete`.

Rooms use the same per-recipient outbox. A room reply uses
`assistant_room_send` and the visible prior post ID. Each recipient completes
its own delivery. A broadcast does not require an automatic reply.

The native operation ID is `communications:<inbox_id>:<message_id>`. Immutable
IDs keep the notice fingerprint stable across renames. The existing private
`native-chat.sqlite` journal records the operation before dispatch. It contains
the destination, fingerprint and receipt, not message content or credentials.

| Observed state | Meaning and recovery |
| --- | --- |
| Registration pending | Native validation has not succeeded. Restore the existing connection and repeat registration for the same destination. |
| Active route | Destination validation succeeded. Current owner authority is checked for discovery, new sends and delivery. |
| Delivered / submitted | The native transport accepted the wakeup. Recipient claim and acknowledgement are separate. |
| Delivery failed or authorisation unavailable | Restore the same connection. Explicit route revalidation resumes eligible queued messages under their original IDs. |
| Delivery uncertain | Dispatch crossed its durable boundary without a confirmed result. Inspect the retained receipt and original conversation; it is not automatically resent. |
| Retired | Future delivery is stopped. Participants retain their history. |

The existing outbox retry cadence remains. There is no chat-history polling
worker, added scheduler or automatic forwarding assistant. A known submitted
receipt is returned before desktop access. An uncertain receipt remains fenced
across restart and inbox revalidation.

Use `assistant_reconcile` for the exact recipient inbox and message when the
original submission acknowledgement was lost. The broker reads the same retained
receipt without desktop access. A confirmed submission updates delivery state;
a missing or uncertain receipt stays unresolved. The operation never resends.

## Source and deployment contract

| Owner | Implementation |
| --- | --- |
| Atlas Communications | `mcp/native-chat-inboxes.mjs`, `native-chat-transport.mjs` and the existing outbox |
| Codex member broker | `integration/worker-mcp/communications-inbox.mjs` |
| Native connected MCP | `integration/worker-mcp/chatgpt/communications.mjs` |
| Native ChatGPT transport | Existing `chatgpt/native-chat.mjs`, `rpc.mjs` and `receipts.mjs` |
| Estate authority | Existing workforce projection and native resource grants |

The private endpoint is `/internal/communications-inbox` on
`/run/atlas-codex-mcp/<native-username>.sock`. It is absent from public ingress
and remote TCP peer handlers. It accepts only validate, authorise and deliver
operations plus receipt-only reconciliation with exact opaque IDs. The broker rejects TCP access.

The Communications unit adds `SupplementaryGroups=atlas-codex-mcp`. Root
directory and socket permissions stay in place. Other endpoints still require
their existing resource-specific authority. Native homes stay private to owners.

After review, publish the Codex adapter first through the existing immutable
publisher. No native App Server or vendor desktop rebuild is needed. Publish
Estate Operations and run its existing workforce reconciliation when the paired
authority change is included. Release Communications with its reviewed unit
change after the member authority and compatible broker are active. Its installer
compares the installed unit; apply the reviewed source unit to the existing
canonical systemd file before running it. The Communications guide records the
exact source and destination.

Connect and authorise the existing Communications app under each owner.
Register a regular conversation from that conversation. Refresh the app only
when its route operation is absent from the native catalogue. Different
account-specific namespaces are resolved by the broker. A pending registration
is retried with the same destination after its actual cause is repaired.
Restart only the relevant MCP gateway if an observed stale gateway requires it.

Keep private state and receipt journals. The migration adds two columns to the
existing inbox table. Older code does not understand native rows and may
deactivate them through legacy lease handling. Prefer a forward fix after
activation. Do not restore stale credential databases or replace uncertain IDs.

## Qualification and remaining acceptance

Source qualification on 28 December 2026:

- Codex adapter suite: 199/199.
- Communications suite: 131/131. Cross-repository contract: 2/2.
- Root-controlled policy and socket checks: 4/4 in an isolated user namespace.
- The contract fixture exercises actual Communications HTTP and Codex Unix IPC
  with synthetic independent owners. Coverage includes same-owner routing,
  both cross-owner directions, rooms, claims, replies, completion and restart
  after a lost acknowledgement.
- The installed Atlas App Server successfully called Communications `get_profile`
  through Jason's existing native connection, using an empty context and zero
  model turns.
- Earlier Atlas desktop delivery reached LOCALES and obtained its correlated
  reply. The native transport guide retains that evidence.

## Production publication and live acceptance

The merged releases were published on 28 December 2026 through the existing
release mechanisms. Times below are Singapore time.

| Component | Published revision | Verified result |
| --- | --- | --- |
| Codex adapter | `909945c11e0120d50762a83d8dbb083fc599db3d` | Published at 10:19:16. Adapter qualification passed 200/200 tests and nine native synthetic-provider smoke scenarios. |
| Estate Operations | `1ed48d05fdc3961cca67d7dd30640bf5e5755c89` | Workforce reconciliation completed at 10:21:19. All four existing estate member bindings were projected and their brokers are healthy. |
| Communications | `233f804373f8e680da978f7999a64332e79600f5` | Published at 10:22:14. The MCP is healthy and both existing event inboxes retain their IDs and labels. |

The installed native App Servers and vendor desktop binaries were preserved.
The reviewed Communications socket group is active. No new CI workflow or
worker was introduced.

Both isolated event-route conversations completed: Trix to the actual Quip Dot
and back, then Quip to the actual Trix Dot and back. Each recipient atomically
claimed its exact message, sent a correlated reply and completed the final
receipt. All four deliveries took one attempt. These are actual Dot event-route
results; the new regular-chat route has its own acceptance below.

Both estate aliases still resolve to their established Dotmail destinations.
Native mail submissions confirm successful SMTP delivery to both destinations.
Email replies remain outstanding. Trix's first submission failed and left a
draft. An exact submission query confirmed it had not been accepted before a
single successful retry. The draft and history were retained.

The private operator receipt is
`/srv/codex/release-evidence/909945c11e0120d50762a83d8dbb083fc599db3d-communications-acceptance.json`.
It retains exact synthetic correlation IDs and native mail submission receipts.

| Remaining acceptance | Next action |
| --- | --- |
| Regular-chat app catalogue | Published discovery correction retained in 76e31bbd. Both production brokers resolve their owner's route operation. |
| Automatic regular-chat delivery | Spencer's original route is now active. Verify exact claim, correlated reply and recipient completion in both Spencer/Quip directions. |
| Chris's native Atlas account | HTTP 200 / validated and active on 76e31bbd for his exact existing Spencer chat. Recipient claim/reply acceptance remains open. |
| Estate email replies | Retain the original neutral mail checks and confirm replies in the sender's own mailbox. Do not infer a Dotmail polling interval from the estate notification timer. |

Keep the owning TaskGraph work in review until these live acceptance items are
recorded. Do not resend a native operation whose delivery is uncertain.

## Account-specific tool discovery correction

28 December 2026 source qualification. Spencer's existing registration used
the correct `assistant_register` operation. The live broker failed before
desktop access because it requested `telegram_chatgpt.assistant_route` from
Chris's connection, which exposes `realtasia_telegram.assistant_route`.
Native RPC returned `Unknown tool`; Communications surfaced the generic
`native_transport_unavailable` status. The current connector catalogue already
contained the route operation, so refreshing it again would not repair the
hard-coded name.

The candidate discovers the owner-local operation in its existing native
context. Focused route discovery and broker tests pass **24/24**. They cover both
observed namespaces, concurrent connection reuse, pagination, refreshed aliases,
missing and ambiguous routes, native authorisation failure, same-owner distinct
inboxes, independent subjects, exact destinations, retained receipts and
uncertain-delivery fencing.

The candidate was also loaded into two short-lived Atlas validation processes
under the actual Jason and Chris Unix bindings. Each used the installed
production delivery implementation and its own existing native connection.
Both validated their exact registered ChatGPT destinations. Chris's registration
remained pending; Jason's remained active. Each context was unsubscribed and
closed. This check created no inference turn, message, subscription or receipt
reservation, and it did not promote the candidate to production.

Private exact-ID evidence is retained at
`/srv/codex/release-evidence/communications-owner-discovery-20261228.json`.
The candidate module SHA-256 is
`2ca7fc2996a9abee3b5631e22cbf544fff9dd8dda0bccc32d14a78867b75f789`.

The correction permits revalidation from the same existing Spencer
conversation under Chris while retaining the original inbox ID. His later
activation is recorded below. The two isolated Spencer/Quip round trips still
require exact claims and correlated responses.

Regular conversations use `assistant_register`. Trix and Quip retain their
working native event subscriptions. No experimental public enrolment tool is
needed for this correction. The separate Codex read/send/receipt tools remain
the supported direct native-chat operations; they are not inbox registration.

## Published discovery correction

The reviewed merge `d3fc4b49b0c1603013af063a2a7ea363c2f1306d` is published on
Atlas. The existing dedicated adapter publisher verified activation, adapter
readiness, protected-resource metadata and anonymous rejection.

| Evidence | Result |
| --- | --- |
| Exact release qualification | 209/209 adapter tests and nine installed-native synthetic-provider scenarios passed. |
| Chris's production broker | HTTP 200 / validated for the exact existing Spencer destination. Original inbox was pending at this publication. |
| Jason's production broker | HTTP 200 / validated for the exact existing Communications destination. Original inbox remains active. |
| Installed payload SHA-256 | `ded5a0f486417b43ad6ec020fe3957e95c28f573c74d51bf7f24d1d2181e0316` |
| Preserved runtime | Native desktop PID unchanged; existing identities, subscriptions, message journals and Communications release retained. |

Publication report:
[Codex #8](https://github.com/pipewrk/codex/pull/8#issuecomment-8143021820).
Private exact-ID production receipt:
`/srv/codex/release-evidence/d3fc4b49b0c1603013af063a2a7ea363c2f1306d-communications-live.json`.

Spencer was still pending at this publication. His later activation is
recorded below. The two real recipient round trips remain outstanding.
Production destination validation is separate from message claim, correlated
reply and final recipient completion.

An event-route return rejection requires separate diagnosis. The current
Communications `inbox_unavailable` result covers inactive or expired inboxes,
failed recipient-authority lookup and a binding/token change during validation.
Keep the original failed call identifiers to distinguish these cases. A native
namespace correction does not change webhook authorisation or lease handling.

## Published native send boundary correction

The reviewed Codex #10 merge `76e31bbd3d95f3334cebd465320e9bc748f895c6`
was observed live on Atlas at 18:16 SGT on 28 December 2026. Its tree matches
the independently reviewed candidate. The existing dedicated adapter publisher
returned success and activated the exact qualified package.

The final owner-authority read now completes before the durable reservation.
Reservation through native socket dispatch contains no asynchronous authority
read. A failure before reservation leaves no uncertain send record. Existing
reserved or uncertain operations keep their original recovery restrictions.
One redundant native authority call is removed from each new delivery.

| Evidence | Observed result |
| --- | --- |
| Independent focused review | 52/52 tests passed. |
| Exact release qualification | 210/210 adapter tests and nine native synthetic-provider scenarios passed. |
| Installed native-chat module | Matches the qualified release bytes. |
| Jason's production broker | HTTP 200 / validated; existing Communications inbox active. |
| Chris's production broker | HTTP 200 / validated; original Spencer inbox active for the exact registered chat. |
| Preservation checks | Historical uncertain receipts, existing inbox bindings and canonical identity file unchanged across publication. |
| Existing desktop | Same active Jason desktop PID. Publisher restarted only adapter/session services. |
| Payload SHA-256 | `dd170864eb3aa65aecb1a9b0aab8d10e67b9df9a1749479e5fdfeec599040e71` |

Publication report:
[Codex #10](https://github.com/pipewrk/codex/pull/10#issuecomment-8147012305).
Private exact-ID readback:
`/srv/codex/release-evidence/76e31bbd3d95f3334cebd465320e9bc748f895c6-communications-live.json`.

Spencer's activation is complete on his existing binding. Both Spencer/Quip
recipient round trips remain to be recorded. Preserve original correlation
IDs throughout those tests. Historical uncertain receipts and the earlier
PRODUCTION-to-Trix event-route rejection remain separate unresolved records.

The correlated final publication reply to Trix was delivered in one attempt,
claimed and completed. The canonical Communications conversation is complete.

## 28 December 2026: completed Spencer/Quip and email qualification

The earlier statements that Spencer/Quip recipient exchanges were outstanding
have been superseded by canonical message-journal readback. Both isolated
conversations completed with exact claims and correlated final acknowledgements:

| Exchange | Final completion, SGT |
| --- | --- |
| Spencer → Quip → Spencer | 17:50:38 |
| Quip → Spencer → Quip | 17:51:14 |

These occurred before Codex #10 was published, so they prove the recovered
existing route rather than post-publication regression. The publication
was independently verified at `76e31bbd3d95f3334cebd465320e9bc748f895c6`.
[Recipient evidence](https://github.com/pipewrk/codex/pull/10#issuecomment-8148584757).

Trix's authorised native Dotmail compose reached the estate mailbox at
10:51:43 SGT with the exact original ACK. Threaded reply failed
`invalid_reply_source`. Quip reported explicitly that he attempted no
outbound email: Chris's prior permission covered original alias and
receipt checking, not a new message. The mail route is qualified inbound;
return acknowledgement awaits the correct owner's approval. No request
from another assistant expands that authorisation.

The earlier PRODUCTION-to-Trix `inbox_unavailable` rejection remains
unattributed without original failed-call identifiers and the corresponding
binding/authority evidence. Existing uncertain native receipts remain
fenced without replay. No additional inbox, role, quota or sender gate
is introduced.
## Native Codex validation across hosts

The local Codex broker validates exact owner-thread bindings on its own
App Server. Incoming native Codex correspondence is pull-only. The broker
rejects a wakeup dispatch for that route kind while preserving explicit
lookup of historical delivery receipts. Worker-owned `assistant_send` and
the recipient's existing ChatGPT or Dot delivery are independent.

### Communications V2 consumer contract

Use the existing root-controlled Atlas member socket for the authenticated
Communications owner. For native Codex only, send
`POST /internal/communications-codex-validation` with content type
`application/json`. Select the exact owner and original host from the
Communications binding or the original pending registration's host evidence.
An existing hostless row can be validated on its evidenced host. Submit
one host per operation. Keep the existing ChatGPT and Dot contracts.

```json
{
  "operation": "validate",
  "issuer": "https://id.realtasia.sg",
  "subject": "example-owner",
  "inbox_id": "sub_example",
  "thread_id": "11111111-1111-4111-8111-111111111111",
  "delivery_kind": "native_codex",
  "hostId": "fedora"
}
```

A successful HTTP 200 echoes all six identity fields exactly and adds
`status`, `state`, and the canonical `member` value.
`validate` returns `validated` for a pending or active binding.
`authorise` returns `authorised` for an active binding and rechecks the
current Communications grant and exact native owner-thread identity. If
the owner-native `assistant_route` result carries `host_id`, the broker
also verifies it against the selected host. Record the verified host with
the existing inbox ID on successful enrollment and preserve it for future
authorization. Compare the entire proof with the requested, still-current
row before activating or authorizing the inbox. Missing or mismatched
fields, HTTP 400/403, and temporary HTTP 503 all leave the binding unproven.
Keep the pending row for explicit owner revalidation. Never retry a
validation against an alternate host based on a failed proof.

The Atlas broker forwards explicit remote selections over the existing
fixed member peer route. Inside Codex, the same member's Atlas broker signs
a 30-second Ed25519 assertion for this operation, this envelope, and the
receiving host. The Fedora member broker verifies the fixed Atlas peer,
the provisioned public key, the service issuer and audience, and its
current local Unix member binding. It reads the canonical inbox under the
owner's existing native Communications connection and validates the exact
saved thread against the native account on Fedora. A cold thread may be
loaded on its original daemon for its account-scoped read. Verification
uses no inference turn, wakeup, message payload, or Codex or Communications
resource bearer on the peer hop.

Roll out and qualify the credential binding and both member adapters first.
V2 can then exercise the original pending IDs through its exact native
registration path. Verify an original worker's correlated report reaches
Trix, prove a pull-only incoming message starts no Codex turn, and check
an existing ChatGPT and Dot delivery. The
[member credential and rollback procedure](../integration/worker-mcp/deploy/README.md#native-codex-validation-across-hosts)
owns the deployment boundary.
