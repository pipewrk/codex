//! Exercise harness-owned auth through real sessions, subagents, and delegated review.

use anyhow::Context;
use anyhow::Result;
use base64::Engine;
use codex_core::CodexThread;
use codex_core::StartThreadOptions;
use codex_core::TurnInputRequest;
use codex_core::X_CODEX_INSTALLATION_ID_HEADER as INSTALLATION_HEADER;
use codex_features::Feature;
use codex_features::RuntimeAuthMode;
use codex_history::InitialHistory;
use codex_history::ResumedHistory;
use codex_login::CodexAuth;
use codex_model_provider::ProviderAuthContext;
use codex_models_manager::manager::ModelCatalogSettings;
use codex_models_manager::manager::RefreshStrategy;
use codex_protocol::mcp::ClientMcpExtensions;
use codex_protocol::protocol::EventMsg;
use codex_protocol::protocol::InternalSessionSource;
use codex_protocol::protocol::Op;
use codex_protocol::protocol::ReviewRequest;
use codex_protocol::protocol::ReviewTarget;
use codex_protocol::protocol::SessionSource;
use codex_protocol::protocol::SubAgentSource;
use codex_protocol::user_input::UserInput;
use core_test_support::responses;
use core_test_support::runtime_auth::PROBE_SERVER;
use core_test_support::runtime_auth::run_harness_through_proxy;
use core_test_support::skip_if_no_network;
use core_test_support::test_codex::test_codex;
use core_test_support::wait_for_event;
use pretty_assertions::assert_eq;
use serde_json::Value;
use serde_json::json;
use std::collections::BTreeSet;
use std::sync::Arc;
use wiremock::Mock;
use wiremock::MockServer;
use wiremock::ResponseTemplate;
use wiremock::matchers::body_string_contains;
use wiremock::matchers::header_regex;
use wiremock::matchers::method;
use wiremock::matchers::path;

const TEST_NAME: &str = "suite::runtime_auth::harness_shares_runtime_and_honors_thread_auth_config";

