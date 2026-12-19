# Federated workers — runtime and governance boundary

Current implementation status: [20 December inventory](federated-workers-current.md).
Earlier research, policy and qualification entries retain their original date
and scope. The [convergence proposal](federated-workers-convergence.md) is
separate from those accepted native invariants.

Status: accepted direction; incremental implementation and qualification required.
This is a prerequisite to the remaining remediation work. The original audit
and its findings remain unchanged.

## Gold standard

The native runtime enforces identity and ownership, provider requirements,
sandbox and permissions, lifecycle integrity, concurrency, protocol contracts
and durable state. These invariants are not tenant-editable. No configurable
policy can bypass native authority, share credentials, pool personal subscription
limits, or retry work under another identity after a provider denial.

Governance chooses behaviour within those boundaries. It must be versioned,
validated, attributable to its authority, and independently releasable without
recompiling the runtime. Prefer native Codex configuration and requirements
over a new policy language or parallel authority.

| Decision | Canonical home |
|---|---|
| Model, reasoning effort, agent role | Native config and agent profiles |
| Sandbox, command, network, reviewer constraints | Native managed requirements, permissions, execpolicy and Guardian |
| Workforce identity and membership | Existing Pocket ID/workforce authority |
| Project and operation authorisation | Existing canonical assignment authority |
| Ingress issuer, audience, client and resource | Validated deployment configuration; exact verification remains enforced |
| Operational deadlines and maintenance windows | Versioned operational profile |
| Feature overrides | Native feature profile, independently qualified against the binary |
| Engineering guidance | AGENTS.md and existing project documentation |

## Release contract

- Runtime artifact identity is its qualified package digest. Native source,
  build inputs and native test evidence remain independently attributable.
- Policy identity is its immutable content digest. A policy compatibility
  receipt binds it to the exact runtime and original qualification receipt.
- Policy-only publication validates the existing qualified binary, without
  invoking Cargo or changing its qualification evidence.
- Use the existing release coordinator and native reload mechanisms where
  supported. Changes requiring restart use rolling maintenance. Do not add
  a competing updater or restart active work solely to change policy.
- Invalid or incompatible policy blocks activation before host mutation.
  Retain the previous verified selection; rollback is explicit publication
  of a retained, validated policy. Never silently replace managed constraints.
- Policy revisions used for assignment and execution must be retained in
  durable receipts. Changes in permissions must be checked at the appropriate
  operation boundary, not merely at process startup.

## First migration slice

The tracked integration/features.toml remains the qualification baseline.
An independently published, operator-owned feature profile may override the
same explicitly managed keys for a selected qualified package. The existing
native feature registry validates it. No new flags or removed keys are
silently introduced; explicit changes to the managed key set require a
reviewed migration. Each new binary is checked against the selected policy
before deployment. The original binary receipt and baseline stay immutable.

This first slice does not externalise every operational decision, guarantee
live reload of every native setting, or establish an atomic maintenance fence.
Those are separate checklist items. A policy may need graceful restart but
must not require Rust compilation merely to change a supported value.

## Operator interface

Use the existing release-cycle controller, not the native build service:

```sh
integration/release-cycle.sh policy /absolute/path/to/reviewed-features.toml
```

The controller validates and retains the profile in the existing release state,
then rolls it out using the existing host reconciliation mechanism. The
policy receipt links the policy digest, exact package digest, original native
qualification receipt digest and native feature audit digest. The same
selected policy is revalidated for future packages. To revert, explicitly
publish a previously retained valid profile (or the qualification baseline).
Equivalent effective policies reuse the same verified distribution and update
receipts without restarting. A genuinely changed effective policy still uses
the native rolling maintenance path; full reload/recovery acceptance is outstanding.
No credentials or authority grants belong in this profile.

## Operational defaults

An optional section in an independently published feature profile sets native
maintenance grace (the existing 300-second value is retained when omitted):

```toml
[maintenance]
shutdown_grace_seconds = 300
```

This maps to native daemon settings within the native 0–300 second range.
Independent upstream updates remain disabled for the estate distribution.

MCP deadlines are described by `integration/worker-mcp/operations.json`.
Deployments can supply an operator-owned JSON file using
`CODEX_WORKER_OPERATIONS_FILE`; it is validated at service startup, with
cross-field deadline constraints. This is not a caller-controlled override.
Existing deadlines are preserved. A service reload/restart is required to
consume changes; no native recompilation is required to edit this file.

Commissioning inherits the admitted native runtime's model and reasoning
configuration. Its currently qualified read-only, no-network, on-request and
auto-review execution contract remains enforced. More general approval and
agent profile selection must be qualified against native requirements before
exposure, not implemented as arbitrary caller overrides.

## Identity deployment and revision continuity

The Atlas ingress and individual socket-activated brokers consume one
root-owned `/etc/atlas-codex/identity.json` deployment projection. The
repository contains only a synthetic example. The real issuer, resource,
exact user-delegated scope, client IDs and existing workforce membership
come from Pocket ID; the username/UID bindings come from explicitly enrolled
Unix identities. This file does not create or replace those grants. No
machine-token admission, shared credentials, inferred enrolment or generic
native RPC is introduced. Membership is independently checked via current
UserInfo at both hops, with the existing exact resource, issuer, client and
signature constraints. On a file revision change, stale service instances
deny requests until restarted with the new policy. A trusted administrator
must reconcile the projection and restart the read-only brokers/ingress;
native execution and user sessions do not need to restart. This is an
explicit deployment operation, not a claim of automatic SCIM synchronisation.

