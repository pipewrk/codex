# Codex federation repository

This fork owns native Codex integration and the independently authorised worker
execution adapter. Start with the [README](README.md#federated-workers), the
[current implementation evidence](docs/federated-workers-current.md) and
[architecture](docs/federated-workers.md). Use the repository's native
TaskGraph project to select work and read its actual task brief and context.
The [convergence ADR](.taskgraph/decisions/ADR-001-pulsegraph-convergence.md)
is a proposal for cross-examination, not an accepted migration.

Preserve native account, project and thread ownership, effective permissions,
and original-worker continuity. TaskGraph is optional for standalone native
work; task status, provider completion and human acceptance are distinct.
Review and implementation are instructional intent, not execution permission
profiles. Do not introduce role-based sandbox restrictions or require a new
assignment to remediate findings. Honour the actual brief, native member
identity, host permissions and explicitly authorised operations. Use the
actual host shell and repository tools within native authority.
Implementation assignments own actual changes, tests and repair; diagnose
environment failures before escalating and continue independent work when
possible. Report exact observed evidence and remaining blockers.

Use the existing checkout, coordinate overlapping changes and respect
narrower instructions. Keep private transcripts, credentials and personal
runtime state out of Git. Use the [adapter contract](integration/worker-mcp/README.md)
and [release guide](integration/README.md); preserve working native runtimes
during adapter changes. Do not replace native binaries or restart unrelated
services for documentation or adapter-only work.
