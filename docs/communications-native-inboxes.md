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

The broker uses the installed App Server's `mcpServer/tool/call` method against
`codex_apps` and `telegram_chatgpt.assistant_route`. The platform selects that
owner's existing connector and maintains its OAuth grant. No access token,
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
publisher. No native App Server or vendor desktop rebuild is needed. Release
Communications with its reviewed unit change next. Its installer deliberately
compares the installed unit; apply the reviewed source unit to the existing
canonical systemd file before running it. The Communications guide records the
exact source and destination.

Refresh the existing Communications app for each owner. Register a regular
conversation from that conversation. An older native catalogue leaves the
registration pending; repeat the same registration after refresh. Restart only
the relevant MCP gateway if an observed stale gateway requires it.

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

The new automatic route still needs reviewed publication and real recipient
claim/reply through each owner's connection. Chris's independent native
acceptance remains open. The original Trix/Quip Dot round trips and estate
mail qualification remain explicit acceptance items. Email routing does not
establish a native task or chat binding.
