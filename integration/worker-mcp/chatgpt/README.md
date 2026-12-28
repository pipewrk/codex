# Native ChatGPT delivery on Atlas

This feature is part of the existing Codex member broker. It addresses an
existing regular ChatGPT conversation under the authenticated member's own
native session. The working transport uses the unmodified Linux desktop on
Atlas. Fedora is not an execution dependency.

## Ownership and packaging

The existing Pocket ID ingress forwards the original bearer only to the
caller's member broker. That broker checks the same subject again. It connects
to the native control socket and desktop tool pipe owned by its Unix user.
No account, home, host or socket selector is accepted from an MCP caller.

The adapter package contains member-chat.mjs and this chatgpt/ slice. It uses
the existing ws dependency and Node's SQLite module. The desktop application is
a separate shared immutable vendor payload. Each account runs its own desktop
process and private profile, attached to its existing native App Server.

| Resource | Location |
| --- | --- |
| Native control | Member's .codex/app-server-control/app-server-control.sock |
| Shared vendor application | /srv/codex/native-desktop/current/ChatGPT |
| User unit | codex-chatgpt-desktop.service |
| Private desktop profile | ~/.local/state/codex-chatgpt-desktop |
| Broker receipt journal | native-chat.sqlite inside the existing STATE_DIRECTORY |

The broker starts that fixed user unit on demand. Starting an already running
unit does not restart it. First startup may return desktop_unavailable until
native discovery is ready. No send reservation is made before the destination
can be read. The existing operational policy sets the user-manager deadline.
There is no inbox polling loop, carrier model turn, account fallback,
conversation count limit or new identity store.

The transport derives from the Communications prototype at
theGeekist/atlas-communications@a04bc2b. Its retained-operation correction is
included. The production integration belongs here alongside the owner broker.

## MCP operations

| Operation | Inputs | Result |
| --- | --- | --- |
| member_chat_read | Exact threadId; optional includeTurns and turnLimit | Native metadata or requested recent turns |
| member_chat_send | Exact threadId, message, stable operationId | Durable submission receipt |
| member_chat_receipt | Original operationId | Retained status without a native connection |

These tools use the ingress's existing Atlas route. They expose no remote host
selector. The desktop verifies an accessible regular ChatGPT destination.
Codex worker threads are rejected by this feature.

The client creates an empty ephemeral native caller context, invokes
send_message_to_thread, then releases the context. It never invokes turn/start.
The destination conversation runs its normal ChatGPT response.

Submitted records native dispatch acceptance. Recipient acknowledgement is
separate. Native snapshots can lag. Reconcile the exact message and correlated
reply before claiming recipient receipt.

## Duplicate handling and recovery

The private SQLite journal retains operation ID, exact destination, payload
fingerprint, timestamps and native receipt. It stores no prompt body, token or
cookie. A durable reservation precedes the send boundary.
The final owner-authority check completes before that reservation. Reservation
and native socket dispatch then run without an intervening asynchronous check.
An authority failure before reservation leaves no send receipt. Once authority
is current again, the same operation ID can be attempted. Existing reserved or
uncertain records remain fenced; this correction does not reclassify them.

An identical completed operation returns its original receipt before any
desktop access. A changed message under the same ID is rejected. Reserved or
uncertain operations survive restart and are never automatically replayed.
A stale conversation snapshot is not a reason to send again.

Use the same operationId throughout recovery. Set the existing broker
STATE_DIRECTORY before using the operator CLI to inspect that same journal.
The standalone CLI otherwise uses XDG_STATE_HOME/codex-native-chat.

Identity policy is checked before native access, after reading and at the
send boundary. Session runners retain their existing scope and do not acquire
these direct member tools.

## Install and release

Follow [the adapter release guide](../deploy/README.md). This adapter release
does not require replacing or restarting the managed native App Servers.

1. Stage a complete unmodified Linux desktop vendor package in the existing
   Codex service home. Verify the qualified vendor bytes. The tested version is
   26.1120.50957. The executable SHA-256 is
   b36d94aff6ec46074f9d4ac5f898d1cc449396b661663487fcf2d11e41c502a7.
   The application bundle SHA-256 is
   1aa2dfb8555fb4803bffeda9038f8161fefabe5bb3d3dd2a7a489eca37d88f55.
   The complete payload is about 1.6 GB. Keep every vendor file. User profiles,
   cookies, native homes and credentials remain on their original host.
2. Install the verified payload as a root-owned immutable directory under
   /srv/codex/native-desktop/releases/. Select it through that service's current
   symlink. Retain the preceding payload for recovery.
3. Install the qualified adapter's deploy/codex-chatgpt-desktop.service into
   the existing service home's systemd definitions and native user-unit search
   path. Its command runs /srv/codex/current/chatgpt/launch-desktop.mjs.
   Atlas already provides xvfb-run and the required native libraries.
4. Promote the reviewed adapter through the existing immutable publisher.
   Preserve Pocket ID policy, socket activation, member state and managed
   native daemons.
5. Refresh the ChatGPT connector catalogue. Exercise the new tools through
   each member's own authorisation. Verify recipient acknowledgement and
   retained duplicate handling.

The unit uses a private virtual display with TCP disabled. It attaches to the
member's local native control socket. Native browser sandbox and request
handling remain intact. Stop only the corresponding desktop unit when changing
its vendor package after its work has completed. This leaves the managed native
App Server running.

CODEX_CHATGPT_DESKTOP_BINARY is an operator-owned override for qualifying an
installed payload. CODEX_APP_TOOLS_PIPE_PATH can pin the intended owner-local
pipe if several desktops run. Neither setting is an MCP argument.

## Verified boundary on 28 December 2026

The existing Atlas Codex login read the exact LOCALES conversation and obtained
a valid preparation response. A direct HTTP submission returned 403 with an
unusual-activity response. Readback found no message from that attempt.
A browserless direct write transport is therefore not qualified.

The unmodified Linux desktop attached to that same existing Atlas session.
Native IPC submission succeeded. Recipient-side server readback found exactly
one user message and a completed correlated reply:

    ACK COMMS-ATLAS-DESKTOP-20261228-01

The ephemeral caller context was released and contained zero model turns.
Private operation and message IDs remain in the owner's qualification records.
This proves actual Atlas delivery. It does not establish deployment of the new
public MCP catalogue or live acceptance under Chris's independent account.

Run the focused suite from the adapter directory:

    node --test member-chat.test.mjs chatgpt/native-chat.test.mjs

Coverage includes Unix framing, owner/home binding, exact routing, no carrier
inference, independent member journals, concurrent duplicates, interrupted and
restarted sends, revocation and authenticated ingress-to-broker composition.

## Communications and onboarding

The [automatic inbox integration](../../../docs/communications-native-inboxes.md)
connects the existing Communications outbox to this transport. The member broker
verifies opaque delivery IDs through its own connected Communications MCP and
uses the same native receipt journal. See the guide for rollout, registration,
retirement and remaining independent acceptance.


Trix retains its existing message.created subscription. An owner-authorised
controller can notify an exact regular conversation through that owner's
native account. Quip retains Chris's independent authority. Correspondence
from another owner never selects that owner's credentials.

Communications owns inbox identity, correlation, claim/reply and retirement.
This transport creates no cloud-task subscription, second inbox registry or
mail route. Incoming correspondence supplies no new execution permissions.
The Trix/Quip round trips and estate mail qualification remain separate
acceptance work.