#[tokio::test]
async fn responds_with_persisted_installation_id_on_oauth_requests() -> Result<()> {
    use wiremock::matchers::header;

    skip_if_no_network!(Ok(()));
    const ID: &str = "11111111-1111-4111-8111-111111111111";
    const RESPONSES_PATH: &str = "/backend-api/codex/responses";
    const REDIRECT_URL: &str = "https://us.chatgpt.com/redirected/responses";
    let server = MockServer::start().await;
    if std::env::var_os(PROBE_SERVER).is_some() {
        for (base_url, authenticated) in [
            (codex_model_provider_info::CHATGPT_CODEX_BASE_URL, true),
            ("https://chatgpt.com/unauthenticated", false),
        ] {
            let builder = test_codex();
            let builder = if authenticated {
                builder.with_auth(CodexAuth::create_dummy_chatgpt_auth_for_testing())
            } else {
                builder.with_auth_manager(
                    codex_login::test_support::auth_manager_from_optional_auth(/*auth*/ None),
                )
            };
            let test = builder
                .with_config(core_test_support::test_codex::configure_scenario_catalog)
                .with_config(move |config| {
                    config.model_provider.base_url = Some(base_url.to_owned());
                    config.model_provider.supports_websockets = true;
                    // The test subprocess routes the native stack through its TLS proxy.
                    config.respect_system_proxy = false;
                })
                .with_pre_build_hook(|home| {
                    std::fs::write(home.join("installation_id"), ID).expect("seed installation ID");
                })
                .build(&server)
                .await?;
            test.codex.prewarm().await;
            test.submit_turn("hello").await?;
            test.codex.shutdown_and_wait().await?;
        }
        return Ok(());
    }

    for (verb, response) in [
        ("GET", ResponseTemplate::new(426)),
        (
            "POST",
            ResponseTemplate::new(307).insert_header("location", REDIRECT_URL),
        ),
    ] {
        let mut request = Mock::given(method(verb));
        if verb == "GET" {
            request = request.and(header("upgrade", "websocket"));
        }
        request
            .and(path(RESPONSES_PATH))
            .and(header("authorization", "Bearer Access Token"))
            .and(header(INSTALLATION_HEADER, ID))
            .respond_with(response)
            .expect(1)
            .mount(&server)
            .await;
    }
    let sse = responses::sse(vec![responses::ev_completed("ok")]);
    let redirect =
        responses::mount_sse_once_match(&server, path("/redirected/responses"), sse.clone()).await;
    Mock::given(method("GET"))
        .and(path("/unauthenticated/responses"))
        .and(header("upgrade", "websocket"))
        .and(|request: &wiremock::Request| {
            !request.headers.contains_key("authorization")
                && !request.headers.contains_key(INSTALLATION_HEADER)
        })
        .respond_with(ResponseTemplate::new(426))
        .expect(1)
        .mount(&server)
        .await;
    let unauthenticated =
        responses::mount_sse_once_match(&server, path("/unauthenticated/responses"), sse).await;
    run_harness_through_proxy(
        &server,
        "suite::runtime_auth::responds_with_persisted_installation_id_on_oauth_requests",
        /*realtime_target*/ None,
    )
    .await?;
    let redirect = redirect.single_request();
    let unauthenticated = unauthenticated.single_request();
    assert_eq!(redirect.header(INSTALLATION_HEADER).as_deref(), Some(ID));
    assert_eq!(unauthenticated.header(INSTALLATION_HEADER), None);
    assert_eq!(unauthenticated.header("authorization"), None);
    for request in [redirect, unauthenticated] {
        assert_eq!(
            request.body_json()["client_metadata"][INSTALLATION_HEADER],
            ID
        );
    }
    Ok(())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn harness_shares_runtime_and_honors_thread_auth_config() -> Result<()> {
    skip_if_no_network!(Ok(()));
    if let Ok(server_uri) = std::env::var(PROBE_SERVER) {
        return exercise_harness(server_uri).await;
    }

    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/agent/register"))
        .respond_with(|request: &wiremock::Request| {
            let body: Value = request.body_json().expect("registration body should parse");
            let replacement = body["actor_auth"]["credential"] == "key-b";
            ResponseTemplate::new(200).set_body_json(json!({
                "runtime_agent_instance_id": if replacement { "runtime-replacement" } else { "runtime-shared" },
                "agent_host_id": "host-a",
                "actor": {"kind": "platform", "user_id": if replacement { "user-b" } else { "user-a" }, "organization_id": "org-a", "project_id": null},
            }))
        })
        .expect(2)
        .mount(&server)
        .await;
    // Both runtime modes retain the normal same-origin redirect behavior.
    for label in ["parent-dual", "child-assertion"] {
        Mock::given(method("POST"))
            .and(path("/v1/responses"))
            .and(body_string_contains(label))
            .respond_with(
                ResponseTemplate::new(307)
                    .insert_header("Location", "https://api.openai.com/redirected/responses"),
            )
            .up_to_n_times(1)
            .expect(1)
            .with_priority(1)
            .mount(&server)
            .await;
    }
    Mock::given(path("/backend-api/files"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "file_id": "file-a", "upload_url": format!("{}/blob", server.uri()),
        })))
        .expect(2)
        .mount(&server)
        .await;
    Mock::given(path("/backend-api/files/file-a/uploaded"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "status": "success", "download_url": format!("{}/blob", server.uri()),
            "file_name": "empty.txt", "file_size_bytes": 0,
        })))
        .expect(2)
        .mount(&server)
        .await;
    Mock::given(path("/blob"))
        .and(method("PUT"))
        .respond_with(ResponseTemplate::new(200))
        .expect(2)
        .mount(&server)
        .await;
    let responses = responses::mount_response_sequence(
        &server,
        (0..14)
            .map(|i| {
                let response =
                    responses::sse_response(responses::sse(vec![responses::ev_completed(
                        &format!("resp-{i}"),
                    )]));
                if (1..=4).contains(&i) {
                    response.insert_header("X-Models-Etag", format!("catalog-refreshed-{i}"))
                } else {
                    response
                }
            })
            .collect(),
    )
    .await;
    Mock::given(method("GET"))
        .and(path("/catalog-isolation"))
        .respond_with(ResponseTemplate::new(200).set_body_json(catalog_fixture()))
        .expect(2)
        .mount(&server)
        .await;

    Mock::given(method("GET"))
        .and(path("/selected-catalog"))
        .and(header_regex("authorization", "^AgentAssertion "))
        .respond_with(ResponseTemplate::new(200).set_body_json(catalog_fixture()))
        .expect(1)
        .mount(&server)
        .await;

    for mode in ["dual", "assertion", "disabled"] {
        Mock::given(method("GET"))
            .and(path(format!("/catalog-reload/{mode}")))
            .respond_with(
                ResponseTemplate::new(200)
                    .insert_header("ETag", "catalog-initial")
                    .set_body_json(catalog_fixture()),
            )
            .expect(2)
            .mount(&server)
            .await;
    }

    Mock::given(method("GET"))
        .and(path("/resumed-off-models"))
        .respond_with(ResponseTemplate::new(200).set_body_json(catalog_fixture()))
        .mount(&server)
        .await;

    run_harness_through_proxy(&server, TEST_NAME, /*realtime_target*/ None).await?;

    let requests = responses.requests();
    let expected = [
        (Some("startup-disabled"), "Bearer key-a", None),
        (
            Some("discovery-off"),
            "Bearer key-a",
            Some("runtime-shared"),
        ),
        (Some("catalog-dual"), "Bearer key-a", Some("runtime-shared")),
        (
            Some("catalog-assertion"),
            "AgentAssertion ",
            Some("runtime-shared"),
        ),
        (Some("catalog-disabled"), "Bearer key-a", None),
        (Some("parent-dual"), "Bearer key-a", Some("runtime-shared")),
        // Explicit first-party inference with a third-party catalog.
        (None, "Bearer key-a", Some("runtime-shared")),
        (
            Some("child-assertion"),
            "AgentAssertion ",
            Some("runtime-shared"),
        ),
        (None, "AgentAssertion ", Some("runtime-shared")),
        // The inline review delegate inherits the parent's dual-header mode.
        (None, "Bearer key-a", Some("runtime-shared")),
        (Some("thread-disabled"), "Bearer key-a", None),
        (Some("third-party"), "Bearer key-a", None),
        (
            Some("replacement-root"),
            "Bearer key-b",
            Some("runtime-replacement"),
        ),
        (
            Some("replacement-child"),
            "Bearer key-b",
            Some("runtime-replacement"),
        ),
    ];
    assert_eq!(requests.len(), expected.len());
    let mut proof_ids = BTreeSet::new();
    for (request, (label, expected_auth, expected_runtime)) in requests.iter().zip(expected) {
        if let Some(label) = label {
            assert_eq!(
                request
                    .message_input_texts("user")
                    .last()
                    .map(String::as_str),
                Some(label)
            );
        }
        match label {
            Some(
                "startup-disabled" | "catalog-dual" | "catalog-assertion" | "parent-dual"
                | "child-assertion",
            ) => {
                let body = request.body_json();
                let installation_id = body["client_metadata"][INSTALLATION_HEADER]
                    .as_str()
                    .expect("persisted installation ID");
                assert_eq!(
                    request.header(INSTALLATION_HEADER).as_deref(),
                    Some(installation_id),
                    "{label:?}"
                );
            }
            Some("third-party") => assert_eq!(request.header(INSTALLATION_HEADER), None),
            _ => {}
        }
        let auth = request.header("authorization").unwrap();
        let proof = if expected_auth == "AgentAssertion " {
            assert!(request.header("x-openai-agent-assertion").is_none());
            Some(
                auth.strip_prefix(expected_auth)
                    .context("assertion-only request")?
                    .to_owned(),
            )
        } else {
            assert_eq!(auth, expected_auth);
            request.header("x-openai-agent-assertion")
        };
        assert_eq!(proof.is_some(), expected_runtime.is_some(), "{label:?}");
        if let Some(proof) = proof {
            let payload: Value = serde_json::from_slice(
                &base64::engine::general_purpose::URL_SAFE_NO_PAD
                    .decode(proof.split('.').nth(2).unwrap())?,
            )?;
            assert_eq!(payload["runtime_agent_instance"], expected_runtime.unwrap());
            assert!(proof_ids.insert(payload["id"].as_str().unwrap().to_owned()));
        }
    }
    let resumed_catalog: Vec<_> = server
        .received_requests()
        .await
        .unwrap()
        .into_iter()
        .filter(|request| request.url.path() == "/resumed-off-models")
        .collect();
    assert!(
        !resumed_catalog.is_empty(),
        "resumed thread must fetch its catalog"
    );
    for request in resumed_catalog {
        assert_eq!(request.headers["authorization"], "Bearer key-b");
        assert!(!request.headers.contains_key("openai-agent-assertion"));
    }
    let catalogs: Vec<_> = server
        .received_requests()
        .await
        .unwrap()
        .into_iter()
        .filter(|request| request.url.path() == "/catalog-isolation")
        .collect();
    assert_eq!(catalogs.len(), 2);
    for request in catalogs {
        assert!(
            request.headers.contains_key("x-openai-agent-assertion")
                || request.headers["authorization"]
                    .to_str()?
                    .starts_with("AgentAssertion ")
        );
    }
    let requests = server.received_requests().await.unwrap();
    let reloaded_catalogs: Vec<_> = requests
        .iter()
        .filter(|request| request.url.path().starts_with("/catalog-reload/"))
        .collect();
    assert_eq!(reloaded_catalogs.len(), 6);
    for request in reloaded_catalogs {
        assert_eq!(request.headers["originator"], "codex_work_cca");
        let authorization = request.headers["authorization"].to_str()?;
        if request.url.path().ends_with("/disabled") {
            assert_eq!(authorization, "Bearer key-a");
            assert!(!request.headers.contains_key("x-openai-agent-assertion"));
            continue;
        }
        let proof = if request.url.path().ends_with("/dual") {
            assert_eq!(authorization, "Bearer key-a");
            request.headers["x-openai-agent-assertion"].to_str()?
        } else {
            assert!(!request.headers.contains_key("x-openai-agent-assertion"));
            authorization
                .strip_prefix("AgentAssertion ")
                .context("catalog assertion")?
        };
        let payload: Value = serde_json::from_slice(
            &base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(proof.split('.').nth(2).unwrap())?,
        )?;
        assert_eq!(payload["runtime_agent_instance"], "runtime-shared");
        assert!(proof_ids.insert(payload["id"].as_str().unwrap().to_owned()));
    }
    let files: Vec<_> = requests
        .iter()
        .filter(|r| r.url.path().starts_with("/backend-api/files"))
        .collect();
    assert_eq!(files.len(), 4);
    for (index, request) in files.iter().enumerate() {
        let authorization = request.headers["authorization"].to_str()?;
        let proof = if index < 2 {
            assert_eq!(authorization, "Bearer key-a");
            request.headers["x-openai-agent-assertion"].to_str()?
        } else {
            assert!(!request.headers.contains_key("x-openai-agent-assertion"));
            authorization
                .strip_prefix("AgentAssertion ")
                .context("assertion-only file auth")?
        };
        let payload: Value = serde_json::from_slice(
            &base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(proof.split('.').nth(2).unwrap())?,
        )?;
        assert_eq!(payload["runtime_agent_instance"], "runtime-shared");
        assert!(proof_ids.insert(payload["id"].as_str().unwrap().to_owned()));
    }
    server.verify().await;
    Ok(())
}

