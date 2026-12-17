# Native worker MCP adapter

Live resource: https://codex.realtasia.sg/mcp. Issuer: https://id.realtasia.sg.
The existing Pocket ID resource uses its exact delegated scope
`urn:realtasia:codex:workers` plus `openid` and `groups`. The unprivileged
credential-free ingress verifies the bearer and current workforce membership.
Each per-member broker independently verifies the original token and subject.

## Responsibilities

- `member-work.mjs`: assignment receipt, explicit worker resolver, lifecycle
  coordination and idempotency. `createDirectMemberWork` is an explicit
  member-local adapter; it is not a fallback for general workforce work.
- `workforce-binding.mjs`: resolve an independently authorised assignment's
  worker through trusted claim/read and runtime resolution contracts.
- `native-worker.mjs`: native Codex authentication, admission, project scope,
  thread and turn execution and result retrieval. The commissioner receives
  opaque worker evidence, not raw credentials or inference RPC.
- `commission.mjs`: restricted candidate adapter for an authoritative
  assignment reference, with claim/revalidation/receipt contracts. The
  estate supplies actual assignment-scoped execution and effective policy
  attestation; TaskGraph is an optional source of assignments.
- `tools.mjs` and `native-read.mjs`: restricted native assignment inspection.
- `runtime-status.mjs`: live own-runtime and own-usage inspection, plus
  explicitly authorised deployment inventory.

The workforce identity, project authority, worker admission and native
execution boundaries are distinct. Membership alone is not an assignment
grant. Native provider requirements and resource permissions remain enforced.
The general commissioner requires an explicit authority resolver; it must
not infer a worker from the commissioning principal. An assignment can be
pending before acceptance or deferred after binding. Retain the accepted
worker binding and do not retry an uncertain native effect. TaskGraph is not
required for direct work.

## Live deployment

The production broker currently exposes `runtime_status`, `account_usage`,
`estate_runtimes` (for authorised inventory readers), `member_projects`,
`member_commission`, `member_resume` and `member_result`. Direct member work
is explicitly local to the signed-in member's native project catalogue.
Commissioning is read-only with no network or approval escalation. If the
native owner and project are verified but ordinary usage is temporarily
blocked before thread creation, the private request receipt retains the
brief as pending. `member_resume` rechecks the original owner, project and
binding before execution; exclusive claim prevents concurrent resubmission.
`member_result` reports status or retrieves the original native turn output.
Old receipts remain compatible. The brief is removed when the receipt leaves
pending. Uncertain effects and abandoned claims require reconciliation.

Production cross-member assignment authority, pending unassigned intake and
automatic worker acceptance are not yet activated. The generic resolver is a
trusted integration seam, not a grant issuer. It does not silently route to
personal runtimes. The endpoint is live; refresh the connector's tool list
when the catalogue changes.

### Deployment-owned identity policy

Copy `identity.example.json` as a template for the root-owned
`/etc/atlas-codex/identity.json`. Reconcile values with the existing Pocket ID
resource, exact delegated client grants and explicitly enrolled Unix members.
Do not put live subject identifiers or credentials into the portable package.
The directory must be root-owned and not group/other writable; the regular
file must be root-owned and readable by the individual brokers, with no
group/other write access. The ingress and each broker load the same file,
verify live membership independently and reject stale revisions until a
controlled service restart. Native daemon accounts are unaffected.


## Qualification and acceptance

Run `npm ci --ignore-scripts` and `npm test` in this directory. Run
`node integration/tests/member-work-native-smoke.mjs /usr/local/bin/codex`
from the repository root to verify direct and explicitly bound native
commissioning, pending/resume, completion, result retrieval, and idempotency
with isolated synthetic provider responses. No live inference is used in
that harness.

Production workforce acceptance requires an actual authenticated MCP
commission through the deployed resource, independent worker authority and
admission, completed native execution and result retrieval through the
retained worker. Verify duplicate suppression, denied admission, revocation
and recovery through the same route. Passing component tests does not close
this milestone.


### Workforce authority contract — 18 December

The workforce resolver now requires the canonical accepted assignment to
bind issuer, commissioning subject, project ID, request ID, SHA-256 of
the exact accepted brief, worker ID, opaque owner reference, authority
revision and expiry. Claim/read adapters must obtain these from the
existing independent assignment acceptance authority, not synthesise a
grant from the request. The runtime resolver must attest real assignment
scope. After resolving the worker, the coordinator re-reads the canonical
grant and rejects changed or withdrawn authority. Existing bindings
remain fixed. Direct member commissioning keeps its original semantics.

Qualification: all 39 MCP tests passed, including changed brief,
missing digest, changed revision and withdrawn grant denial. The
installed native binary passed the existing direct/bound commissioning,
pending/resume, result and duplicate smoke using a disposable DynamicUser
unit with PrivateNetwork and synthetic provider credentials. No live
inference, entitlement changes, new worker grants or production broker
activation were performed in this slice.

The live member broker still constructs createDirectMemberWork only.
Production workforce acceptance requires a real independently authorised
assignment authority and an execution identity whose provider permits that
work. Neither a workforce login nor the existence of another personal
runtime supplies those prerequisites. Do not synthesize accepted grants,
automatically place exhausted personal work under another identity, or
treat this fixture as proof of a live cross-member commissioning path.
