# App Server feature policy

Enable relevant App Server capabilities and keep the profile aligned with the actual installed release. The shared [features.toml](features.toml) is the maintained override list. Stable default features need no additional override.

On 16 December 2026, both hosts ran 0.178.0 with 15 reviewed overrides. Registry acceptance and daemon readiness passed; individual features still require functional tests. Earlier duplicate launch arguments were removed from the daemon settings and Fedora watchdog. Existing host-specific settings remain local.

## Coordination and remote clients

| Feature | Purpose |
| --- | --- |
| `multi_agent_v2` | Native V2 worker routing |
| `agent_message_board`, `agent_message_board_mcp` | Native messaging; MCP selects an alternative board backend |
| `wake_on_agent_messages` | Wake idle recipients |
| `mcp_tool_list_changed` | Dynamic tool inventory |
| `runtime_metrics` | Runtime instrumentation |
| `app_server_websocket_compression` | Transport compression |
| `interrupt_on_cancel` | Upstream inference cancellation |

Automatic message boards require V2 when no explicit host connection is supplied. Compare the existing MCP board with the default persistent SQLite board, including wake, delivery and recovery. Preserve existing client access during testing. See the [board host source](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/agent-message-board-host/src/lib.rs).

## Candidates for focused qualification

| Area | Flags |
| --- | --- |
| Inherited tools and environments | `multi_agent_v2_dynamic_tools`, `subagent_thread_environments`, `multi_environment_mcp` |
| Executor discovery | `executor_capability_discovery`, `reuse_executor_config_for_mcp` |
| Code mode | `code_mode`, `code_mode_mcp_result_dedup` |
| Authentication | `runtime_agent_instances`, `use_agent_identity`, `cli_resume_account_check`, `chatgpt_account_switching` |
| Skill resolution and search | `host_skills_read`, `pathless_host_skills`, `prefer_search_mcp` |

The five new flags in 0.178.0 are account switching, executor config reuse, host skills, pathless skills and preferred Search MCP. They remain under development and disabled by default. TUI multi-backend and extensions statusline are now stable defaults; apps and code-mode host were already defaults.

The new account-switching flag changes native credential storage policy. Qualify synthetic enrolment before real-account use: cross-login switching remains unavailable in this release. Runtime agent instances do not by themselves enable concurrent personal accounts. Executor discovery inventories capabilities without activating them.

## Check each release

```sh
python3 integration/audit-features.py "$PACKAGE_DIR/bin/codex" integration/features.toml
```

The audit uses a disposable home to compare native defaults and effective overrides. The release cycle uses reconciliation mode: it reports new and retired flags and removes retired managed overrides while preserving unrelated config. Review the [release registry](https://github.com/openai/codex/blob/rust-v0.178.0/codex-rs/features/src/lib.rs).

Registry acceptance is not a runtime test. Exercise V2 spawn, message delivery, Desktop/mobile/TUI, tool refresh, compression and cancellation against the candidate. Verify actual thread features after activation.