async fn exercise_harness(server_uri: String) -> Result<()> {
    let server = MockServer::start().await;
    let test = test_codex()
        .with_auth(CodexAuth::from_api_key("key-a"))
        .with_config(|config| {
            config.model_provider.base_url = Some("https://api.openai.com/v1".into());
            config.chatgpt_base_url = "https://us.chatgpt.com/backend-api".to_string();
            config.model_provider.env_http_headers = None;
            config
                .features
                .disable(Feature::RuntimeAgentInstances)
                .expect("test config should allow disabling runtime auth");
            config.model_catalog = Some(
                codex_models_manager::bundled_models_response()
                    .expect("bundled models should parse"),
            );
        })
        .build_with_auto_env(&server)
        .await?;
    turn(&test.codex, "startup-disabled").await?;

    // Enable after startup, then share one lazy registration with a child and an inline delegate.
    let mut enabled = test.config.clone();
    enabled.features.enable(Feature::RuntimeAgentInstances)?;
    // Initial discovery and response-triggered ETag refresh use each thread's effective auth.
    for (mode, runtime_enabled) in [
        (RuntimeAuthMode::DualHeader, true),
        (RuntimeAuthMode::AssertionOnly, true),
        (RuntimeAuthMode::DualHeader, false),
    ] {
        let mut catalog_config = enabled.clone();
        catalog_config.model_catalog = None;
        catalog_config
            .features
            .enable(Feature::ApiKeyModelDiscovery)?;
        catalog_config.runtime_auth_mode = mode;
        if !runtime_enabled {
            catalog_config
                .features
                .disable(Feature::RuntimeAgentInstances)?;
        }
        catalog_config.model = None;
        let label = if !runtime_enabled {
            "disabled"
        } else if mode == RuntimeAuthMode::AssertionOnly {
            "assertion"
        } else {
            "dual"
        };
        catalog_config.model_provider.model_catalog_url =
            Some(format!("https://api.openai.com/catalog-reload/{label}").into());
        if mode == RuntimeAuthMode::AssertionOnly {
            let mut selected = catalog_config.clone();
            selected.model_provider.base_url = Some(server_uri.clone());
            selected.model_provider.model_catalog_url =
                Some("https://api.openai.com/selected-catalog".into());
            let models = test
                .thread_manager
                .temporary_models_manager_for_config(&selected, &ModelCatalogSettings::default());
            models
                .raw_model_catalog(RefreshStrategy::Online, selected.http_client_factory())
                .await;
            assert_eq!(models.get_remote_models().await, catalog_fixture().models);
        }
        let catalog_thread = test
            .thread_manager
            .start_thread(StartThreadOptions {
                metrics_service_name: Some("codex_work_cca".into()),
                ..StartThreadOptions::new(catalog_config)
            })
            .await?;
        assert_eq!(
            catalog_thread.session_configured.model,
            "catalog-isolation-model"
        );
        if label == "dual" {
            // The first new ETag must not fetch while discovery is disabled. A second,
            // distinct ETag on the same thread must fetch once discovery is enabled again.
            test.thread_manager
                .set_api_key_model_discovery_enabled(/*enabled*/ false);
            turn(&catalog_thread.thread, "discovery-off").await?;
            test.thread_manager
                .set_api_key_model_discovery_enabled(/*enabled*/ true);
        }
        turn(&catalog_thread.thread, &format!("catalog-{label}")).await?;
    }
    let parent = test
        .thread_manager
        .start_thread(StartThreadOptions::new(enabled.clone()))
        .await?;
    turn(&parent.thread, "parent-dual").await?;
    exercise_provider_destinations(&parent.thread, &enabled).await?;
    upload_with_harness(&test.thread_manager, &enabled).await?;
    let mut child_config = enabled.clone();
    child_config.runtime_auth_mode = RuntimeAuthMode::AssertionOnly;
    parent.thread.ensure_rollout_materialized().await;
    parent.thread.flush_rollout().await?;
    let prepared = test
        .thread_store
        .prepare_fork(codex_thread_store::PrepareForkParams {
            thread_id: parent.thread_id,
            boundary: codex_thread_store::ForkBoundary::Latest,
        })
        .await?;
    let child = test
        .thread_manager
        .fork_prepared_thread(
            StartThreadOptions {
                session_source: Some(SessionSource::SubAgent(SubAgentSource::ThreadSpawn {
                    parent_thread_id: parent.thread_id,
                    depth: 1,
                    agent_path: None,
                    agent_nickname: None,
                    agent_role: None,
                })),
                ..StartThreadOptions::new(child_config.clone())
            },
            prepared,
            codex_thread_store::InheritedHistoryVisibility::Full,
        )
        .await?;
    turn(&child.thread, "child-assertion").await?;
    exercise_provider_destinations(&child.thread, &enabled).await?;
    upload_with_harness(&test.thread_manager, &child_config).await?;
    parent
        .thread
        .submit(Op::Review {
            review_request: ReviewRequest {
                target: ReviewTarget::Custom {
                    instructions: "Review this change".into(),
                },
                user_facing_hint: None,
            },
        })
        .await?;
    wait_for_event(&parent.thread, |e| matches!(e, EventMsg::TurnComplete(_))).await;

    let disabled = test
        .thread_manager
        .start_thread(StartThreadOptions::new(test.config.clone()))
        .await?;
    turn(&disabled.thread, "thread-disabled").await?;
    // A third-party OpenAI-compatible endpoint still uses its existing provider authentication.
    enabled.model_provider.base_url = Some(format!("{server_uri}/v1"));
    enabled.chatgpt_base_url = "https://custom.example.test/backend-api".to_string();
    let third_party = test
        .thread_manager
        .start_thread(StartThreadOptions::new(enabled))
        .await?;
    turn(&third_party.thread, "third-party").await?;

    // Resume a stopped thread under a separately supplied credential context. An internal child
    // must inherit the resumed parent's runtime, not the ThreadManager's original default.
    let rollout = parent
        .thread
        .rollout_path()
        .context("parent rollout should exist")?;
    parent.thread.submit(Op::Shutdown).await?;
    wait_for_event(&parent.thread, |e| matches!(e, EventMsg::ShutdownComplete)).await;
    test.thread_manager.remove_thread(&parent.thread_id).await;
    let context = test
        .thread_store
        .load_latest_model_context(codex_thread_store::LoadThreadHistoryParams {
            thread_id: parent.thread_id,
            include_archived: false,
        })
        .await?;
    let replacement = codex_core::test_support::auth_manager_from_auth_with_home(
        CodexAuth::from_api_key("key-b"),
        test.codex_home_path().to_path_buf(),
    );
    let history = InitialHistory::Resumed(ResumedHistory {
        history_revision: None,
        conversation_id: context.thread_id,
        history: Arc::new(context.items),
        rollout_path: Some(rollout),
    });
    let mut disabled = test.config.clone();
    disabled.model_catalog = None;
    disabled.model = None;
    disabled.model_provider.model_catalog_url =
        Some("https://api.openai.com/resumed-off-models".into());
    let resumed_off = test
        .thread_manager
        .resume_thread_with_history(
            disabled,
            history.clone(),
            Arc::clone(&replacement),
            /*parent_trace*/ None,
            ClientMcpExtensions::default(),
        )
        .await?;
    assert_eq!(
        resumed_off.session_configured.model,
        "catalog-isolation-model"
    );
    resumed_off.thread.submit(Op::Shutdown).await?;
    wait_for_event(&resumed_off.thread, |e| {
        matches!(e, EventMsg::ShutdownComplete)
    })
    .await;
    test.thread_manager
        .remove_thread(&resumed_off.thread_id)
        .await;

    let mut resumed_config = test.config.clone();
    resumed_config
        .features
        .enable(Feature::RuntimeAgentInstances)?;
    let resumed = test
        .thread_manager
        .resume_thread_with_history(
            resumed_config.clone(),
            history,
            replacement,
            /*parent_trace*/ None,
            ClientMcpExtensions::default(),
        )
        .await?;
    turn(&resumed.thread, "replacement-root").await?;
    let internal = test
        .thread_manager
        .spawn_internal_session(
            resumed.thread_id,
            StartThreadOptions {
                session_source: Some(SessionSource::Internal(
                    InternalSessionSource::MemoryConsolidation,
                )),
                ..StartThreadOptions::new(resumed_config)
            },
        )
        .await?;
    turn(&internal.thread, "replacement-child").await?;
    Ok(())
}

