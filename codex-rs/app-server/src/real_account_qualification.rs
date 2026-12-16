//! Operator-invoked acceptance test using existing native ChatGPT logins.
//! No mock provider, credential import, account switch or quota fallback.
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, ensure};
use codex_arg0::Arg0DispatchPaths;
use codex_config::NoopThreadConfigLoader;
use codex_core::config::{Config, ConfigOverrides, ThreadStoreConfig};
use codex_core::{NewThread, StartThreadOptions, ThreadManager, TurnInputRequest};
use codex_exec_server::{EnvironmentManager, ExecServerRuntimeOptions};
use codex_login::{AuthManager, GatewayLoginControl};
use codex_model_provider::ProviderAuthContext;
use codex_models_manager::manager::ModelCatalogSettings;
use codex_protocol::config_types::SandboxMode;
use codex_protocol::protocol::{AskForApproval, EventMsg, SessionSource};
use codex_protocol::user_input::UserInput;

use crate::config_manager::ConfigManager;

async fn account(
    home: PathBuf,
    cwd: PathBuf,
    paths: Arg0DispatchPaths,
) -> Result<(ConfigManager, Config, Arc<AuthManager>)> {
    let loader = ConfigManager::new(
        home,
        Vec::new(),
        Default::default(),
        true,
        Default::default(),
        paths,
        Arc::new(NoopThreadConfigLoader),
    );
    let startup = loader
        .load_managed_startup_config(Some(cwd.clone()), None)
        .await?;
    let config = startup.config?;
    // Follow the ordinary App Server startup sequence. Managed requirements
    // are loaded before creating the final account owner.
    config.auth_config().validate()?;
    let auth = AuthManager::shared_from_config(&config, false).await?;
    GatewayLoginControl::for_runtime(&auth.runtime_config()).require_explicit_login();
    loader
        .update_managed_config_loader(auth.clone(), &config)
        .await;
    let mut config = loader
        .load_for_cwd(
            None,
            ConfigOverrides {
                approval_policy: Some(AskForApproval::Never),
                sandbox_mode: Some(SandboxMode::ReadOnly),
                ephemeral: Some(true),
                model_provider: Some("openai".to_owned()),
                ..Default::default()
            },
            Some(cwd),
        )
        .await?;
    ensure!(
        config.application_network_policy == auth.application_network_policy(),
        "account config and auth must share the native network policy"
    );
    ensure!(
        config.model_provider_id == "openai"
            && codex_model_provider::provider_uses_first_party_auth_path(&config.model_provider),
        "qualification requires first-party native authentication"
    );
    let cached = auth
        .auth_cached()
        .context("existing native login required")?;
    ensure!(cached.is_chatgpt_auth(), "ChatGPT login required");
    ensure!(
        config.permissions.permission_profile()
            == &codex_protocol::models::PermissionProfile::read_only(),
        "native requirements did not admit read-only qualification"
    );
    // The real account homes remain the credential and configuration sources.
    // Only these bounded test transcripts use non-persistent native storage.
    config.experimental_thread_store = ThreadStoreConfig::InMemory {
        id: "real-account-qualification".to_owned(),
    };
    Ok((loader, config, auth))
}

