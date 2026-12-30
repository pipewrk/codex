# Codex worker adapter service-home delivery

Atlas operational home: `/srv/codex`. Fedora uses its existing local
`/srv/codex-remote` home; its ingress, identity and deployment acceptance
are independently owned. The canonical source remains
`~/Repos/codex`, published integration ref `federated-workers`.
This is the custom JS worker broker/ingress adapter, not a replacement
for the native Codex CLI or its per-user App Server package manager.

## Existing Atlas layout

- `releases/<source-sha>` contains the immutable adapter and dependencies.
  `current` is a relative symlink. `previous` is recorded only after a
  verified compatible rollback target is established.
- `apps/worker-mcp`, `apps/release-controller`, `apps/release-template`
  reference the owning source; production does not execute those mutable
  paths as adapter code.
- `systemd/` contains the actual custom service/socket/timer/path units,
  including drop-ins. The installed native manager paths link to them.
  Root-owned system units use `/srv/codex/current` for their next start.
  The owner user-manager continues to supervise its own native daemon
  and the existing native release controller.
- `config/identity-policy` references the existing root-controlled
  `/etc/atlas-codex` policy directory, preserving its no-follow file checks.
  `config/native-distribution` references the separately maintained
  `/opt/codex` native package store.
- `data/` links to the existing systemd-managed private member receipts,
  workforce DB, session runner state, runtime inventory and the owner's
  private package/release records. The links do not change grants.
  Individual Codex homes, credentials and histories remain private and
  are not copied. Journal output stays in the native managers.
- Existing absolute hook commands and remote imports under
  `/opt/codex/worker-mcp/releases` and `current` resolve to the same
  canonical release files. Retain them as compatibility links until
  every recorded native hook and remote consumer is reconciled.
  New activation must target `/srv/codex/current`, never replace the
  legacy compatibility link.

The 20 December relocation moved the release directory on the same
filesystem with an atomic exchange against a symlink. No source or
runtime bytes were rebuilt or copied, and no native daemon or adapter
was restarted. The existing process working directories resolved to the
new canonical location. The running adapter was
`68a52ee04c2804096469a31256c1f2f260a24fa3`. A cold-start/rollback
qualification is separate; no new candidate is implied by relocation.

## Fedora member route

The existing Atlas resource `https://codex.realtasia.sg/mcp` remains the client
ingress. The Fedora receiver accepts that resource's original Pocket ID bearer
only from the existing Atlas Tailnet peer. It verifies the exact issuer,
audience, client, scopes, current membership and Fedora Unix binding before
the member broker connects to the owner's private App Server. The receiver
adds a broker process and uses the existing Fedora daemon, user supervisor and
account. It has no client ingress of its own.

1. Coordinate the immutable adapter release and Fedora enrollment through
   the existing Codex Release coordinator. Record the existing Atlas
   selector, resource metadata and anonymous challenge, Fedora daemon PID,
   native version and private socket owner. Verify both Tailnet addresses
   against the enrolled nodes. Keep the peer address restriction in the
   [socket](../systemd/fedora-codex-member.socket) and
   [service](../systemd/fedora-codex-member.service) aligned with that inventory.