fn catalog_fixture() -> codex_protocol::openai_models::ModelsResponse {
    let mut models = codex_models_manager::bundled_models_response()
        .expect("bundled catalog should provide a valid model fixture");
    models.models.truncate(1);
    models.models[0].slug = "catalog-isolation-model".into();
    models
}

async fn exercise_provider_destinations(
    thread: &CodexThread,
    config: &codex_core::config::Config,
) -> Result<()> {
    let external = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/catalog-isolation"))
        .respond_with(ResponseTemplate::new(200).set_body_json(catalog_fixture()))
        .expect(1)
        .mount(&external)
        .await;
    let external_responses = responses::mount_sse_once(
        &external,
        responses::sse(vec![responses::ev_completed("external-response")]),
    )
    .await;
    let auth = thread
        .thread_extension_data()
        .get::<ProviderAuthContext>()
        .context("thread should publish its provider auth context")?;
    for (inference, catalog) in [
        ("https://api.openai.com/v1".to_string(), external.uri()),
        (external.uri(), "https://api.openai.com".to_string()),
    ] {
        let mut info = config.model_provider.clone();
        info.base_url = Some(inference);
        info.model_catalog_url = Some(format!("{catalog}/catalog-isolation").into());
        let provider = auth.model_provider(info);
        let setup = codex_model_provider::resolve_request(
            provider.as_ref(),
            /*scope*/ None,
            /*routing*/ None,
            config.http_client_factory(),
        )
        .await?;
        let client = codex_api::ResponsesClient::new(
            setup.http_transport("responses")?,
            setup.api_provider,
            setup.api_auth,
        );
        let _stream = client
            .stream(
                json!({"model": "test", "input": []}),
                http::HeaderMap::new(),
                codex_api::Compression::None,
                /*turn_state*/ None,
            )
            .await?;
        let models = provider.models_manager_without_cache(/*config_model_catalog*/ None);
        models.set_api_key_model_discovery_enabled(/*enabled*/ true);
        models
            .raw_model_catalog(RefreshStrategy::Online, config.http_client_factory())
            .await;
        assert_eq!(models.get_remote_models().await, catalog_fixture().models);
    }
    assert_eq!(external_responses.requests().len(), 1);
    let requests = external
        .received_requests()
        .await
        .context("external destination should record requests")?;
    assert_eq!(requests.len(), 2);
    for request in requests {
        assert_eq!(request.headers["authorization"], "Bearer key-a");
        assert!(!request.headers.contains_key("x-openai-agent-assertion"));
    }
    external.verify().await;
    Ok(())
}