async fn actual_turn(root: &NewThread, marker: &str) -> Result<(Instant, Instant, i64)> {
    let submitted = root
        .thread
        .start_turn_if_idle(TurnInputRequest::user_input(vec![UserInput::Text {
            text: format!(
                "Return exactly {marker}. Do not call tools or modify files. This is a bounded account qualification."
            ),
            text_elements: Vec::new(),
        }]))
        .await?;
    ensure!(
        matches!(submitted, codex_core::StartIfIdleSubmission::Started { .. }),
        "native admission rejected the turn"
    );
    let mut usage = None;
    let mut started = None;
    loop {
        let event = root.thread.next_event().await?;
        match event.msg {
            EventMsg::TurnStarted(_) => {
                started = Some(Instant::now());
            }
            EventMsg::TokenCount(event) => {
                if let Some(info) = event.info {
                    usage = Some(info.total_token_usage.total_tokens);
                }
            }
            EventMsg::TurnComplete(event) => {
                ensure!(event.error.is_none(), "provider turn returned an error");
                ensure!(
                    event.last_agent_message.as_deref().map(str::trim) == Some(marker),
                    "unexpected real inference response"
                );
                return Ok((
                    started.context("native turn start event")?,
                    Instant::now(),
                    usage.context("provider usage event")?,
                ));
            }
            EventMsg::Error(_) | EventMsg::TurnAborted(_) => {
                anyhow::bail!("real account turn failed; no alternate-account retry")
            }
            _ => {}
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "requires explicit operator consent and two existing native logins"]
async fn two_real_accounts_one_native_runtime() -> Result<()> {
    let primary = PathBuf::from(
        std::env::var_os("CODEX_QUALIFY_PRIMARY_HOME").context("CODEX_QUALIFY_PRIMARY_HOME")?,
    )
    .canonicalize()?;
    let secondary = PathBuf::from(
        std::env::var_os("CODEX_QUALIFY_SECONDARY_HOME").context("CODEX_QUALIFY_SECONDARY_HOME")?,
    )
    .canonicalize()?;
    let cwd =
        PathBuf::from(std::env::var_os("CODEX_QUALIFY_PROJECT").context("CODEX_QUALIFY_PROJECT")?)
            .canonicalize()?;
    let binary =
        PathBuf::from(std::env::var_os("CODEX_QUALIFY_BINARY").context("CODEX_QUALIFY_BINARY")?)
            .canonicalize()?;
    ensure!(
        primary != secondary,
        "distinct native credential homes required"
    );
    let paths = Arg0DispatchPaths {
        codex_self_exe: Some(binary.clone()),
        codex_linux_sandbox_exe: Some(binary),
        ..Default::default()
    };
    let (_primary_loader, primary_config, primary_auth) =
        account(primary, cwd.clone(), paths.clone()).await?;
    let (_secondary_loader, secondary_config, secondary_auth) =
        account(secondary, cwd, paths).await?;
    let primary_identity = primary_auth.auth_cached().context("primary login")?;
    let secondary_identity = secondary_auth.auth_cached().context("secondary login")?;
    let a = primary_identity
        .get_chatgpt_user_id()
        .context("primary user identity")?;
    let b = secondary_identity
        .get_chatgpt_user_id()
        .context("secondary user identity")?;
    ensure!(
        a != b,
        "the two homes must identify different ChatGPT users"
    );
    ensure!(
        primary_config.application_network_policy != secondary_config.application_network_policy,
        "distinct native application policy controllers required"
    );

    let runtime_paths = ExecServerRuntimeOptions::from_optional_paths(
        primary_config.codex_self_exe.clone(),
        primary_config.codex_linux_sandbox_exe.clone(),
    )?;
    let environment = Arc::new(
        EnvironmentManager::from_codex_home(
            primary_config.codex_home.clone(),
            Some(runtime_paths),
            primary_config.http_client_factory(),
        )
        .await?,
    );
    let startup = codex_core::build_startup_models(
        &primary_config,
        primary_auth.clone(),
        codex_core::resolve_installation_id(&primary_config.codex_home).await?,
        Arc::new(ModelCatalogSettings::disk(
            primary_config.codex_home.to_path_buf(),
        )),
    );
    // This qualifies the native root and provider path, not the stock RPC
    // account selector or live policy-refresh fanout. Each root starts with
    // its own current managed config. No shared Guardian refresh is installed.
    let manager = ThreadManager::new(
        &primary_config,
        startup,
        codex_core::CodexAppsToolsCache::default(),
        SessionSource::Exec,
        environment,
        codex_extension_api::empty_extension_registry(),
        Arc::new(codex_home::CodexHomeUserInstructionsProvider::new(
            primary_config.codex_home.clone(),
        )),
        None,
        codex_core::passthrough_image_store(),
        codex_core::ThreadStoreBuilder::from_config(&primary_config, None).build(),
        None,
        None,
        None,
    );
    let first = manager
        .start_thread(StartThreadOptions::new(primary_config))
        .await?;
    let second = manager
        .start_thread_with_auth(
            StartThreadOptions::new(secondary_config),
            secondary_auth.clone(),
        )
        .await?;
    ensure!(first.thread_id != second.thread_id);
    for (root, expected) in [(&first, &primary_auth), (&second, &secondary_auth)] {
        let provider = root
            .thread
            .thread_extension_data()
            .get::<ProviderAuthContext>()
            .context("native thread provider context")?;
        ensure!(
            Arc::ptr_eq(&provider.credentials, expected),
            "incorrect native owner"
        );
    }

    let result = tokio::time::timeout(Duration::from_secs(90), async {
        tokio::join!(
            actual_turn(&first, "PRIMARY_NATIVE_OK"),
            actual_turn(&second, "SECONDARY_NATIVE_OK")
        )
    })
    .await;
    // Always close these test roots; never interrupt unrelated live threads.
    let cleanup = tokio::time::timeout(Duration::from_secs(15), async {
        tokio::join!(
            first.thread.shutdown_and_wait(),
            second.thread.shutdown_and_wait()
        )
    })
    .await;
    let (first_result, second_result) = result?;
    let (a_start, a_end, a_usage) = first_result?;
    let (b_start, b_end, b_usage) = second_result?;
    let (a_closed, b_closed) = cleanup?;
    a_closed?;
    b_closed?;
    ensure!(
        a_start < b_end && b_start < a_end,
        "real turns did not overlap"
    );
    // No identities or credential material appear in the receipt.
    ensure!(
        a_usage > 0 && b_usage > 0,
        "both turns must report actual token usage"
    );
    let receipt = serde_json::json!({
        "distinct_chatgpt_users": true,
        "distinct_policy_controllers": true,
        "same_native_thread_manager": true,
        "native_turns_overlap": true,
        "primary_tokens": a_usage,
        "secondary_tokens": b_usage,
        "primary_model": first.session_configured.model,
        "secondary_model": second.session_configured.model,
    });
    std::fs::write(
        std::env::var_os("CODEX_QUALIFY_RECEIPT").context("CODEX_QUALIFY_RECEIPT")?,
        serde_json::to_vec_pretty(&receipt)?,
    )?;
    Ok(())
}
