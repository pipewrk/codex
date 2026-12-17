# Federated workers — implementation audit, pass 2

17 December 2026. Audited revision b5adc0a8412d9a448c5797072e0196bae29acd43.
The [original audit](federated-workers-audit.md) remains unchanged. Track
remediation in the [living checklist](federated-workers-remediation.md).
This pass concentrates on the new deployed ingress and member broker, rolling
promotion and test integrity. No production configuration or executable code
was changed by the audit.

## Confirmed findings

### F10 — High: inherited promotion lock prevents subsequent member updates

In integration/promote-estate-member.sh:18–19 the shell opens and locks file
descriptor 9. At lines 42–43 it runs the native updater without closing that
descriptor in the launched process. The detached native daemon retained the
descriptor, and the lock outlived the promotion. Subsequent release cycles
failed with Chris=1 at 15:48:55 and 16:00:50 SGT. Read-only live inspection
identified the persistent Codex process holding the exclusive promotion lock;
a nonblocking acquisition test returned busy. The daemon was still running.
This is not an active-assignment deferral. The first successful activation
receipt did not establish that a second release could be applied.

Remediation acceptance: two successive qualified member promotions, both
ending with the lock released; prove that concurrent promotions are
serialised and that detached children cannot retain the lock. Recover the
existing member via its native maintenance boundary when safe, without
unlinking a held lock or forcibly terminating active work. Include this
behaviour in release qualification, not just a static shell test.

### F11 — High: canonical MCP discovery fails from the estate and public DNS

The local gateway is active, its protected-resource metadata returned 200,
and an anonymous POST returned 401. Deployed gateway, broker, status and
authentication source files matched the audited checkout; deployed units
also matched. Both the local resolver and the independently queried public
resolver returned the private estate wildcard address for the canonical
Codex hostname. HTTPS metadata and MCP requests failed at TLS with
unrecognised server name. This establishes a discovery failure from the
tested path, not a conclusion about every possible client network.
There was no fresh authenticated invocation through the public hostname.

Remediation acceptance: reconcile the exact public DNS, TLS, tunnel and
native-resource route using the existing estate convention. Verify discovery
and OAuth from an external client and native authenticated tool invocation
under each individually enrolled identity. Keep anonymous and foreign
resource tokens denied. No credential or authentication bypass.

### F12 — Medium: Origin validation missing at the MCP transport boundary

integration/worker-mcp/estate-ingress.mjs:15 validates Host but does not
validate Origin. The forwarded headers at lines 31–32 omit Origin. The
broker transport also has no explicit Origin policy. A harmless loopback
metadata request carrying a synthetic foreign Origin returned 200.
This is a transport-conformance gap; it is not evidence of unauthorised
access to a protected tool or a demonstrated credential compromise.
The MCP Streamable HTTP specification requires Origin validation:
https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http

Remediation acceptance: implement an explicit origin policy appropriate for
the supported clients, reject present disallowed origins, test permitted
origins and normal server-to-server requests without Origin, and qualify
the actual proxy plus SDK transport. Preserve the existing bearer checks.

## Additional code-review findings

### F13 — Medium: identity and authorisation contracts are conflated

runtime-status.mjs:9–13 labels a nonempty backend account ID plus a boolean
entitlement as identityVerified. That establishes a native account response,
not a verified relationship between the provider identity and the workforce
subject. It also conflates unknown entitlement with unknown identity.
The Unix broker's subject binding is a distinct, useful boundary.
The gateway and broker contain duplicate hardcoded subject mappings, and
the authenticator uses the Termix administrator group for Codex admission.
These are integration assumptions, not portable identity primitives.

Remediation acceptance: distinguish transport caller, local executor,
provider identity and entitlement state in the schema; document precisely
what is verified. Reconcile membership against the existing workforce
authority and Codex resource grants, rather than inventing or broadening
permissions. Derive both ingress and broker mappings from one validated,
deployment-owned enrolment source; test withdrawal and mismatches.
Remove personal identifiers from any eventual distributable package.

### F14 — Medium: ingress failure handling and cancellation are incomplete

estate-ingress.mjs:29–40 bounds request body size and sets timeouts, but
does not establish a complete operation deadline or a per-member/global
concurrency policy. The response stream has no explicit error handler and
client disconnection does not propagate cancellation through the broker's
native status operation. The SDK transport and the native clients use
different lifetimes. Generic catch paths obscure operational diagnoses.
These are source-review findings, not a measured resource-exhaustion incident.

Remediation acceptance: bound and cancel read-only requests across both
hops, ensure response errors are handled, validate malformed messages,
and record sanitised, correlated failure classes. Test disconnects,
timeouts, malformed replies and bounded concurrency using fixtures.

### F15 — High: tests omit the deployed composition and rolling restart

The live tool is runtime_status only; worker commissioning is still not
wired to a production assignment authority. The runtime-status tests cover
response projection and subject matching using injected functions.
They do not execute the complete gateway-to-socket-activated-broker journey.
The release-contract tests cover manifest integrity, receipts and controller
snapshotting, but not consecutive member promotions or lock inheritance.
The existing qualification receipt does not require all of the MCP suites.
The README contains historical activation blockers alongside a later live
deployment section. Clarify current state without discarding historical
evidence.

Remediation acceptance: test the deployed composition with synthetic
identities, actual Unix socket activation or an equivalent isolated fixture,
and native RPC; cover foreign subject rejection, withdrawal, malformed
messages and two successive member promotions. Include their results in
release provenance and maintain a single current acceptance summary.

## Positive evidence

The ingress uses a distinct dynamic service identity with protected home
access. Per-member brokers run under their own Unix identities, and each
independently verifies the original resource bearer and subject. Broker
sockets are owned by root with a dedicated group and mode 0660. No generic
native RPC or commissioning operation is exposed by the deployed catalogue.
The runtime code and unit files checked match the audited source. Preserve
these boundaries when extracting portable components.

## Fresh test and operational evidence

- MCP suite: 15/15 passed.
- Release-contract suite: 3/3 passed.
- Combined worker-drain and commission-probe suites: 5/5 passed.
- Account-usage fixture suite: 4/4 passed.
- Git diff integrity against rust-v0.178.0: passed.
- Original nine findings: remain open; no closure inferred from related tests.
- Live release receipts at the final observation in this audit were not
  converged. Atlas and Fedora were in a rolling release cycle, while the
  member remained on its earlier qualified release with the confirmed
  inherited-lock defect.
- Full Rust regression suite, actual external authenticated acceptance,
  and exhaustive native lifecycle review were not performed in this pass.

Priority: F10 is a live deployment regression and should be addressed first
alongside the already agreed small-batch remediation. F11 is a live
connection failure. F01 remains the missing commissioning authority, not
a transport packaging problem. Do not expose new commissioning functionality
merely to make an acceptance check appear to pass.