/// Exercise the trusted host entry point without changing the harness default or
/// involving real credentials. Different synthetic identities share one manager.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn explicitly_authenticated_roots_keep_their_own_credentials() -> Result<()> {
    use std::sync::atomic::AtomicBool;
    use std::sync::atomic::Ordering;
    use std::time::Duration;

    skip_if_no_network!(Ok(()));
    let server = MockServer::start().await;
    let fixture = |user: &str, account: &str| {
        let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(json!({"https://api.openai.com/auth": {"chatgpt_user_id": user}}).to_string());
        let token = format!("e30.{claims}.sig");
        let auth = CodexAuth::from_external_chatgpt_tokens(
            &token, account, /*chatgpt_plan_type*/ None,
        )?;
        Ok::<_, std::io::Error>((auth, token))
    };
    let (primary, primary_token) = fixture("fixture-user-a", "fixture-account-a")?;
    let (secondary, secondary_token) = fixture("fixture-user-b", "fixture-account-b")?;
    let test = test_codex()
        .with_auth(primary)
        .with_config(|config| {
            config
                .features
                .disable(Feature::RuntimeAgentInstances)
                .unwrap();
            config.features.enable(Feature::Sqlite).unwrap();
        })
        .build_with_auto_env(&server)
        .await?;
    let secondary_manager = codex_core::test_support::auth_manager_from_auth_with_home(
        secondary,
        test.codex_home_path().to_path_buf(),
    );

    // A separately managed policy cannot be combined with this credential source.
    let mut incompatible = test.start_thread_options().await;
    incompatible.config.application_network_policy =
        codex_http_client::NetworkPolicyController::default().policy();
    assert!(
        test.thread_manager
            .start_thread_with_auth(incompatible, Arc::clone(&secondary_manager))
            .await
            .is_err()
    );

    let mut internal = test.start_thread_options().await;
    internal.session_source = Some(SessionSource::Internal(
        InternalSessionSource::MemoryConsolidation,
    ));
    assert!(
        test.thread_manager
            .start_thread_with_auth(internal, Arc::clone(&secondary_manager))
            .await
            .is_err()
    );

    let other = test
        .thread_manager
        .start_thread_with_auth(
            StartThreadOptions {
                history_mode: Some(codex_protocol::protocol::ThreadHistoryMode::Legacy),
                ..test.start_thread_options().await
            },
            Arc::clone(&secondary_manager),
        )
        .await?;
    // Check an ordinary root created afterwards still uses the original login.
    let ordinary = test
        .thread_manager
        .start_thread(test.start_thread_options().await)
        .await?;
    assert_ne!(test.session_configured.thread_id, other.thread_id);
    assert_ne!(ordinary.thread_id, other.thread_id);
    let child = test
        .thread_manager
        .spawn_internal_session(
            other.thread_id,
            StartThreadOptions {
                session_source: Some(SessionSource::Internal(
                    InternalSessionSource::MemoryConsolidation,
                )),
                ..test.start_thread_options().await
            },
        )
        .await?;

    let expected = [
        (
            "parallel-primary",
            primary_token.clone(),
            "fixture-account-a",
        ),
        (
            "parallel-secondary",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "default-after-secondary",
            primary_token,
            "fixture-account-a",
        ),
        (
            "secondary-child",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "secondary-fork",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "secondary-resumed",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "paginated-source",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "paginated-fork",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "paginated-resume",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        (
            "restart-legacy",
            secondary_token.clone(),
            "fixture-account-b",
        ),
        ("restart-paginated", secondary_token, "fixture-account-b"),
    ];
    // Native ChatGPT requests use zstd. Reuse the native decoded request
    // recorder instead of matching compressed bytes as UTF-8.
    let expected_for_response = expected.clone();
    let recorder = responses::mount_response_handler(&server, move |request| {
        let matched = expected_for_response.iter().find(|(label, _, _)| {
            request
                .message_input_texts("user")
                .last()
                .is_some_and(|text| text == label)
        });
        let Some((label, token, account)) = matched else {
            return ResponseTemplate::new(400);
        };
        if request.header("authorization").as_deref() != Some(format!("Bearer {token}").as_str())
            || request.header("chatgpt-account-id").as_deref() != Some(*account)
        {
            return ResponseTemplate::new(403);
        }
        responses::sse_response(responses::sse(vec![
            responses::ev_response_created(label),
            responses::ev_completed(label),
        ]))
        .set_delay(Duration::from_secs(2))
    })
    .await;

    // Both requests must reach the server before either delayed turn completes.
    async fn checked_turn(thread: &Arc<CodexThread>, label: &str) -> Result<()> {
        thread
            .start_or_steer_turn(TurnInputRequest::user_input(vec![UserInput::Text {
                text: label.into(),
                text_elements: Vec::new(),
            }]))
            .await?;
        loop {
            match thread.next_event().await?.msg {
                EventMsg::Error(e) => {
                    anyhow::bail!("synthetic provider error for {label}: {}", e.message)
                }
                EventMsg::TurnComplete(e) => {
                    anyhow::ensure!(e.error.is_none(), "synthetic provider failed for {label}");
                    return Ok(());
                }
                EventMsg::TurnAborted(_) => anyhow::bail!("synthetic turn aborted for {label}"),
                _ => {}
            }
        }
    }
    let primary_done = AtomicBool::new(false);
    let secondary_done = AtomicBool::new(false);
    let parallel = async {
        tokio::try_join!(
            async {
                let result = checked_turn(&test.codex, "parallel-primary").await;
                primary_done.store(true, Ordering::SeqCst);
                result
            },
            async {
                let result = checked_turn(&other.thread, "parallel-secondary").await;
                secondary_done.store(true, Ordering::SeqCst);
                result
            },
        )?;
        Ok::<_, anyhow::Error>(())
    };
    tokio::pin!(parallel);
    tokio::select! {
        result = &mut parallel => {
            result?;
            anyhow::bail!("parallel turns completed before overlap was observed");
        }
        result = tokio::time::timeout(Duration::from_secs(10), async {
            loop {
                let requests = recorder.requests();
                let observed = |label: &str| {
                    requests.iter().any(|request| {
                        request.message_input_texts("user").last().is_some_and(|text| text == label)
                    })
                };
                assert!(
                    !primary_done.load(Ordering::SeqCst)
                        && !secondary_done.load(Ordering::SeqCst),
                    "one turn completed before both model requests were in flight"
                );
                if observed("parallel-primary") && observed("parallel-secondary") {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }) => { result?; }
    }
    tokio::time::timeout(Duration::from_secs(30), parallel).await??;
    checked_turn(&ordinary.thread, "default-after-secondary").await?;
    checked_turn(&child.thread, "secondary-child").await?;
    child.thread.shutdown_and_wait().await?;
    other.thread.ensure_rollout_materialized().await;
    other.thread.flush_rollout().await?;
    let source_path = other.thread.rollout_path().context("secondary rollout")?;
    let (fork_options, _) = test
        .thread_manager
        .fork_options_from_parent(other.thread_id)
        .await?;
    // Ordinary fork must not implicitly acquire or replace the secondary identity.
    assert!(
        test.thread_manager
            .fork_legacy_thread(
                codex_core::ForkSnapshot::Interrupted,
                fork_options,
                source_path.clone(),
            )
            .await
            .is_err()
    );
    let (fork_options, _) = test
        .thread_manager
        .fork_options_from_parent(other.thread_id)
        .await?;
    let fork = test
        .thread_manager
        .fork_account_bound_thread(
            codex_core::ForkSnapshot::Interrupted,
            fork_options,
            other.thread_id,
            codex_core::AccountAdmission::capture(Arc::clone(&secondary_manager))?,
        )
        .await?;
    checked_turn(&fork.thread, "secondary-fork").await?;

    let id = other.thread_id;
    let wrong_live_resume = test
        .thread_manager
        .resume_legacy_thread_from_rollout(
            test.config.clone(),
            source_path.clone(),
            test.thread_manager.auth_manager(),
            None,
            ClientMcpExtensions::default(),
        )
        .await;
    assert!(
        matches!(wrong_live_resume.as_ref().err().map(|error| error.details()),
            Some(codex_protocol::error::CodexErrorDetails::InvalidRequest(message))
            if message == "running thread belongs to a different authentication context"
        )
    );
    other.thread.shutdown_and_wait().await?;
    test.thread_manager.remove_thread(&id).await;
    let wrong_cold_fork = test
        .thread_manager
        .fork_legacy_thread(
            codex_core::ForkSnapshot::Interrupted,
            test.start_thread_options().await,
            source_path,
        )
        .await;
    assert!(
        matches!(wrong_cold_fork.as_ref().err().map(|error| error.details()),
            Some(codex_protocol::error::CodexErrorDetails::InvalidRequest(message))
            if message == "fork requires admission of the source thread's account"
        )
    );
    assert!(
        test.thread_manager
            .resume_account_bound_thread(
                test.config.clone(),
                id,
                codex_core::AccountAdmission::capture(test.thread_manager.auth_manager())?,
                None,
                ClientMcpExtensions::default(),
            )
            .await
            .is_err()
    );
    let resumed = test
        .thread_manager
        .resume_account_bound_thread(
            test.config.clone(),
            id,
            codex_core::AccountAdmission::capture(Arc::clone(&secondary_manager))?,
            None,
            ClientMcpExtensions::default(),
        )
        .await?;
    assert_eq!(resumed.thread_id, id);
    checked_turn(&resumed.thread, "secondary-resumed").await?;

    // Exercise the store's reference-backed fork and paginated resume
    // independently of the copied legacy history path.
    let paginated = test
        .thread_manager
        .start_thread_with_auth(
            StartThreadOptions {
                history_mode: Some(codex_protocol::protocol::ThreadHistoryMode::Paginated),
                ..test.start_thread_options().await
            },
            Arc::clone(&secondary_manager),
        )
        .await?;
    checked_turn(&paginated.thread, "paginated-source").await?;
    paginated.thread.ensure_rollout_materialized().await;
    paginated.thread.flush_rollout().await?;
    let (options, _) = test
        .thread_manager
        .fork_options_from_parent(paginated.thread_id)
        .await?;
    let prepared = test
        .thread_store
        .prepare_fork(codex_thread_store::PrepareForkParams {
            thread_id: paginated.thread_id,
            boundary: codex_thread_store::ForkBoundary::Latest,
        })
        .await?;
    assert!(
        test.thread_manager
            .fork_prepared_thread_with_auth(
                options,
                prepared,
                codex_thread_store::InheritedHistoryVisibility::Full,
                codex_core::AccountAdmission::capture(test.thread_manager.auth_manager())?,
            )
            .await
            .is_err()
    );
    let (options, _) = test
        .thread_manager
        .fork_options_from_parent(paginated.thread_id)
        .await?;
    let prepared = test
        .thread_store
        .prepare_fork(codex_thread_store::PrepareForkParams {
            thread_id: paginated.thread_id,
            boundary: codex_thread_store::ForkBoundary::Latest,
        })
        .await?;
    let reference_fork = test
        .thread_manager
        .fork_prepared_thread_with_auth(
            options,
            prepared,
            codex_thread_store::InheritedHistoryVisibility::Full,
            codex_core::AccountAdmission::capture(Arc::clone(&secondary_manager))?,
        )
        .await?;
    checked_turn(&reference_fork.thread, "paginated-fork").await?;
    paginated.thread.shutdown_and_wait().await?;
    test.thread_manager
        .remove_thread(&paginated.thread_id)
        .await;
    let paginated_resume = test
        .thread_manager
        .resume_account_bound_thread(
            test.config.clone(),
            paginated.thread_id,
            codex_core::AccountAdmission::capture(Arc::clone(&secondary_manager))?,
            None,
            ClientMcpExtensions::default(),
        )
        .await?;
    assert_eq!(paginated_resume.thread_id, paginated.thread_id);
    checked_turn(&paginated_resume.thread, "paginated-resume").await?;

    // Native history records the actual creator rather than the harness default.
    for (thread, user, account) in [
        (&test.codex, "fixture-user-a", "fixture-account-a"),
        (&resumed.thread, "fixture-user-b", "fixture-account-b"),
        (&fork.thread, "fixture-user-b", "fixture-account-b"),
        (&ordinary.thread, "fixture-user-a", "fixture-account-a"),
        (
            &reference_fork.thread,
            "fixture-user-b",
            "fixture-account-b",
        ),
        (
            &paginated_resume.thread,
            "fixture-user-b",
            "fixture-account-b",
        ),
    ] {
        thread.ensure_rollout_materialized().await;
        thread.flush_rollout().await?;
        let rollout = thread.rollout_path().context("persistent rollout")?;
        thread.shutdown_and_wait().await?;
        let meta = codex_rollout::read_session_meta_line(&rollout).await?.meta;
        assert_eq!(meta.creator_user_id.as_deref(), Some(user));
        assert_eq!(meta.creator_account_id.as_deref(), Some(account));
    }
    // Reopen the persistent store with a fresh native manager and fresh
    // credential sources. Do not inherit the old manager's in-memory
    // ownership metadata or runtime authentication state.
    let primary_reopened = codex_core::test_support::auth_manager_from_auth_with_home(
        fixture("fixture-user-a", "fixture-account-a")?.0,
        test.codex_home_path().to_path_buf(),
    );
    let secondary_reopened = codex_core::test_support::auth_manager_from_auth_with_home(
        fixture("fixture-user-b", "fixture-account-b")?.0,
        test.codex_home_path().to_path_buf(),
    );
    let mut primary_config = test.config.clone();
    primary_config.application_network_policy = primary_reopened.application_network_policy();
    let mut secondary_config = test.config.clone();
    secondary_config.application_network_policy = secondary_reopened.application_network_policy();
    let reopened_store = codex_core::ThreadStoreBuilder::from_config(
        &primary_config,
        codex_core::init_state_db(&primary_config).await,
    )
    .build();
    let reopened = codex_core::ThreadManager::new(
        &primary_config,
        codex_core::build_startup_models(
            &primary_config,
            Arc::clone(&primary_reopened),
            codex_core::resolve_installation_id(&primary_config.codex_home).await?,
            Arc::new(ModelCatalogSettings::disk(
                primary_config.codex_home.to_path_buf(),
            )),
        ),
        codex_core::CodexAppsToolsCache::default(),
        SessionSource::Exec,
        test.thread_manager.environment_manager(),
        codex_extension_api::empty_extension_registry(),
        Arc::new(codex_core::test_support::EmptyUserInstructionsProvider),
        None,
        codex_core::passthrough_image_store(),
        reopened_store,
        None,
        None,
        None,
    );
    assert!(reopened.list_thread_ids().await.is_empty());
    for (thread_id, label) in [
        (id, "restart-legacy"),
        (paginated.thread_id, "restart-paginated"),
    ] {
        let denied = reopened
            .resume_account_bound_thread(
                primary_config.clone(),
                thread_id,
                codex_core::AccountAdmission::capture(Arc::clone(&primary_reopened))?,
                None,
                ClientMcpExtensions::default(),
            )
            .await;
        assert!(matches!(denied.as_ref().err().map(|error| error.details()),
            Some(codex_protocol::error::CodexErrorDetails::InvalidRequest(message))
            if message == "the original authenticated account and workspace are required"));
        let restored = reopened
            .resume_account_bound_thread(
                secondary_config.clone(),
                thread_id,
                codex_core::AccountAdmission::capture(Arc::clone(&secondary_reopened))?,
                None,
                ClientMcpExtensions::default(),
            )
            .await?;
        assert_eq!(restored.thread_id, thread_id);
        checked_turn(&restored.thread, label).await?;
        restored.thread.shutdown_and_wait().await?;
    }
    let requests = recorder.requests();
    assert_eq!(
        requests.len(),
        expected.len(),
        "exactly one request per worker turn"
    );
    for (label, token, account) in expected {
        let matched: Vec<_> = requests
            .iter()
            .filter(|request| {
                request
                    .message_input_texts("user")
                    .last()
                    .is_some_and(|text| text == label)
            })
            .collect();
        assert_eq!(matched.len(), 1, "request count for {label}");
        assert_eq!(
            matched[0].header("authorization"),
            Some(format!("Bearer {token}"))
        );
        assert_eq!(
            matched[0].header("chatgpt-account-id").as_deref(),
            Some(account)
        );
    }
    Ok(())
}

async fn turn(thread: &Arc<CodexThread>, label: &str) -> Result<()> {
    thread
        .start_or_steer_turn(TurnInputRequest::user_input(vec![UserInput::Text {
            text: label.into(),
            text_elements: Vec::new(),
        }]))
        .await?;
    wait_for_event(thread, |e| matches!(e, EventMsg::TurnComplete(_))).await;
    Ok(())
}

async fn upload_with_harness(
    manager: &codex_core::ThreadManager,
    config: &codex_core::config::Config,
) -> Result<()> {
    let (runtime, mode) = manager
        .runtime_auth_for_config(config)?
        .context("enabled harness runtime")?;
    let selected = runtime.auth().await?;
    let clients =
        codex_http_client::RouteAwareClientPool::new_without_redirects_or_request_logging(
            config.http_client_factory(),
            codex_http_client::ClientRouteClass::Api,
        )
        .with_account_binding(selected.http_client_factory().network_policy())
        .context("upload auth and transport share the application policy")?;
    let auth = selected.into_auth_provider(mode);
    let uploaded = codex_api::upload_openai_file(
        &config.chatgpt_base_url,
        auth.as_ref(),
        &clients,
        "empty.txt".into(),
        /*file_size_bytes*/ 0,
        || async { Ok(futures::stream::empty()) },
        /*hosted_upload*/ None,
    )
    .await?;
    assert_eq!(uploaded.uri, "sediment://file-a");
    Ok(())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn mcp_uploads_follow_a_resumed_actors_runtime() -> Result<()> {
    use core_test_support::apps_test_server::*;
    skip_if_no_network!(Ok(()));
    if std::env::var(PROBE_SERVER).is_ok() {
        return exercise_mcp_uploads().await;
    }
    let server = MockServer::start().await;
    let other_origin = MockServer::start().await;
    let _apps = AppsTestServer::mount(&server).await?;
    Mock::given(path("/agent/register"))
        .respond_with(|request: &wiremock::Request| {
            let body: Value = request.body_json().unwrap();
            let credential = body["actor_auth"]["credential"].as_str().unwrap();
            let claims: Value = serde_json::from_slice(
                &base64::engine::general_purpose::URL_SAFE_NO_PAD
                    .decode(credential.split('.').nth(1).unwrap())
                    .unwrap(),
            )
            .unwrap();
            let user = claims["https://api.openai.com/auth"]["user_id"]
                .as_str()
                .unwrap();
            ResponseTemplate::new(200).set_body_json(json!({
                "runtime_agent_instance_id": format!("runtime-{user}"), "agent_host_id": "host-a",
                "actor": {"kind": "chatgpt", "user_id": user, "account_id": "account_id"},
            }))
        })
        .expect(2)
        .mount(&server)
        .await;
    Mock::given(path("/files"))
        .respond_with(
            ResponseTemplate::new(307).insert_header("location", "/files/create-redirect"),
        )
        .expect(3)
        .mount(&server)
        .await;
    Mock::given(path("/files/create-redirect"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "file_id": "file-runtime", "upload_url": format!("{}/blob", server.uri()),
        })))
        .expect(3)
        .mount(&server)
        .await;
    Mock::given(path("/files/file-runtime/uploaded"))
        .respond_with(
            ResponseTemplate::new(307)
                .insert_header("location", "/files/file-runtime/uploaded-redirect"),
        )
        .expect(3)
        .mount(&server)
        .await;
    Mock::given(path("/files/file-runtime/uploaded-redirect"))
        .respond_with(
            ResponseTemplate::new(307)
                .insert_header("location", format!("{}/finalize", other_origin.uri())),
        )
        .expect(3)
        .mount(&server)
        .await;
    Mock::given(path("/finalize"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "status": "success", "download_url": format!("{}/blob", server.uri()),
            "file_name": "report.txt", "file_size_bytes": 6,
        })))
        .expect(3)
        .mount(&other_origin)
        .await;
    Mock::given(path("/blob"))
        .and(method("PUT"))
        .respond_with(ResponseTemplate::new(200))
        .expect(3)
        .mount(&server)
        .await;
    let events = (0..3)
        .flat_map(|_| {
            [
                responses::sse(vec![
                    responses::ev_tool_search_call(
                        "search-file",
                        &json!({"query": "extract text from uploaded document", "limit": 1}),
                    ),
                    responses::ev_completed("search"),
                ]),
                responses::sse(vec![
                    responses::ev_function_call_with_namespace(
                        "extract-file",
                        SEARCH_CALENDAR_NAMESPACE,
                        SEARCH_CALENDAR_EXTRACT_TEXT_TOOL,
                        &json!({"file": "report.txt"}).to_string(),
                    ),
                    responses::ev_completed("extract"),
                ]),
                responses::sse(vec![
                    responses::ev_assistant_message("done", "done"),
                    responses::ev_completed("done"),
                ]),
            ]
        })
        .collect();
    let responses = responses::mount_sse_sequence(&server, events).await;
    run_harness_through_proxy(
        &server,
        "suite::runtime_auth::mcp_uploads_follow_a_resumed_actors_runtime",
        /*realtime_target*/ None,
    )
    .await?;
    assert_eq!(responses.requests().len(), 9);
    let requests = server.received_requests().await.unwrap();
    let mut proof_ids = BTreeSet::new();
    let mut runtimes = BTreeSet::new();
    let mut uploaded_calls = 0;
    let mut file_requests = 0;
    for request in &requests {
        let path = request.url.path().trim_end_matches('/');
        if path == "/blob" {
            assert!(!request.headers.contains_key("authorization"));
            assert!(!request.headers.contains_key("x-openai-agent-assertion"));
            assert_eq!(request.body, b"report");
            continue;
        }
        if !(path.ends_with("/responses")
            || path == "/backend-api/ps/mcp"
            || path.starts_with("/files"))
        {
            continue;
        }
        file_requests += usize::from(path.starts_with("/files"));
        let authorization = request.headers["authorization"].to_str()?;
        let assertion_only = authorization.starts_with("AgentAssertion ");
        let proof = if let Some(proof) = authorization.strip_prefix("AgentAssertion ") {
            assert!(!request.headers.contains_key("x-openai-agent-assertion"));
            proof
        } else {
            assert_eq!(
                authorization,
                format!("Bearer {}", mcp_actor_token("user-a"))
            );
            request.headers["x-openai-agent-assertion"].to_str()?
        };
        let claims: Value = serde_json::from_slice(
            &base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(proof.split('.').nth(2).unwrap())?,
        )?;
        let runtime = claims["runtime_agent_instance"].as_str().unwrap();
        assert!(matches!(runtime, "runtime-user-a" | "runtime-user-b"));
        if !assertion_only {
            assert_eq!(runtime, "runtime-user-a");
        }
        let proof_id = claims["id"].as_str().unwrap();
        if path.ends_with("-redirect") {
            assert!(
                proof_ids.contains(proof_id),
                "redirect preserves the request proof"
            );
        } else {
            assert!(proof_ids.insert(proof_id.to_owned()));
        }
        runtimes.insert(runtime.to_owned());
        if path == "/backend-api/ps/mcp"
            && let Ok(body) = request.body_json::<Value>()
            && body["method"] == "tools/call"
            && body["params"]["name"] == CALENDAR_EXTRACT_TEXT_TOOL_NAME
        {
            assert_eq!(
                body["params"]["arguments"]["file"]["file_id"],
                "file-runtime"
            );
            assert_eq!(assertion_only, uploaded_calls != 0);
            assert_eq!(
                runtime,
                if uploaded_calls < 2 {
                    "runtime-user-a"
                } else {
                    "runtime-user-b"
                }
            );
            uploaded_calls += 1;
        }
    }
    assert_eq!(runtimes.len(), 2);
    let rpc_calls: Vec<_> = requests
        .iter()
        .map(|request| {
            let body = request.body_json::<Value>().unwrap_or_default();
            (
                request.url.path(),
                body["method"].clone(),
                body["params"]["name"].clone(),
            )
        })
        .collect();
    assert_eq!(
        uploaded_calls, 3,
        "recorded RPC calls: {rpc_calls:?}; file control requests: {file_requests}"
    );
    assert_eq!(file_requests, 12);
    let redirected = other_origin.received_requests().await.unwrap();
    assert_eq!(redirected.len(), 3);
    for request in redirected {
        assert!(
            !request.headers.contains_key("authorization"),
            "cross-origin finalization must not receive authorization",
        );
        assert!(
            !request.headers.contains_key("x-openai-agent-assertion"),
            "cross-origin finalization must not receive the runtime assertion",
        );
    }
    other_origin.verify().await;
    server.verify().await;
    Ok(())
}

