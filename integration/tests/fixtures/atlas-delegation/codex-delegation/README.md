# Historical Atlas delegation qualification

Recovered from atlas-estate 8fffa3e657b3640911ff1d6dcb70687f4af5699c. These are historical isolated qualification fixtures, not a second production commissioning implementation. Existing native worker MCP and release contracts remain authoritative. No runtime changes.

# Codex execution delegation — qualification

Use the [shared decision flow](https://github.com/realtasia/atlas-estate/blob/main/ATLAS-COMMUNICATIONS-ARCHITECTURE.md#shared-decision-flow) and [native ownership](https://github.com/realtasia/atlas-estate/blob/main/ATLAS-RUNTIME-OPERATIONS.md#shared-decision-authority-and-ownership). This internal record is not a separate authority or publication source.

The founder's project authority and an operator's inference identity are separate. Termix remains the approval authority, Pocket ID the workforce identity provider, TaskGraph the assignment record, and Codex the engineering runtime. An approval must be tied to a specific assignment, actor, thread, resource, permitted operation and expiry. Do not treat a work assignment as an unrestricted founder login or use one person's ChatGPT subscription as an alternate inference allowance for another person.

## Verified 15 December 2026

The native installed CLI 0.175.0 schema exposes environment/add, environment/status, environment/info and thread/settings/update. It does not expose thread/environment/attach or accountSession/add. Upstream checkout ~/Repos/codex at fe8f944 contains those experimental methods. Upstream environment attachment is gated to a trusted stdio host. Existing Atlas production app-server uses a Unix control socket; don't remove that gate or change the production daemon.

The prototype uses one isolated native App Server, a synthetic thread, and a native capability-token Exec Server in a transient systemd DynamicUser unit with a private network, protected home and no production credentials. Its mock provider points at a closed loopback port. No inference is issued. Positive and negative tests verified actual registration, ready/info, selection on the thread via thread/settings/update, revocation by stopping the executor, selection denial after revocation, and disconnected native status. 12 unit tests pass including expiry, replay and concurrent provisioning/revocation. Initial test bootstrap needed explicit isolated provider and managed-config settings; no production settings changed. Expected warnings concern offline plugin discovery and mock model metadata. A real turn/command, independent executor OS identity and live Termix authorization are not verified.

Run the reproducible fixture as founder on Atlas:

```sh
cd ~/Repos/codex/integration/tests/fixtures/atlas-delegation
bash codex-delegation/qualify.sh
```

This starts a short-lived test unit; it neither restarts nor connects to the production App Server. Only fixture.read is permitted by the candidate adapter. The injected approval resolver is a synthetic test fixture, not a deployed SSO or Termix integration. Grant consumption and active leases are in-memory and must be replaced by durable native authority for production; expiry is checked by selection and sweep, not a production automatic timer. The host must mediate every RPC and prevent direct selection of an unapproved global environment ID. The fixture deliberately tests only registration and selection, not arbitrary execution or protected resources.

## Shared runtime qualification

The installed 0.175.0 runtime was independently qualified with two synthetic Responses providers in the same App Server. Two threads start with explicit modelProvider identifiers, complete concurrent turns, send only their own fixture input to their respective local provider, and persist both transcripts in one disposable Codex home. Both transcripts, including their expected response content, are readable on the same native RPC connection. The full qualification command above now runs this proof and the separate native executor and lease tests. No inference credential, actual user account, network egress or production daemon is involved.

The combined delegated command diagnostic (delegated-command-probe.mjs) registered and selected an executor for the approved thread while denying a mismatched assignment. It did not complete the delegated shell turn: the first attempt reported a closed exec-server transport and the second encountered a native notify/inotify destructor panic. The diagnostic is retained separately, not included in the passing qualification. A successful environment selection is not proof of a successful command. The earlier ephemeral thread history-read attempt was corrected by persisting only disposable synthetic transcripts.

This is proof of thread-scoped provider selection, not of multiple concurrent ChatGPT login sessions. The permanent personal account homes remain separate authentication boundaries. Do not conflate a custom provider with an account-scoped AuthManager or implement personal subscription pooling/rotation. A production host should use supported independently authorised workload/provider identities and actual Termix grants. No production daemon update is needed for these fixture tests.

## Chris's independent onboarding

Chris's existing Unix account can run codex-cli 0.175.0; its home is writable by Chris and existing RTA denial remains effective. Have Chris authenticate on his own terminal/SSH session, not the founder's session:

```sh
whoami
codex --version
codex login --device-auth
codex login status
```

Enable device-code login in his own ChatGPT security settings if the official flow requests it. He enters the code in his own browser. Do not copy or inspect his auth file or tokens. Free accounts currently include Codex with limited allowances; upgrade only if Chris wants the additional capacity for his own use. No changes to his account, login, SSH credentials or subscriptions were made by this qualification.

## Assignment continuity

TaskGraph now owns the proposed assignment authority contract: commissioning subject, approved scope, assigned worker membership, expiry and native receipts. A successor does not inherit the previous worker's login or broader native privileges. The host resolves the commissioning actor's approved Unix/project and application authority at admission. Chris's RTA app-admin role does not imply Unix checkout access; actual UID 1001 still cannot read/write that checkout. The new source-only Termix caller-binding and assignment admission candidate is in the sibling mcp-authority fixture directory. A real Unix fixture handover under UID 1001 passed; no actual RTA grant was widened. The public Termix MCP still uses the founder key downstream, so his own SSO connection awaits live per-caller qualification.

## Remaining production work

Use the existing Termix request/lease design and an authenticated caller-bound approval resolver. Provision an isolated project executor with only approved RTA authority, rather than the founder's home, broad UID, sudo or personal credentials. Mediate every environment registration/selection, bind the executor to the approved assignment, persist and revalidate grants across restart, and kill the executor cgroup and descendants on expiry/revocation. Preserve private RTA boundary and require separately approved disclosure of project content. Validate positive and negative actual permissions with disposable fixtures before a real project grant. Test mid-turn attachment in a separately built upstream candidate; preserve existing app-server clients and running workers. Independently authorised collaborative inference remains subject to personal account terms; no pooled quota, automatic account rotation or credential sharing.

## 17 December — configurable project execution

Project placement is editable JSON, separate from the Codex executable.
The current schema (v2) is [project-policy.example.json](project-policy.example.json).
It maps an estate project to its native Codex `projectId`, resource, host,
native `permissions` profile and allowed operations. Codex owns the project
and its ordered `Project.roots` collection. The estate does not maintain a
second root list. The first native root is the default working directory.

`project-context.mjs` composes the existing TaskGraph assignment admission
adapter with scoped native `project/read`. It checks every canonical
workspace root against the target host and exact current Termix authority.
It returns native-shaped `projectId`, `cwd`, `runtimeWorkspaceRoots` and
`permissions`, plus the assignment, native grant, project and policy revisions.
A root added through native `project/update` is not automatically authorised.
The project record, policy and permission-profile name are not grants.
The native project adapter must be bound to the approved target runtime;
the remote path resolver must run against that actual target.

The native `environments: []` selection deliberately starts without
active workspace roots. Once an approved executor is registered, use the
native `TurnEnvironmentParams` selection. Verify the effective roots
and permission profile from `thread/settings/updated` before submission.
Do not infer access from a configured cwd or project membership. Revalidate
the context before effects, resume, fork, renewal or replacement. The
production provisioner must enforce the resolved UID, filesystem, network
and permission profile. Actual native authority adapters, durable lease
consumption and environment-attachment mediation remain necessary.

Host administration remains a separate native Termix capability, not
permission to escape Codex's sandbox. Surface the approved project and
available Termix operations in worker guidance only after resolving their
current authority. Use native Termix operations for provisioning, inspection
and service management, with separate approval where required. Never
attach an unrestricted shell, copy another user's token or substitute a
different inference identity. The model should not need to negotiate a
permission that the host has already validly granted.

Run the current qualified binary's disposable end-to-end project fixture:

```sh
bash codex-delegation/qualify-project.sh
```

At 18:57 SGT on 17 December, the current 0.178.0 distribution passed
21 assignment, project-policy and lease tests, native registration,
selection, actual command output to the selected thread, denial of a
root-owned protected fixture outside the project, and executor revocation.
The fixture uses synthetic assignments and providers in an isolated
DynamicUser systemd unit with private networking, protected home and
NoNewPrivileges. The original 64-task limit caused EAGAIN during native
execution and SQLite access; increasing only the disposable fixture's
bounded task limit to 256 (memory cap 768 MiB) resolved the failure.
No production daemon, real provider credential or actual project grant
was modified. The protected-file denial establishes the native OS boundary
for that fixture, not complete filesystem isolation of arbitrary production
projects. The runtime proof is not a production commissioning endpoint;
actual Termix authority, durable TaskGraph receipts and independent
project executor enforcement remain outstanding.

### Native alignment acceptance — 17 December, evening

The current installed qualified 0.178.0 runtime passed idempotent native
project creation, native project read and update, persisted thread project
association, named read-only permission profile, and native environment
selection with two workspace roots. Actual delegated command output from
both checkouts reached the assigned fixture thread. The protected external
file was denied. Adding a third native project root failed the existing
assignment's exact native authority check; restoring the approved roots
restored the resolved scope. Revocation stopped the executor.

The schema v1 single-root example and resolver are replaced rather than
maintained as a parallel project model; they were never production-enrolled.
No native Rust change is required. This is synthetic qualification, not a
live production commissioning endpoint. Existing estate-owned authority
and durable assignment work remain outstanding.

For each remaining integration slice, inspect the pinned native protocol
and generate its experimental bindings from the qualified binary before
introducing a new abstraction. Next candidates are native configuration
versioning/reload, the native thread queue and goal contract, and the
upstream app-server client. Qualify each candidate's behaviour before
replacing existing orchestration or receipts.
