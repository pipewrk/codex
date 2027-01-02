# Ordinary ChatGPT creation and inbox registration

The requested operation creates a titled ordinary ChatGPT conversation and
registers the conversation in Communications under the same signed-in Atlas
member. The completion receipt contains the original operation ID, exact
conversation UUID, kind `chatgpt` and canonical inbox subscription ID. Jason
and Chris use their own native desktop and Communications connections.

## Current native boundary

The installed owner-native desktop catalogue was queried with all thread kinds.
Its `create_thread` targets are `project` and `projectless`. The `fork_thread`
operation excludes ChatGPT conversations. `send_message_to_thread` and the
existing read operation take an existing conversation UUID. The Codex App
Server's `thread/start` creates a Codex thread. No installed native tool
exposes ordinary ChatGPT creation or an operation-keyed creation receipt.
The ordinary conversation previously created interactively and read back as
kind `chatgpt` establishes that the desktop account can create one.

The existing owner connector can register an already existing exact ordinary
conversation with `assistant_register` and read its binding with
`assistant_route`. The supported manual handoff is for the member to create
and title the conversation in their existing ChatGPT desktop, then register
its exact UUID through their own Communications connection. This is a manual
handoff, and the deterministic create operation remains unavailable.

## Binding and retry contract

The staged composition is internal until a supported owner-native provider
implements titled creation with an idempotency key and a creation receipt
lookup under the same account. The provider must deduplicate repeated create
calls for that key within the account. Its authoritative `absent` result must
carry the exact owner and operation ID. Ambiguous results stay pending and
are read again with the same key. Title searches cannot reconcile creation.

The broker reserves the operation before dispatch and persists the exact
UUID before registration. It verifies the title, kind and native owner in the
ordinary chat readback. Registering again uses Communications' canonical
member and destination binding. Once a subscription ID is known, retries
must reconcile that same subscription. A completion receipt is written only
after an active route confirms the exact issuer, subject, conversation UUID,
label and ordinary ChatGPT delivery kind. Pending receipts include known IDs.
A different title or inbox on the same key is an operation conflict.

The installed catalogue currently leaves this operation unexposed. Enabling
it requires an actual native provider and same-account acceptance under both
Jason and Chris. The fixture suite covers response loss at each handoff,
retry after a durable reservation or a pending registration, and rejection
of a wrong kind, member or inbox binding. Registration remains pull-only.