2. Install the verified adapter payload and its member receiver unit pair
   through Fedora's existing `/srv/codex-remote` service home. Verify the
   service's working directory resolves to those immutable bytes and that
   `User`, the local UID and the root-controlled
   `/etc/atlas-codex/identity.json` bind the same authorised Pocket ID
   subject. Provision only the member's own Fedora repository projection and
   effective native execution profile. Keep credentials and state separately
   on each host. Verify the root-owned
   `/usr/local/bin/agents-md-resolver` from the
   [native governing context contract](../README.md#native-governing-context)
   on Fedora. Qualify it against the exact project root and check that it
   rejects a path outside that root. Project discovery can succeed while
   `member_project_context` reports `context_unavailable` if the executable
   is missing. Run native systemd and SELinux validation and start only the
   receiver socket. Verify the listening address, source restriction and
   that anonymous requests are denied. Fedora's existing enabled user
   watchdog and lingering own daemon startup.
3. After the reviewed Atlas adapter is live, atomically publish the
   root-owned `/etc/atlas-codex/hosts.json` for the existing member. A direct
   peer entry has `subject`, `hostId`, `address` and `port` under
   `{"schemaVersion":1,"routes":[...]}`. Keep any existing records and their
   numeric `connectionRef` values. A direct entry derives its pin from the
   private peer endpoint and does not create a Termix SSH profile.
4. Through the same authenticated MCP client verify Atlas and Fedora in
   `member_hosts`, then Fedora's `member_capabilities` and exact
   `member_project_context`. Use the project's existing native ID or its
   exact `repo:` reference from `member_projects` if it has yet to be
   registered. Let accepted work create that project through the existing
   native path. Use a fresh, bounded owner-commissioned request and capture
   dispatch, first native receipt and completion times. Verify original
   account, Fedora workspace, native thread and result. Check that a
   different member cannot select Fedora, an anonymous receiver call is
   denied, a conflicting host is rejected, and replay of the same request
   returns the original receipt. Preserve project trust prompts and
   permissions. Never replay either of the existing Garmin jobs.
5. Communications enrollment also needs its own member-authorised route to
   Fedora. The current Communications V2 adapter locates the Atlas Unix
   receiver by subject and cannot validate a thread stored only on Fedora.
   Qualify the paired provider change with the Communications owner before
   claiming acceptance. Retain the existing inbox binding on retry, validate
   the exact saved thread in its original host, and verify a worker-owned
   message through Trix's delivered receipt. Confirm incoming Codex messages
   are pull-only and that a registration or delivery attempt creates no turn.
   Leave regular ChatGPT and Dot delivery on their current routes.

To withdraw the host route, atomically restore the prior Atlas route file
or remove just the Fedora record. Check Atlas through its existing resource
and confirm the affected Fedora request stays pinned. Disable the Fedora
receiver socket and stop its broker if rolling back Fedora. Keep the native
daemon, receipts, hooks and subscriptions. If the candidate Atlas adapter
itself fails, use the existing publisher to restore the verified previous
adapter. After recovery, restore the same member and endpoint and reconcile
retained receipts before retrying an uncertain operation.

The Desktop launcher already supports a shared private Unix socket on
Fedora. Qualify it in a Desktop idle window by reopening the existing user
launcher, confirming its exact socket attachment and verifying both Desktop
and Android Remote Control against the same daemon. The TUI
`codex://threads/<id>` link resolves against the selected native runtime.
Android link handling and presentation require a separate client check.
Use the existing Fedora runbook for the live reboot and remote reconnect
check in an agreed maintenance window.

### Native Codex validation across hosts

Use the existing Atlas member Unix socket and Fedora member peer service.
The validation endpoint expects a workload assertion on the peer hop,
separate from both human resource grants. Only enroll an originating
Atlas member broker and its verified Fedora Unix binding.

1. Generate an Ed25519 key locally on Atlas with the estate's existing
   administrator authority. Store the PKCS#8 private key in a root-owned
   directory under `/etc/atlas-codex` with mode 0700 and keep the key at
   mode 0600. Load that file through a drop-in on the exact Atlas member
   broker instance with `LoadCredential=communications-validation-key:<absolute-key-path>`.
   The Communications service keeps its existing Unix access and receives
   no signing key.
2. Export only the matching public PEM and install it as
   `/etc/atlas-codex/communications-validation.<Fedora Unix username>.pub`
   with root ownership and no group or other write. Verify the same
   authorized subject in both current member mappings. Apply the reviewed
   Fedora receiver unit with `CODEX_INFRASTRUCTURE_ID=fedora` and the
   existing `CODEX_MEMBER_PEER` source restriction.
3. Use the normal verified adapter publisher on Atlas and the existing
   immutable receiver release on Fedora. Reload only the affected broker
   configuration. Verify the old HTTP callback still denies peer access,
   unsigned requests to the new path are refused, and the normal human
   MCP path still uses its own resource bearer. Qualify the
   [V2 consumer contract](../../../docs/communications-native-inboxes.md#communications-v2-consumer-contract)
   against the exact original inboxes and current member grant.

For scoped rollback, withdraw the Fedora validation public key from its
trusted path. The next proof request fails closed while the existing
human MCP route remains available. Remove the Atlas validation credential
drop-in through the native unit manager if rolling back the feature.
Keep all inbox IDs, owner credentials, native sessions, and Codex request
pins. Use the ordinary adapter rollback only if the affected release
needs to be reverted.

## Stage a reproducible release

Run as the existing source owner, using a new persistent private output
directory, not the live release directory:

```sh
integration/worker-mcp/deploy/stage-release.sh \
  "$FULL_PUBLISHED_COMMIT" "$NEW_PRIVATE_OUTPUT_DIR" /usr/local/bin/codex
```

The script fetches the trusted ref without resetting a worker checkout,
archives the exact commit, installs locked dependencies in isolation,
runs the adapter tests and native synthetic-provider smoke against the
selected binary, and retains a release with a matching `revision` file,
full payload digest and qualification receipt. Build/qualification does
not confer deployment or human-use acceptance. No live inference,
credentials, or account changes are needed for the fixture.

## Promotion and recovery

Use the existing [estate release template](https://github.com/theGeekist/estate-release-template),
not a new native package updater. The adapter publisher must verify
the receipt and payload before privileged installation, retain the exact
tested bytes, preserve root-controlled policy/unit definitions and use the
template's per-service pointer/rollback contract. Its restart hook affects
only the worker MCP ingress, its enrolled member brokers and session runner;
never restart the native App Servers merely for adapter work. Its health
hook must verify the actual selected release, unit readiness, local resource
metadata and anonymous rejection; authenticated member/recipient consumer
acceptance is a separate explicit readback under the real caller.
Keep socket endpoints, systemd state directories, native hook trust,
request receipts and identities unchanged.

The current root-owned operational home is retained; installing a
non-root deploy authority and the template's trusted lifecycle hooks
requires reconciliation with the estate's existing deploy identity and
release mechanism. Do not run a mutable checkout's arbitrary script as
root or use an active member broker identity as a shared publisher.
Do not advertise automatic adapter promotion or rollback before the
actual installed lifecycle has been qualified. Native CLI/App Server
updates continue through the existing separately qualified native
installer and its per-member drain/restore contract.

### Adapter publisher integration

`publish-release.sh` validates the staging receipt, both evidence-log hashes,
the source branch/revision and full `package_sha256` before copying the
release. It rejects escaping or broken symlinks and refuses an existing
release whose bytes differ. It invokes the shared template's
`bin/promote ROOT RELEASE_ID RESTART HEALTH STOP`, so pointer serialization,
atomic activation and rollback remain owned by the common lifecycle.
Qualification evidence is retained in the service home's separate
`release-evidence/<sha>.json`; copying the receipt does not alter the tested
adapter payload.

The project system unit is
`systemd/codex-adapter-publish@.service`. It runs as the dedicated non-login
`codex-release` user and accepts a 40-character source revision only. The
restart and stop hooks use exact `sudoers` entries for the four existing
adapter/session units. The health hook waits up to ten brief probes for their
active state, selected pointer, existing MCP protected-resource metadata and
anonymous 401 challenge without sending a credential. This covers route
readiness immediately after a successful systemd restart. The system unit
does not start the native App Server or change host routing.

The template checkout used for this integration qualifies at
`ceb168a5565348c875aae004bbad9e8810875053`; its `bin/promote` SHA-256 is
`ce8e63402d707fb39a5e9e683f8d739dbb2d4853b8aa1672b7a5c30fac0d4dac`.
`install-authority.sh` verifies and installs that exact helper, the fixed
hooks, the narrow restart/stop `sudoers` policy, and the non-login account.
It leaves the candidate unpromoted. Installation preserves the root-owned
`config/` and `systemd/` trees. It sets sticky group-write permissions on the
service-home parent and release directory, while only the `current` and
`previous` pointers are owned by `codex-release`; the template can then
replace only its own pointer entries. The publisher account reads staged
candidate bytes from `incoming/` and cannot modify root-owned configuration.

After staging a published commit, copy the complete stage directory to
`/srv/codex/incoming/<sha>` and remove group/other write access from that copy.
Then invoke the root manager's exact one-shot instance:

```sh
sudo systemctl start codex-adapter-publish@<40-character-sha>.service
```

The root manager starts only the fixed publisher unit; its process drops to
`codex-release`. The publisher verifies the incoming evidence and calls the
shared template. The existing adapter/session units are restarted only by the
installed hooks after the pointer changes; native App Servers are not touched.

Focused tests exercise the real shared helper with disposable service homes,
including receipt/payload tampering and a failed health hook that restores the
previous pointer. They do not replace live external resource or recipient
acceptance.

Readback commands:

```sh
readlink -f /srv/codex/current
systemctl status atlas-codex-mcp.service atlas-codex-session-runner.service
systemctl status 'atlas-codex-member@*.service'
journalctl -u atlas-codex-mcp.service -n 50 --no-pager
systemctl --user list-timers codex-release-cycle.timer
journalctl --user -u codex-release-cycle.service -n 50 --no-pager
```

The existing native MCP resource remains
`https://codex.realtasia.sg/mcp`. Do not add a second ingress or
modify the OAuth issuer/resource while relocating the adapter.

## Federated account adapter rollout

The fixed `adapters.py` helper derives its member service list from the installed
root-owned identity projection and verifies each real Unix name/UID binding.
Restart, stop and health operate on ingress, member brokers and the session
runner. Native App Servers and desktop services are separate.

Install the reviewed helper with the existing `install-authority.sh` operation.
Estate Operations will not activate its new Codex projection until the candidate
module and this trusted control hook exist. Its first contract change records a
pending reload receipt and retries a failed hook on the next reconciliation.
Membership-only changes are read live.

Follow the [account authority release order](../../../docs/federated-account-access.md#release-order-and-recovery).
The new account-grant storage is not compatible with an older runner after new
credentials are saved. Preserve private state and use the documented forward
recovery boundary.

### Fedora boot and observation regression checks

Verify the candidate unit pair in an isolated Fedora systemd load path with
the socket enabled under `sockets.target.wants`. Compare against the installed
pair using `SYSTEMD_LOG_LEVEL=debug systemd-analyze verify --generators=yes default.target`.
Require an installed socket start job and reject any cycle or deleted job
even on exit zero. FreeBind permits the private listener before networking.
Keep Tailscale ordering on the service and retain both peer restrictions.

Before normal promotion, use an isolated owner and the actual registration
entry point. Prove a pending same-host registration recovers the original ID,
a wrong host fails, the worker can report to its intended test recipient,
and inbound correspondence remains pull-only. Check regular chat and event
subscriptions independently. After approval publish the exact reviewed adapter
on both hosts and install the reviewed Fedora unit pair through the existing
service home. Verify the listener from Atlas, the original inbox and a claimed
report. Confirm boot persistence at the next authorised maintenance boot.
For rollback restore the prior immutable adapters and saved unit pair together
through the same installer. Recheck the listener explicitly because the old
boot ordering can drop its job. Preserve inbox rows, keys and host pins.

For failed activity reads, match the returned correlationId to the member
journal's native_observation_failure event. A retryable transport or deadline
permits a fresh authorised read. Reconcile uncertain steering from native
history. Never replay a mutation based on this signal.
