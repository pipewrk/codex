# Release-aware App Server features

## Observed on 16 December 2026

Atlas 0.177.4 and Fedora 0.177.3 report the same eleven explicit enabled flags in their user configuration. Atlas also duplicates nine flags in daemon settings; Fedora repeats eight in the direct-launch watchdog. All eleven are recognised. `apps` and `code_mode_host` are now enabled-by-default stable features and need no extra override on these releases. Retain the other existing switches pending client qualification.

The stable `multi_agent_v2` is disabled by default; the deprecated `multi_agent` (legacy collaboration tools) remains enabled by default. The [board host implementation](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/agent-message-board-host/src/lib.rs) explicitly requires V2 for automatic boards without an explicit host connection. The MCP flag chooses the MCP backend ahead of the default persistent SQLite board. It is not simply an additional presentation switch. Qualify both backend choices against native message delivery, cross-thread wake and recovery. Preserve current MCP access during comparison; do not switch the live backend implicitly.

## Reviewed shared profile

[features.toml](features.toml) records the existing explicit non-default switches plus candidate improvements: V2 routing, wake on agent messages, MCP tool-list updates, runtime metrics, WebSocket compression and upstream inference cancellation. These are selected for the App Server, coordination, observability and remote-client use cases. The fifteen reviewed overrides are now applied on Atlas and Fedora at 0.178.0. Registry acceptance and live daemon readiness are verified; individual functional interoperability still requires qualification. Some are under development.

Other relevant candidates need their own focused checks: `multi_agent_v2_dynamic_tools` (inherit client tools), `subagent_thread_environments` (inherit configured environments), `executor_capability_discovery` (remote manifests), `multi_environment_mcp` (separate servers by environment), `code_mode` and related tool-mode variants (different execution/tool exposure), `code_mode_mcp_result_dedup`, `runtime_agent_instances` and `use_agent_identity` (change authentication/identity), and `cli_resume_account_check` (native account mismatch guard). Executor discovery V2 acquires inventories without activating them. Runtime agent instances alone do not provide concurrent personal account selection. Do not treat all disabled flags as missing functionality: some deliberately change protocol, execution, persistence or authentication semantics, and some are unrelated platform/UI features.

## Release checks

Run the audit on the exact candidate binary before promotion:

```sh
python3 integration/audit-features.py "$PACKAGE_DIR/bin/codex" integration/features.toml
```

It reads the native registry and defaults from a disposable home, loads only the proposed overrides, verifies that requested settings are recognised and effective, and enumerates remaining disabled non-retired features for review. Review differences against the [release feature registry](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/features/src/lib.rs) when the package changes; a registry match is not a substitute for a real feature test. Test V2 spawn, message board backends, idle wake, native Desktop/mobile/TUI connections, dynamic MCP refresh, transport and cancellation in private candidate state. Include these results in release evidence.

The coordinated release cycle merges reviewed feature settings into each host's existing config without replacing unrelated configuration. It reports retired switches and new capabilities on each package, and removes retired managed overrides. Reconcile duplicated daemon settings and watchdog arguments. Keep the host-specific Desktop tool bridge and native remote-control settings. Verify actual live thread features after activation; a CLI listing alone does not establish runtime behaviour. Do not restart an active daemon as part of a flag inventory.


## 0.178.0 source delta

The new release adds chatgpt_account_switching, reuse_executor_config_for_mcp, host_skills_read, pathless_host_skills and prefer_search_mcp, all under development and disabled by default. TUI multi-backend and extensions statusline graduate to stable enabled-by-default capabilities. The first flag is directly relevant to native saved-account qualification, but is not yet part of the production profile: it changes credential storage policy, and the release still reports cross-login switching unavailable. Test it with synthetic managed logins in private state before native real-account enrolment. The other new flags merit focused qualification for capability discovery and skill resolution. None were enabled by this review.
