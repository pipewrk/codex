---
id: "commissioning-acceptance"
title: "Qualify deployed commissioning and recovery with independent members"
stage: "operations"
status: "proposed"
priority: "normal"
depends_on: []
decision_dependencies: []
conflicts_with: []
updated_at: "2026-12-20"
required_reading:
  - path: docs/federated-workers-current.md
    reason: Preserve actual release evidence and unqualified boundaries.
  - path: docs/federated-workers-convergence.md
    reason: Compare existing integration seams without presuming a merger.
write_scope:
  - "integration/tests/member-work-native-smoke.mjs"
  - "integration/worker-mcp/*test.mjs"
  - ".taskgraph/tasks/commissioning-acceptance.md"
---

# commissioning-acceptance: Qualify deployed commissioning and recovery with independent members

## Objective

Verify current connector discovery and one independently authorised bounded project assignment through result, recovery, optional TaskGraph evidence and human review. Preserve standalone commissioning and accepted work through transient unavailability.

## Why this exists

Production adapter is deployed and fixture-qualified; actual independent member acceptance remains outstanding. No new permission registry or per-job prompt.

## Inputs

- [Original remediation register](../../docs/federated-workers-remediation.md): C01/C04, D04/D05, PA-04, PA-09–11; estate J10.
- [Current reconciliation](../../docs/federated-workers-current.md).

## In scope

- Use existing individually authorised member session, native project grants and one bounded task. Verify connector discovery, offer, decision, dispatch, result, optional evidence and human review. Exercise waiting and original-owner renewal without real quota exhaustion.

## Out of scope

- Unrelated estate permission changes, quota-based account substitution, mandatory TaskGraph for standalone work, and unqualified production migration.

## Acceptance criteria

- An actual participant-authorised native result and readback; duplicate suppression, revoked access denial and retained task identity; TaskGraph optional. The estate journey keeps its native predecessor dependency.

## Verification

- 84 existing integration tests; installed native smoke, authenticated discovery and independent live journey evidence.

## Work log

19 December 2026 — Deployed adapter 2933b24f; fixture-tested queue, recovery, task binding and claims. Live independent recipient run pending.

## Handoff

Continue from the native brief and original evidence. Do not infer human acceptance from deployment or test passes.


20 December — Current baseline 5b8d0e0d: 84/84 integration tests,
installed-binary synthetic recipient collaboration and actual own-account
native worker implementation. Actual authenticated independent recipient
acceptance, original-recipient project mapping, concurrent work attribution
and human review remain open. Exercise the current 30-operation surface and
latest argument discovery. No capacity-exhaustion test against a real account.
Qualify existing routes while the convergence proposal is examined; this is
not a requirement to wait for PulseGraph migration.

20 December — Host-routing continuation from candidate 1abfbba5. The host-aware
broker now accepts an independently configured local infrastructure ID, with
Atlas retained as the default, and numeric per-member remote Termix connection
IDs kept separate from fixed private address/port transport routes. Tests cover
local-host default and remote selection, retained continuation, durable pin
restart and changed-route denial, original bearer forwarding and unavailable
response handling. The Fedora systemd candidate remains a member receiver
restricted to Atlas; source support for a Fedora-local ingress is not an
installed or externally reachable endpoint. The canonical OAuth/TLS ingress
still resolves to Atlas, so direct Fedora availability during Atlas loss is
not qualified or delivered.

Environment evidence: the four focused host test files pass (16 assertions
when run directly; `node --test` reports four passing file wrappers). The full
`npm test` wrapper reports 17/22 files passing; direct runs locate existing
failures at sandbox EPERM on Unix/TCP `listen` and one `spawnSync git` EPERM.
The installed-binary smoke likewise stops at loopback `listen EPERM` before
native assertions. System-scope `systemctl` is denied by the broker, and
Termix host discovery returns “Could not resolve the Termix server hostname.”
The configured Fedora checkout `/srv/codex-remote` is absent on Atlas. SSH
`fedora` is denied before connection by `/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`
ownership/permissions. No host was deployed or changed.
Those environment observations were made under an earlier permission profile
and have since been superseded by the corrected native host profile. In the
current profile, strict-host-key `ssh fedora`, systemd readback, loopback
listeners, Git subprocesses, and Git writes are available; the full suite and
installed-binary smoke now execute without the earlier EPERM failures.

20 December — Current host-local routing qualification. `npm test` from
`integration/worker-mcp` passed 112 tests with no failures before the legacy
pin regression was added. After adding the regression, the full suite passed
113 tests with no failures. The installed
`/usr/local/bin/codex` smoke exited 0 after native direct and bound work,
continuation, restart/readback, TaskGraph projection, and bounded-goal phases.
The test output includes synthetic fixtures; this is not a live independent
member acceptance.

The receiver test now uses the real `createWorkerMcpHttp` listener and
`createPocketIdAuthenticator`, with an ephemeral signed fixture token and
UserInfo response. It verifies host transport forwards the original bearer,
valid identity reaches the MCP member tool, invalid identity gets denied, and
the member tool is not invoked on denial. Host-route tests also preserve the
deployed Atlas-local `atlas-local:<username>` receipt binding across the new
generic local route representation. The protected production host-pin
database was not opened: this Unix account received EACCES reading its parent
directory. Compatibility is covered from the deployed bcf43ab0 source, not
from private receipt contents.

Live inventory remains incomplete. Atlas currently serves immutable release
`bcf43ab07825c10ddd0d7fc59c33bea2d1e08e41`; its ingress and Jason member
broker are active. Fedora's `codex-remote.service` remains the existing native
user daemon. There is no Fedora worker release, root-owned identity policy,
host route, member receiver unit, or independent MCP ingress. Atlas
`/etc/atlas-codex/hosts.json` is absent. Termix reports one infrastructure
record (`atlas`) and three numeric SSH connection records, all bound to Atlas.
The enabled OPKSSH plugin is 1.0.4 with no CLI commands, and the native hosts
CLI offers only password/key/credential/agent/none auth types. Therefore there
is no commissioned Fedora connection ID to bind as `connectionRef`; do not
reuse an Atlas connection or create an authType=none/key placeholder.

Estate policy keeps the `codex.realtasia.sg` OAuth/TLS ingress on Atlas and
the private wildcard on Atlas. No separately supported Fedora client endpoint
or existing direct ingress was found. A source-local Fedora default cannot
provide direct Fedora availability when Atlas is down. Do not advertise the
Tailnet member receiver as the client MCP. Independent Fedora registration,
its local identity projection/member broker/hooks, and client endpoint/TLS
remain deployment blockers pending a native Termix OPKSSH connection and
supported existing ingress/resource binding. No runtime was changed in this
qualification.
