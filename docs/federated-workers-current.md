# Current federation and plugin extraction programme

19 December 2026. Reconciliation of the original 16–17 December plan,
audit and remediation register with deployed integration revision
2933b24f. This is not a replacement for the historical audit.

## What exists

- Stock native Codex client and App Server remain the execution authority.
  Managed 0.178.0 distribution and native lifecycle changes have earlier
  qualification evidence. Current separate member runtimes do not require
  a single multi-account daemon.
- Independently accepted work sessions, silent durable jobs, native
  admission, original-recipient recovery and participant-visible results
  are deployed. Queueing is independent of temporary execution availability.
- Optional TaskGraph task/revision binding, delegated-session coordination
  claims and consented Project Pulse evidence are implemented. Standalone
  commissioning does not require a task graph. Native authority remains
  authoritative; no second entitlement registry or per-job prompt.
- 57 worker-MCP integration tests passed for 2933b24f. Actual independent
  member execution and human review remain outstanding. The broader estate
  delegation acceptance and its native dependencies remain separately owned.

## What is still an experiment

Compared with the release tag rust-v0.178.0 (fa33ba54), 2933b24f changes
128 paths: 19 under codex-rs, 101 under integration, 7 under docs and the
root README. Native diff: 3,127 additions and 264 deletions including
tests, a typed-client example and Cargo.lock. The older upstream/main
ref predates the release and is not the right patch-size baseline.

| Component | Current disposition |
| --- | --- |
| Native account-bound thread lifecycle and Guardian ownership | Candidate native correctness improvements; reassess need under independent daemon architecture |
| Native plugin store home projection | Candidate correctness fix; qualify stock equivalent |
| Native ordinary-use admission and account usage attribution | Retain provider/native safeguards; evaluate stock equivalents |
| estate-read typed upstream Rust client | Qualified read-only proof; not the production transport |
| commission.mjs and workforce-binding.mjs | Test-only callers in current tree; compare with deployed member-work and workforce-requests before removal |
| worker-mcp session, receipt, recovery and TaskGraph adapters | Useful deployed integration; extract portable parts, keep estate-specific authority outside Core |
| release, feature-policy and runtime-inventory tooling | Operational infrastructure; qualify independent packaging and maintenance rather than discard |
| Native plugin-host/extension API | Existing upstream surfaces; determine supported packaging seam through actual tests |

The original audit explicitly warned against wholesale plugin extraction
before stock-runtime comparison. No independent plugin distribution,
stock-versus-extended equivalence result or final patch-removal decision
exists yet. Preserve working production while testing isolated candidates.

## Native plan

The repository now carries its own tracked TaskGraph project. These are
remaining-work briefs, not retrospective claims of accepted completion.

- plugin-boundary: stock/extended compatibility and extension seam
- native-correctness: retain only justified native fixes
- portable-adapter: consolidate native client and portable orchestration
- native-reconciliation: safe receipt resolution
- commissioning-acceptance: actual independent participant journey
- release-qualification: independent binary, policy and adapter releases
- plugin-package: package after the actual prerequisites are qualified

The [original checklist](federated-workers-remediation.md) remains the
finding-level evidence index. Do not mechanically mark items done from
related passing tests. The project graph tracks the current deliverables;
the estate graph owns the broader cross-service acceptance. They are
not duplicate execution ledgers or security gates.


## 19 December dogfood remediation

The first real dogfood used the commissioner's own native account. It did not
prove federation with Chris. Review mode and an investigation-only brief
produced a report, not implementation. The adapter now distinguishes review
from explicit native workspace implementation, and binds that mode to the
recipient's existing session decision. Result receipts identify the executing
member and observed redacted provider account reference. Native turn completion
requires delivery review. The cold thread readback defect and retained-turn
reconciliation are covered by the updated tests and native smoke fixture.
The cross-member project UUID/reference mapping must be proven against the
recipient's own authorised project catalogue rather than assuming the
commissioner's native UUID exists in both runtimes. No account switching,
pooled personal subscription entitlements or new permission registry.


Recipient-native project resolution is now implemented using the original
project reference and the recipient's own native project catalogue. Use
taskgraph:codex for a shared TaskGraph project or the exact recipient-native
UUID. Record nativeProjectId separately. Isolated fixture tests cover
different member UUIDs, pagination, ambiguity and absent project. The
installed binary qualification now includes an actual disposable workspace
file write and command receipt under implementation mode using the synthetic
provider. No other member account was accessed. The installed ChatGPT
connector schema refresh and real independent delivery remain unverified.


Same-thread follow-up is implemented through continueFrom on native
commissioning and accepted-session jobs. Retain the original recipient,
provider owner, project, mode and thread; verify the preceding native turn
and current task revision; retain distinct idempotent turn receipts.
Native execution evidence counts are distinct from engineering acceptance.
An isolated installed-binary synthetic-provider smoke test independently
verifies a file creation and subsequent append in two turns on the same
thread. Session integration tests exercise one recipient decision for
both turns. The caller supplies the follow-up objective; there is no
unbounded automatic inference loop. Live independently authorised
colleague delivery, installed connector discovery and standalone
automatic Pulse publication remain outstanding.


Worker harness context now comes from actual executing host/member and
native workspace mode, with estate guide and TaskGraph skill references
where present. The owner broker adds native activity paging, bounded
change-follow and exact-turn steering. This reuses the existing native
App Server connection; it is not a new daemon. The live owner protocol
was exercised against Jason's completed original review and active
native-reconciliation worker. Native steer accepted the coordinator
message on the existing active turn. New tool discovery, continuous
event streaming and sponsor-visible session relay remain distinct work;
do not claim federation or acceptance from the owner-only qualification.


Delegated worker collaboration extends the existing recipient runner:
a collaboration-enabled session decision covers bounded participant
activity and sponsor steering of its own active job. Native receipt,
owner and project remain pinned; snapshots omit raw command and tool
output, user prompts and private reasoning. Durable message receipts
prevent automatic replay of uncertain steering. Owner-only native
operations remain separate from sponsor-visible cached activity.
The installed binary synthetic-provider fixture proves one recipient
decision, actual workspace changes, native activity and steering on
the same turn. Continuous event streaming and standalone automatic
Pulse publication are separate pending work. No real colleague
authorisation or live cross-member delivery is claimed.


20 December — bounded native notification windows and standalone Pulse
projection. Active-thread rejoin (no config overrides) captures native
unfinished command replay and visible event notifications, then
unsubscribes. Delegated snapshots use the same accepted session runner
and scope. Installed-binary synthetic fixture verified observation of
an in-progress native command, same-turn steer and actual file effect.
This is native event capture, not continuous HTTP streaming. Standalone
member commission can opt its verified Atlas/Codex TaskGraph attempt
into the existing publication journal, automatically projecting normal
commission/resume/result observations. Owner-scoped publication keys
avoid collisions; consent, terminal evidence and private-content
exclusion are tested. No unattended standalone terminal observation
or real colleague acceptance is asserted.
