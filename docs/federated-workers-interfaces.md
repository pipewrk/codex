# Native interfaces for federated workers

Current implementation status: [20 December inventory](federated-workers-current.md).
Earlier research, policy and qualification entries retain their original date
and scope. The [convergence proposal](federated-workers-convergence.md) is
separate from those accepted native invariants.

**Source review and integration direction · 16 December 2026**

The estate should be able to consume the same worker lifecycle that native Codex clients use. Keep the native Rust implementation, its typed requests and its authority checks as the source of truth. TOML can describe runtime configuration; YAML can express requests and skill dependencies. Neither format should introduce a second execution engine or confer authority.

This review is based on release [0.178.0 (1009efd5)](https://github.com/openai/codex/tree/1009efd55b938f3e7c7e04d2ca19e4e54b2d389d) and our integration branch. The examples are a proposed authoring convention, not an implemented public federation API.

## An existing MCP adapter is the closest precedent

[Message-board MCP](../codex-rs/message-board-mcp/README.md) is a standalone library and executable. It implements the Rust MCP SDK's ServerHandler over existing native board tools. It reuses ToolExecutor and ToolSpec for descriptions, input schemas, validation, permissions, output budgets and storage. The library has no Core dependency.

The host binds an authorised board connection and caller identity to an MCP session. A tool argument cannot change that binding. The adapter exposes tools/list and tools/call; it returns structured results and distinguishes tool failures from protocol errors. The native host retains notification delivery and lifecycle ownership. Its HTTP executable uses the existing SQLite board, and can send notifications through the existing App Server thread/inject_items RPC. It also has an in-memory launcher and a normal plugin manifest. The plugin describes a connection; installing it does not launch the service.

The native discussion catalogue contains nine tools: create_channel, get_channels, list_threads, search_posts, read_thread, read_post, subscribe, unsubscribe and post. Additional native board tool choices exist, including append for evidence without notification delivery; they are not automatically exposed by the discussion adapter.

There are two native deployment choices:

| Backend | Lifetime and delivery |
| --- | --- |
| Automatic in-memory MCP launcher | Temporary per registered agent tree, owned by the runtime; host supplies membership and notification callbacks |
| Standalone HTTP executable | Uses an existing SQLite board and the native read-only agent registry; optional App Server connection delivers notifications through thread/inject_items |

The live Atlas configuration has multi_agent_v2, agent_message_board, agent_message_board_mcp and wake_on_agent_messages enabled. The MCP-backed automatic launcher takes precedence over the ordinary board feature. This is configuration evidence, not proof that arbitrary existing threads share a board. Explicit board bindings remain authoritative. The standalone persistent deployment is not yet qualified.

The HTTP adapter accepts a trusted host bearer and validates threadId/sessionId metadata against the registry; the session binds its caller and board. Do not distribute that bearer to unrelated estate clients or treat request metadata as independent evidence of identity. Post deduplication is scoped to a single MCP session. Reconnects and stateless requests do not have the same guarantee. The optional App Server notification delivery is best-effort; a failed notification leaves the post stored but is not retried. Posting does not itself prove the recipient read the message or completed a turn. A board is a discussion surface, not the canonical assignment ledger, worker scheduler or permission escalation system.

This is a strong model for an eventual worker-management MCP. First make lifecycle operations reusable in native Codex. Then expose those same operations through a thin caller-bound adapter. Where appropriate the adapter can consume the existing App Server client rather than link Core. The estate owns service deployment and authority; Codex owns worker execution.

Sources: [adapter implementation](../codex-rs/message-board-mcp/src/lib.rs), [HTTP transport](../codex-rs/message-board-mcp/src/http.rs), [native tool executor](../codex-rs/tools/src/tool_executor.rs), [tool specs](../codex-rs/tools/src/tool_spec.rs).

## The TUI already exposes worker-management operations through MCP

The [TUI dynamic tool server](../codex-rs/tui/src/dynamic_tools_mcp.rs) is a second, more directly relevant precedent for a future estate worker MCP. It implements RMCP ServerHandler, publishes schemas from [the existing dynamic tool catalogue](../codex-rs/tui/src/dynamic_tools.rs), and dispatches through an existing AppServerRequestHandle.

The native task tools include list_threads, list_archived_threads, read_thread, wait_threads, send_message_to_thread, create_thread, fork_thread, set_thread_title and set_thread_archived. Some client configurations additionally expose managed worktree tools and open_in_codex. The handler marks read-only operations, translates native dynamic tool results into MCP content and snapshots its backend connection once per invocation; reconnecting must not replay a mutation or switch an in-flight call to another backend.

The TUI server is an in-client adapter, not a public federated service. Its trusted local connection and task metadata are not an estate-wide authorisation contract. The stock App Server is still the lifecycle authority. For our future adapter, reuse the typed request handle and tool semantics; do not expose arbitrary existing private threads just because a native list/read operation exists.

The two upstream MCP examples solve different problems. The board adapter exposes a collaboration resource. The TUI adapter exposes operations on Codex tasks. Both reuse native handlers; neither requires a second worker engine. Current source has no general-purpose standalone codex management MCP executable. The codex mcp CLI manages external MCP connections.

## Native runtime configuration

Codex already has a typed ConfigToml, a generated config.schema.json, configuration provenance, profiles, role files and managed requirements. The loader combines packaged defaults, system and managed configuration, user/profile configuration, trusted project layers and session overrides. Requirements restrict the effective configuration independently of ordinary layer precedence.

Agent role files reuse ConfigToml through a flattened structure. Role descriptions and instructions inform agent creation; they are not account selectors or permission grants. A role can describe QA or review without deciding whose credentials it runs under.

MCP declarations use the ordinary mcp_servers table. Native configuration supports stdio and Streamable HTTP, OAuth and credential references, environment selection, tool allow/deny lists, per-tool approval settings, readiness and timeouts. Native CLI and config-management paths should remain usable. Do not embed secrets in checked-in TOML or YAML.

See [runtime.example.toml](../integration/contracts/runtime.example.toml) and [role example](../integration/contracts/agents/reviewer.toml). They use existing native fields, not proposed federation keys. The estate MCP is deliberately disabled and its address is a placeholder.

Sources: [ConfigToml](../codex-rs/config/src/config_toml.rs), [configuration layer provenance](../codex-rs/config/src/config_layer_source.rs), [requirements](../codex-rs/config/src/config_requirements.rs), [MCP types](../codex-rs/config/src/mcp_types.rs), [agent roles](../codex-rs/agent-roles/src/agent_role_config.rs), [generated config schema](../codex-rs/core/config.schema.json).

## Native request and tool contracts

The App Server is a typed JSON-RPC interface, not itself an MCP server. It already has thread/start, thread/resume, thread/fork, turn/start, thread/inject_items and native lifecycle events. The MCP-facing operations include mcpServerStatus/list, mcpServer/tool/call, mcpServer/oauth/login and config/mcpServer/reload.

In particular, mcpServerStatus/list accepts threadId, serverName, connectorId, pagination and an optional environmentId. mcpServer/tool/call takes threadId, server, tool, arguments, optional environmentId and metadata. It resolves the existing thread and invokes the native thread MCP path. The response carries content, structuredContent and isError. These are useful contracts for the estate's future MCP and CLI. Direct RPC callers must still be admitted; possession of a thread ID or a metadata field does not establish authority.

Rust protocol types generate JSON Schema and TypeScript fixtures. Experimental fields are separately gated; use the schema exported by the actual package. Upstream uses its schema fixtures and regeneration workflow to detect contract drift.

The [YAML request examples](../integration/contracts/tool-calls.example.yaml) are plain JSON-RPC objects represented in YAML. A future adapter could parse this into the existing native request type and dispatch through the normal admitted connection. No independent YAML execution semantics, fabricated RPC names or model-generated credential paths are needed. Discover actual tools/list schemas before invoking tools. Validate both the request envelope and the discovered tool's arguments. A list of example calls is not an executable workflow.

Skill YAML is also native: agents/openai.yaml describes interface metadata, tool dependencies and policy. It is discovery metadata, not a tool execution protocol. Keep that distinction. Ordinary MCP plugin registration already uses .mcp.json and .codex-plugin/plugin.json.

Sources: [RPC registry](../codex-rs/app-server-protocol/src/protocol/common.rs), [MCP RPC types](../codex-rs/app-server-protocol/src/protocol/v2/mcp.rs), [MCP request processor](../codex-rs/app-server/src/request_processors/mcp_processor.rs), [schema exporter](../codex-rs/app-server-protocol/schema_generator.rs), [skill metadata](../codex-rs/skills/src/metadata.rs), [plugin MCP manifest](../codex-rs/message-board-mcp/plugin/.mcp.json).

## Account context and capability projection

The native MCP catalogue retains registration provenance: configuration, plugins, selected plugins, compatibility entries and extensions. McpServerKey distinguishes a server name from its registration environment. McpServerContributor can receive thread extension data, authentication change information, selected environments and capability inventories. This offers a generic seam for account and assignment capabilities without introducing Atlas concepts into Core.

The shared connection pool already compares account context, connection identity, server name, manager identity and auth owner/source/login generations where an AuthManager is present. Catalogue snapshots are separated from per-chat revisions. Reuse that machinery; don't create a second pool by default.

One remaining concern is that PluginsManager::for_auth_context retains its original Codex home. Different provider credentials therefore do not by themselves guarantee separate local plugin configuration, MCP OAuth storage or inherited bindings. Inspect and exercise the actual two-account discovery and invocation paths before relying on isolation.

The estate can provide common MCP registrations and assignment-bound access through these native seams. Account-specific connections remain tied to their owners. Configuration and discovery describe capabilities, whereas the service or host enforces access. Codex must preserve the native pending operation reference when a service requires approval. Escalation stays with the existing resource authority.

Sources: [MCP catalogue](../codex-rs/codex-mcp/src/catalog.rs), [server key](../codex-rs/codex-mcp/src/server_key.rs), [connection pool](../codex-rs/codex-mcp/src/connection_pool.rs), [contribution context](../codex-rs/ext/extension-api/src/contributors/mcp.rs), [plugin manager](../codex-rs/core-plugins/src/manager.rs).

## Integration boundaries and upstream contribution

Keep the following changes distinct but connected by typed contracts:

| Layer | Existing seam | Remaining work |
| --- | --- | --- |
| Account-bound lifecycle | ThreadManager, AuthManager, ThreadStore | Complete account-aware admission, fork/resume/recovery and real validation |
| Collaboration | AgentControl, host reservations, native agent graph and message board | Admit explicitly authorised delegation; preserve lineage, usage and scope |
| Runtime configuration | ConfigToml, roles and requirements | Determine whether a generic account-context resolver needs new typed configuration at all |
| Native RPC | App Server protocol and request processors | Integrate the lifecycle with trusted account resolution; generate matching schemas |
| External tools | ToolSpec, ToolExecutor, RMCP adapter | Expose the admitted operations when there is a usable native contract |
| Estate capabilities | Existing native MCP registration and host contributor interfaces | Coordinate discovery, resource identity and delegated authority with Atlas |

Current qualification evidence and release status live in the [technical reference](federated-workers-reference.md#qualification-history). No public account-selection RPC or new MCP adapter is implemented.

For a possible upstream contribution, make the generic improvements independently reviewable: explicit account ownership, native lifecycle correctness, narrowly scoped host admission and schema-compatible APIs. Keep estate endpoints, identity mappings and operational conventions in integration configuration outside Core. Retain default behaviour for existing clients and honour provider eligibility, account policies and usage limits. An adapter must not route around a denied request by switching accounts.

An upstream PR is a possibility, not an assurance of acceptance. Review the upstream contribution guidance and existing release changes before submitting.

## Validate the examples

From the repository root:

```sh
python3 integration/contracts/validate-examples.py
```

The validator checks the TOML against the native config schema, the flattened role config, and YAML RPC params against the checked-in App Server schemas. This is a shape check only. It does not connect to Atlas, load credentials or run a tool. Runtime qualification continues against actual accounts and services.

## Atlas coordinator reconciliation — 16 December

The coordinator reports that individual Termix MCP now forwards the original caller OAuth bearer to native Termix. Native service permissions replace the former founder-key execution path. Automatic approval is disabled; the continuity owner endpoint is not a common worker credential. The individual Termix and Mail endpoints are estate-owned. TaskGraph remains the assignment reference. These deployment claims come from the coordinator handover, not our independent authenticated acceptance.

### Native Codex OAuth compatibility

Codex 0.178.0 uses a distinct public native client identity. In automatic CIMD mode it selects:
- `https://chatgpt.com/oauth/codex/client.json` with issuer-bound authorization responses and a loopback `/callback`.
- `https://chatgpt.com/oauth/codex/{callback_id}/client.json` with a corresponding loopback `/callback/{callback_id}` when issuer-bound responses are unavailable.

The authorization server must advertise CIMD and token endpoint authentication method `none`. Native CIMD requires an HTTP loopback callback on localhost or 127.0.0.1 with a nonzero port. Existing tests assert PKCE S256, state and callback binding. Automatic mode can use advertised dynamic registration when the CIMD conditions do not hold. An explicitly pre-registered client is supported through `mcp_servers.<name>.oauth.client_id`, callback_url and callback_port; that configuration follows the native pre-registered path. Do not impersonate ChatGPT's web client or accept an arbitrary client-ID prefix as authority.

The Atlas coordinator subsequently resolved native client compatibility in [Atlas PR #20](https://github.com/realtasia/atlas-estate/pull/20), deployed revision c3c378d on 16 December. The previous HTTP 403 was Cloudflare error 1010 caused by the diagnostic HTTP client's browser signature; it affected both clients. No security policy change was necessary.

The coordinator verified public discovery, native Codex 0.178.0 client registration, the exact delegated resource grant, PKCE authorisation request and the Pocket ID interaction redirect. Transport and signed-verifier tests passed 5/5. The native client has its own identity and grant; the existing ChatGPT client is unchanged. Use ordinary native configuration:

```toml
[mcp_servers.atlas_individual]
url = "https://termix-mcp.realtasia.sg/mcp"
```

This is the coordinator's deployed acceptance evidence, not our own completed authenticated invocation. Actual individual consent, token exchange, authenticated invocation, renewal and revocation remain to qualify. The coordinator's isolated Chrome context creation failed during the consent check. Do not replace the native client with a web-client identity, a shared bearer or a custom credential broker. The separate Codex storage ownership issue below remains open. Human onboarding does not depend on advanced worker federation.

Sources: [native registration](../codex-rs/rmcp-client/src/oauth_client_registration.rs), [registration tests](../codex-rs/rmcp-client/src/oauth_client_registration_tests.rs), [OAuth config](../codex-rs/config/src/mcp_types.rs).

### Remaining MCP credential boundary

Connector runtime cache identity includes ChatGPT user, account/workspace and Codex home. Native connection reuse compares manager identity and auth generations. But ordinary MCP OAuth storage is not uniformly account-bound: compute_store_key combines server name and URL; the file fallback and refresh lock resolve process-wide CODEX_HOME; ordinary direct-keyring entries can be shared across homes. Enterprise and executor credentials already have special namespaces. The original PluginsManager::for_auth_context retains its home; the explicit-home constructor passed its installation projection regression on 0ff79848. OAuth credential ownership remains separate.

A distinct inference manager or MCP connection therefore cannot by itself guarantee distinct OAuth credentials. Follow the existing storage abstraction, propagate an explicit credential owner and home into credential lookup, persistence, renewal, logout and lock scope, and preserve backward compatibility for ordinary single-account use. Check parent bindings and tool-cache invalidation using the same resolved owner. Do not use process-wide environment mutation for concurrent accounts or automatically expose legacy owner credentials to a secondary worker.

Sources: [OAuth storage](../codex-rs/rmcp-client/src/oauth.rs), [refresh lock](../codex-rs/rmcp-client/src/oauth/refresh_lock.rs), [connector identity](../codex-rs/connectors/src/connector_runtime/mod.rs), [plugin manager](../codex-rs/core-plugins/src/manager.rs).

### Native root admission seam

The App Server root-start task now carries an internal ThreadAccountContext pairing the native ConfigManager with its AuthManager. It loads configuration through that manager and writes project trust to the selected configuration home. Ordinary clients retain the existing default-owner startup semantics. The explicit owner path uses Core's start_thread_with_auth and rejects a configuration from another home. The real-account test uses the same root dispatch and includes a mismatched-context rejection.

This is an internal implementation seam, not a new JSON-RPC selector or an assignment authority. The live dispatcher still supplies only the default account. Before exposing the bound worker path, resolve the admitted worker through existing trusted authority, bind account-aware Guardian/config refresh and tool credential storage, and verify that subsequent turn and recovery operations preserve that context. Keep these bindings internal; a model or YAML request must not choose a credential directory or supply an arbitrary AuthManager. The native schemas and ordinary TOML contracts are unchanged.

Account-bound prepared forks reuse the native reference-backed history and source reservation. The expanded disk regression exercises both legacy and paginated history, including a wrong-account prepared fork. The expanded regression passed at 11:25 on d01fa5a8. Production RPC and restart recovery remain separate acceptance.

## Joint acceptance and the estate boundary

The Atlas handover reports individual Termix OAuth caller forwarding, native Hub resource isolation, Test Lab, Mail MCP, personal browser automation and the existing native operations catalogue. Those are useful service capabilities, not evidence that Codex has already integrated or independently qualified them. Historical estate documents still describe the older founder-key gateway and prototype assignment admission; retain that historical distinction rather than silently treating the older notes as current deployment state.

Personal, common federated and assignment-specific capabilities remain separate. Pocket ID establishes workforce identity. The existing assignment authority records assignment intent and membership; TaskGraph is an optional coordination integration. Native services enforce permissions and provide escalation/operation receipts. The account-bound Codex runtime supplies worker identity, lifecycle and collaboration. Any external board adapter must bind callers and membership using the existing estate authority, not accept caller-selected identity metadata or use the continuity owner credential. Keep native discussion and assignment references distinct.

For an authorised joint assignment, qualify discovery of a common service and distinct private tools, independent OAuth renewal/revocation, board membership and non-member denial, a correlated discussion post and actual recipient wake/response, reconnect/duplicate behaviour, native operation approval and continuation, and a real shared artefact. Test memory-backed and persistent board choices independently. Do not claim exactly-once delivery or production isolation from source inspection. The independently authenticated Core inference and history experiments can continue without waiting for these joint acceptance journeys.

Estate references: FED-08E, FED-08E-AUTHORISATION, FED-08F-FAILURES and ATLAS-RUNTIME-OPERATIONS under the private estate repository, plus the coordinator handover of 16 December. Individual native Termix implementation: https://github.com/realtasia/atlas-estate/pull/16. Native CIMD compatibility is now resolved on Atlas; actual individual consent and ordinary MCP OAuth credential ownership remain outstanding as described above.

### Account resolution for persisted work

The next internal App Server slice resolves native creator user/workspace metadata against the set of account contexts already admitted by the trusted host. It reads metadata before choosing a credential owner, rejects absent or ambiguous matches, and passes the selected configuration and authentication pair to native fork/resume. It does not grant access to the thread, perform account switching, or introduce a new account database. Existing public RPC behaviour is unchanged. The expanded real-account test checks resolution, missing and ambiguous contexts, wrong configuration, native fork and unloaded continuation. The real-account stored-owner resolution test passed on 0ff79848. This is not production admission.

The [implementation audit](federated-workers-reference.md#cumulative-implementation-audit--16-december-1127-sgt) identifies the remaining public lifecycle paths, owner-change races and account-specific managed policy publication. Do not confuse the internal resolver with an external authorisation mechanism.

### Native plugin installation home

The next implementation selects the plugin store home from the admitted account's effective Config rather than the daemon's original PluginsManager home. The existing same-home constructor is preserved. New account contexts instantiate their own native PluginStore and caches; ordinary children/forks continue to reuse their matching parent manager. The shared plugin skill-root loader scans explicitly supplied roots, not an independently selected account home. A focused regression checks two homes with identical enabled plugin names but different actual installations and verifies the resulting MCP catalogue. The build now runs that regression before publication.

This narrows the retained-home problem. It does not yet isolate ordinary OAuth token lookup, keyring namespace, refresh locks, other user skill/instruction paths or managed policy refresh. The native OAuth compatibility reported by Atlas does not establish these local boundaries. No personal or estate MCP connection has been automatically enabled or consented by this change.

### Retained admission and managed policy sources

The internal account context retains native AccountAdmission before dispatch, and explicit lifecycle calls consume it. The trusted host registers a secondary GuardianPolicyLoader against that admission before sharing the manager. The native registry scopes revisions, barriers and refresh fanout by its internal domain. Thread extension data preserves the admitted owner and domain. There is no public selector, new TOML key or additional persistent registry; default client behaviour remains native. This implementation awaits focused qualification. Missing-parent recovery, active-turn revocation, account-owned MCP OAuth storage and production authorisation remain open.


### Estate-native MCP candidate — 17 December

The current Atlas Runtime Operations contract explicitly adopts the native Pocket ID administration MCP as the reference onboarding experience: canonical URL, protected-resource discovery, exact resource delegation, native PKCE and individual consent/session reuse. Its OPKSSH pilot is installed with exact issuer/audience/subject mappings; positive individual login and revocation qualification are still documented as outstanding. Current native project and operation permissions are independent of Pocket ID authentication and model entitlement.

The [worker MCP adapter](../integration/worker-mcp/README.md) implements the first read-only tool handlers and fixed native Unix-socket RPC reader. It accepts a verified host caller and a freshly resolved assignment grant, not caller-supplied identity or socket paths. Six synthetic tests passed, including denial of foreign thread/account access, expiry/withdrawal and generic RPC. The actual protected-resource registration, OAuth transport and canonical TaskGraph/native authority integration remain open. No new identity or task store, live permission change, alternate-account fallback, or inference was introduced. MCP state isolation is deferred for reconciliation with the estate's existing implementation.
