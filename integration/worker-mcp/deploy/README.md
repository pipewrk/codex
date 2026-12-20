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