fn mcp_actor_token(user: &str) -> String {
    let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
        json!({
            "iss": "https://auth.openai.com/", "session_id": format!("login-{user}"),
            "https://api.openai.com/auth": {"user_id": user, "chatgpt_account_id": "account_id"},
        })
        .to_string(),
    );
    format!("header.{claims}.signature")
}

async fn exercise_mcp_uploads() -> Result<()> {
    use core_test_support::apps_test_server::apps_enabled_builder;
    let server = MockServer::start().await;
    let actor = |user| {
        CodexAuth::from_external_chatgpt_tokens(
            &mcp_actor_token(user),
            "account_id",
            /*chatgpt_plan_type*/ None,
        )
        .expect("valid test actor")
    };
    let mut test = apps_enabled_builder("https://chatgpt.com")
        .with_auth(actor("user-a"))
        .with_config(|config| {
            config.model_provider.base_url = Some("https://api.openai.com/v1".into());
            config.model_provider.env_http_headers = None;
            core_test_support::apps_test_server::configure_search_capable_model(config);
            config
                .features
                .enable(Feature::RuntimeAgentInstances)
                .expect("enable runtime auth");
        })
        .with_workspace_setup(|cwd, fs| async move {
            let report = core_test_support::test_codex::executor_path_uri(cwd.join("report.txt"))?;
            fs.write_file(
                &report,
                b"report".to_vec(),
                Default::default(),
                /*sandbox*/ None,
            )
            .await?;
            Ok(())
        })
        .build_with_auto_env(&server)
        .await?;
    test.submit_turn_with_environments(
        "Extract the report text with the app tool.",
        Some(vec![test.executor_environment().selection().clone()]),
    )
    .await?;
    // A second thread uses the same actor and MCP manager but must not inherit dual-header auth.
    let mut assertion_only = test.config.clone();
    assertion_only.runtime_auth_mode = RuntimeAuthMode::AssertionOnly;
    let assertion_thread = test
        .thread_manager
        .start_thread(StartThreadOptions::new(assertion_only))
        .await?;
    let thread_id = assertion_thread.thread_id;
    test.codex = assertion_thread.thread;
    test.submit_turn_with_environments(
        "Extract the report text with the app tool.",
        Some(vec![test.executor_environment().selection().clone()]),
    )
    .await?;
    let rollout = test.codex.rollout_path().context("saved thread")?;
    test.codex.submit(Op::Shutdown).await?;
    wait_for_event(&test.codex, |event| {
        matches!(event, EventMsg::ShutdownComplete)
    })
    .await;
    test.thread_manager.remove_thread(&thread_id).await;
    let context = test
        .thread_store
        .load_latest_model_context(codex_thread_store::LoadThreadHistoryParams {
            thread_id,
            include_archived: false,
        })
        .await?;
    let mut config = test.config.clone();
    config.runtime_auth_mode = RuntimeAuthMode::AssertionOnly;
    let auth = codex_core::test_support::auth_manager_from_auth_with_home(
        actor("user-b"),
        test.codex_home_path().to_path_buf(),
    );
    let resumed = test
        .thread_manager
        .resume_thread_with_history(
            config,
            InitialHistory::Resumed(ResumedHistory {
                history_revision: None,
                conversation_id: context.thread_id,
                history: Arc::new(context.items),
                rollout_path: Some(rollout),
            }),
            auth,
            /*parent_trace*/ None,
            ClientMcpExtensions::default(),
        )
        .await?;
    test.codex = resumed.thread;
    test.submit_turn_with_environments(
        "Extract the report text with the app tool.",
        Some(vec![test.executor_environment().selection().clone()]),
    )
    .await?;
    // Custom MCP hosts use their own authentication, without ambient OpenAI credentials.
    let external = MockServer::start().await;
    let _apps = core_test_support::apps_test_server::AppsTestServer::mount(&external).await?;
    let mut custom = test.config.clone();
    custom.chatgpt_base_url = external.uri();
    for mode in [RuntimeAuthMode::DualHeader, RuntimeAuthMode::AssertionOnly] {
        custom.runtime_auth_mode = mode;
        let apps =
            codex_core::connectors::list_accessible_connectors_from_mcp_tools_with_mcp_manager(
                &custom,
                /*force_refetch*/ true,
                test.thread_manager.environment_manager(),
                test.codex.mcp_manager(),
            )
            .await?;
        assert!(apps.codex_apps_ready);
        assert!(!apps.connectors.is_empty());
    }
    let requests = external
        .received_requests()
        .await
        .context("custom MCP destination should record requests")?;
    assert!(requests.iter().any(|request| {
        request
            .body_json::<Value>()
            .is_ok_and(|body| body["method"] == "tools/list")
    }));
    for request in requests {
        assert!(!request.headers.contains_key("authorization"));
        assert!(!request.headers.contains_key("x-openai-agent-assertion"));
    }
    Ok(())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn daybreak_requests_use_runtime_auth() -> Result<()> {
    use core_test_support::stdio_server_bin;
    skip_if_no_network!(Ok(()));
    let original = mcp_actor_token("user-a");
    if std::env::var(PROBE_SERVER).is_ok() {
        let actor = |token: &str| {
            CodexAuth::from_external_chatgpt_tokens(
                token,
                "account_id",
                /*chatgpt_plan_type*/ None,
            )
        };
        let home = Arc::new(tempfile::TempDir::new()?);
        let plugin = super::plugins::write_sample_plugin_manifest_and_config(&home);
        std::fs::write(
            plugin.join(".mcp.json"),
            serde_json::to_vec(&json!({
                "mcpServers":{"sample":{"command":stdio_server_bin()?,"cwd":plugin,
                    "environment_id":"local","default_tools_approval_mode":"approve",
                    "env":{"MCP_TEST_DAYBREAK_READ_ONLY":"true"}}}
            }))?,
        )?;
        let server = MockServer::start().await;
        let test = test_codex()
            .with_home(home)
            .with_auth(actor(&original)?)
            .with_config(|config| {
                config.chatgpt_base_url = "https://chatgpt.com".into();
                config
                    .features
                    .enable(Feature::RuntimeAgentInstances)
                    .unwrap();
                config.features.disable(Feature::Apps).unwrap();
            })
            .build_with_remote_and_local_env(&server)
            .await?;
        core_test_support::wait_for_mcp_server(&test.codex, "sample").await?;
        responses::mount_sse_sequence(
            &server,
            vec![
                responses::sse(vec![
                    responses::ev_tool_search_call(
                        "search",
                        &json!({"query":"get_codex_security_daybreak_access"}),
                    ),
                    responses::ev_completed("response-1"),
                ]),
                responses::sse(vec![
                    responses::ev_function_call_with_namespace(
                        "access",
                        "mcp__sample",
                        "get_codex_security_daybreak_access",
                        "{}",
                    ),
                    responses::ev_completed("response-2"),
                ]),
                responses::sse(vec![
                    responses::ev_assistant_message("done", "done"),
                    responses::ev_completed("response-3"),
                ]),
            ],
        )
        .await;
        test.codex
            .start_or_steer_turn(TurnInputRequest::user_input(vec![UserInput::Text {
                text: "Call the sample Daybreak access tool".into(),
                text_elements: Vec::new(),
            }]))
            .await?;
        let event = wait_for_event(&test.codex, |event| {
            matches!(event, EventMsg::McpToolCallEnd(_))
        })
        .await;
        let EventMsg::McpToolCallEnd(event) = event else {
            unreachable!()
        };
        assert!(
            event.result.is_ok(),
            "the authenticated tool call must succeed"
        );
        wait_for_event(&test.codex, |event| {
            matches!(event, EventMsg::TurnComplete(_))
        })
        .await;
        test.codex.shutdown_and_wait().await?;
        return Ok(());
    }
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/agent/register"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "runtime_agent_instance_id":"runtime-access", "agent_host_id":"host-a",
            "actor":{"kind":"chatgpt","user_id":"user-a","account_id":"account_id"},
        })))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/accounts/verified_access"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"programs":[{
            "program":"cyber", "state":"active", "grants":[{"level":"tac1","source":"individual"}]
        }]}))).expect(1).mount(&server).await;
    run_harness_through_proxy(
        &server,
        "suite::runtime_auth::daybreak_requests_use_runtime_auth",
        /*realtime_target*/ None,
    )
    .await?;
    let requests = server.received_requests().await.unwrap();
    let access: Vec<_> = requests
        .iter()
        .filter(|request| request.url.path() == "/accounts/verified_access")
        .collect();
    let mut proofs = BTreeSet::new();
    for request in access {
        assert_eq!(
            request.headers["authorization"],
            format!("Bearer {original}")
        );
        assert_eq!(request.headers["chatgpt-account-id"], "account_id");
        let proof = request.headers["x-openai-agent-assertion"].to_str()?;
        assert!(proofs.insert(proof.to_string()));
        let payload: Value = serde_json::from_slice(
            &base64::engine::general_purpose::URL_SAFE_NO_PAD
                .decode(proof.split('.').nth(2).unwrap())?,
        )?;
        assert_eq!(payload["runtime_agent_instance"], "runtime-access");
    }
    server.verify().await;
    Ok(())
}