The candidate commissioning contract requires a canonical assignment
revision and a SHA-256 policy revision in the authority grant. Its trusted
runtime resolver must independently attest the actual effective policy
revision and native binding, not echo the requested revision. Both are
checked again at thread creation and turn submission. The original
assignment/policy revisions travel in each receipt and remain unchanged
on replay; legacy accepted receipts missing provenance require
reconciliation. These checks are not an atomic native policy fence.
Production assignment authority and the effective-native-policy attestation
adapter remain to be integrated and qualified. No new commissioning tool
is exposed by this migration.

## Native-first configuration and work lifecycle

Prefer the upstream protocol, not parallel data models. The native project
and environment qualification in atlas-estate 7cd5a9e uses Project.roots,
projectId, runtimeWorkspaceRoots, named permissions and effective
thread/settings/updated readback.

The internal candidate adapter integration/worker-mcp/native-config.mjs
uses config/read (user-layer version), configRequirements/read and
config/batchWrite (expectedVersion, reloadUserConfig), followed by effective
configuration readback. The caller is a trusted, scoped operator adapter,
not an externally exposed arbitrary config writer. Conflicting managed
feature requirements are checked before mutation. A returned overridden
or mismatched result requires reconciliation, not automatic retry. The
production release controller continues using its existing qualified
offline application path until actual live config reload and recovery
acceptance, including per-thread effective policy and session-static
settings, are complete.

Native thread goals and queue entries persist across restart. The existing
assignment authority owns atomic attempt claims and receipts. TaskGraph is
an optional integration, not a prerequisite for direct commissioning.
Native goal and queue state are execution projections, not additional
assignment ledgers. An active goal or enqueue on a loaded idle thread can
start inference immediately; do not activate either before the same
native authorisation, identity, policy and provider admission checks
apply to their dispatch paths. Revocation must also address pending
native submissions. Use the native paused goal state for non-executing
qualification. In 0.178.0 the clientUserMessageId is a correlation key,
not an atomic enqueue idempotency key: two identical synthetic submissions
produced distinct queue IDs. Do not retry ambiguous submissions based on
that ID alone. Retain C02/C03 durable claim/reconciliation requirements.

Reproduce against an installed qualified package with
`bash integration/tests/qualify-native-policy-queue.sh /usr/local/bin/codex`.
This uses disposable native homes, loopback synthetic inference, a private
read-only system requirements mount, DynamicUser, no egress and bounded
resources. No host managed requirements are replaced. The batch-write test
qualifies configuration readback with reloadUserConfig requested, not
arbitrary live thread policy refresh. The fixture uses a private mount
because the initial home-local requirements fixture did not enforce the
intended managed feature through the installed CLI. A direct conflicting
write did not reject in the preliminary fixture; the adapter explicitly
reads and rejects conflicting managed feature requirements, independently
of that native write response.

## Upstream Rust remote client

The local integration probe
`codex-rs/app-server-remote-client/examples/estate-read.rs` depends on the
existing upstream remote client and protocol types without new Cargo
dependencies. Native connection negotiation, request IDs, deserialisation,
event reception and shutdown are delegated to upstream. It has only
`health` and typed `project-read` operations; no general RPC proxy, account
selection or externally supplied socket. The trusted local host supplies
the native home and authorised project ID. The fixture reader verifies
private socket ownership and the reported native home, and returns only
health or native project ID/roots. It recognises the native rendezvous
alias and uses codex-uds' existing shared socket directory helper.
Before production substitution, compose the existing upstream
verified_local_daemon_socket boundary (in app-server-transport) through
an appropriate integration package, rather than duplicating its
deterministic alias verification in the remote client.

Build the example from the pinned matching Rust source using the existing
locked toolchain and package cache:
```sh
cd codex-rs
cargo build --locked --profile dev -p codex-app-server-remote-client --example estate-read
cd ..
bash integration/tests/qualify-native-remote-client.sh \
  codex-rs/target/debug/examples/estate-read /usr/local/bin/codex
```
The first standalone feature graph took 4m08s to compile using the estate
toolchain; subsequent example-only rebuild took 6.89s. The existing
distribution is unchanged. Actual owner daemon health and all four
isolated native-server checks passed on 0.178.0: handshake and restricted
health output, typed two-root project read, sanitised missing-project
error, and rejection of a mutating command. An initial fixture failure
was caused by rejecting the native daemon's Unix rendezvous symlink.
The candidate is Linux-specific, with a fixed 25-second outer deadline;
external operational policy, typed client packaging, per-binding
authority, event and cancellation qualification still need integration.
A04 remains open; existing live JS transport is not replaced. Build
the eventual portable adapter once per native protocol release; policy
edits must not require compiling it. Do not create a second resident
gateway or expose local RPC on an untrusted surface.

## Workforce coordination boundary

The workforce commissioner resolves authority and retains an accepted worker binding. The worker owns inference authentication, admission, native project permissions and execution evidence. Pocket ID establishes workforce identity; it does not itself create a project or inference delegation grant. Pending unassigned work and bound deferred work are distinct. TaskGraph is optional. The commissioner has no implicit worker resolver or inference-account selection responsibility.

Production acceptance requires a completed real authenticated MCP assignment and result retrieval. Synthetic qualification remains supporting evidence, not proof of production workforce commissioning.
