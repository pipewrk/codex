//! Operator-invoked acceptance test using existing native ChatGPT logins.
//! No mock provider, credential import, account switch or quota fallback.
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, ensure};
use codex_arg0::Arg0DispatchPaths;
use codex_config::NoopThreadConfigLoader;
use codex_core::config::{Config, ConfigOverrides, ThreadStoreConfig};
use codex_core::{ForkSnapshot, NewThread, StartThreadOptions, ThreadManager, TurnInputRequest};
use codex_exec_server::{EnvironmentManager, ExecServerRuntimeOptions};
use codex_login::{AuthManager, GatewayLoginControl};
use codex_model_provider::ProviderAuthContext;
use codex_models_manager::manager::ModelCatalogSettings;
use codex_protocol::config_types::SandboxMode;
use codex_protocol::mcp::ClientMcpExtensions;
use codex_protocol::protocol::{AskForApproval, EventMsg, SessionSource, ThreadHistoryMode};
use codex_protocol::user_input::UserInput;

use crate::config_manager::ConfigManager;
use crate::thread_account::{ThreadAccountContext, ThreadAccountRegistry};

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
                ephemeral: Some(false),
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
    // The native records live only in this process's memory, permitting a
    // real-account unload/resume/fork without writing into production history.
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
    let (primary_loader, primary_config, primary_auth) =
        account(primary, cwd.clone(), paths.clone()).await?;
    let (secondary_loader, secondary_config, secondary_auth) =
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
    // Native managed policy sources are bound before sharing the manager.
    // This still does not expose the stock RPC account selector.
    let primary_context = ThreadAccountContext::new(primary_loader.clone(), primary_auth.clone());
    let secondary_context =
        ThreadAccountContext::new(secondary_loader.clone(), secondary_auth.clone());
    let mut enrolled = ThreadAccountRegistry::default();
    enrolled.enrol("primary".to_owned(), primary_context.clone())?;
    enrolled.enrol("secondary".to_owned(), secondary_context.clone())?;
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
    )
    .with_guardian_policy_loader(Arc::new(primary_loader));
    let manager = enrolled.install_guardian_domains(manager)?;
    let options = |config| StartThreadOptions {
        history_mode: Some(ThreadHistoryMode::Legacy),
        ..StartThreadOptions::new(config)
    };
    let first = enrolled.resolve("primary")?
        .start_root(&manager, options(primary_config.clone()))
        .await?;
    // Exercise the same root dispatch used by App Server, with an admitted
    // secondary context supplied by this trusted operator qualification.
    ensure!(
        secondary_context
            .start_root(&manager, options(primary_config.clone()))
            .await
            .is_err(),
        "secondary context must not accept primary configuration"
    );
    let second = enrolled.resolve("secondary")?
        .start_root(&manager, options(secondary_config.clone()))
        .await?;
    ensure!(first.thread_id != second.thread_id);
    let check_owner = |root: &NewThread, expected: &Arc<AuthManager>| -> Result<()> {
        let provider = root
            .thread
            .thread_extension_data()
            .get::<ProviderAuthContext>()
            .context("native thread provider context")?;
        ensure!(
            Arc::ptr_eq(&provider.credentials, expected),
            "incorrect native owner"
        );
        Ok(())
    };
    let result = tokio::time::timeout(Duration::from_secs(120), async {
        check_owner(&first, &primary_auth)?;
        check_owner(&second, &secondary_auth)?;
        let (a, b) = tokio::try_join!(
            actual_turn(&first, "PRIMARY_NATIVE_OK"),
            actual_turn(&second, "SECONDARY_NATIVE_OK")
        )?;
        ensure!(a.0 < b.1 && b.0 < a.1, "real turns did not overlap");
        ensure!(
            a.2 > 0 && b.2 > 0,
            "both turns must report actual token usage"
        );
        second.thread.ensure_rollout_materialized().await;
        second.thread.flush_rollout().await?;
        let (fork_options, _) = manager.fork_options_from_parent(second.thread_id).await?;
        let admitted = [primary_context.clone(), secondary_context.clone()];
        let owner =
            ThreadAccountContext::resolve_stored_owner(&manager, second.thread_id, &admitted)
                .await?;
        let fork = owner
            .fork_legacy_root(
                &manager,
                ForkSnapshot::Interrupted,
                fork_options,
                second.thread_id,
            )
            .await?;
        check_owner(&fork, &secondary_auth)?;
        let (_, _, fork_usage) = actual_turn(&fork, "SECONDARY_FORK_OK").await?;
        ensure!(fork_usage > 0, "fork did not report token usage");
        second.thread.shutdown_and_wait().await?;
        manager.remove_thread(&second.thread_id).await;
        ensure!(
            manager
                .resume_account_bound_thread(
                    primary_config.clone(),
                    second.thread_id,
                    primary_context.admission()?,
                    None,
                    ClientMcpExtensions::default(),
                )
                .await
                .is_err(),
            "wrong-account resume must fail before inference"
        );
        ensure!(
            ThreadAccountContext::resolve_stored_owner(&manager, second.thread_id, &admitted[..1],)
                .await
                .is_err(),
            "missing admitted account must not fall back"
        );
        let ambiguous = [secondary_context.clone(), secondary_context.clone()];
        ensure!(
            ThreadAccountContext::resolve_stored_owner(&manager, second.thread_id, &ambiguous,)
                .await
                .is_err(),
            "ambiguous account context must not be selected"
        );
        let owner =
            ThreadAccountContext::resolve_stored_owner(&manager, second.thread_id, &admitted)
                .await?;
        ensure!(
            owner
                .resume_root(
                    &manager,
                    primary_config.clone(),
                    second.thread_id,
                    None,
                    ClientMcpExtensions::default(),
                )
                .await
                .is_err(),
            "wrong account configuration must be rejected"
        );
        let resumed = owner
            .resume_root(
                &manager,
                secondary_config.clone(),
                second.thread_id,
                None,
                ClientMcpExtensions::default(),
            )
            .await?;
        ensure!(
            resumed.thread_id == second.thread_id,
            "resume changed native thread identity"
        );
        check_owner(&resumed, &secondary_auth)?;
        let (_, _, resume_usage) = actual_turn(&resumed, "SECONDARY_RESUME_OK").await?;
        ensure!(resume_usage > 0, "resumed turn did not report token usage");
        Ok::<_, anyhow::Error>(serde_json::json!({
            "distinct_chatgpt_users": true,
            "distinct_policy_controllers": true,
            "same_native_thread_manager": true,
            "native_turns_overlap": true,
            "primary_tokens": a.2,
            "secondary_tokens": b.2,
            "primary_model": first.session_configured.model,
            "secondary_model": second.session_configured.model,
            "secondary_fork_completed": true,
            "secondary_fork_reported_tokens": fork_usage,
            "secondary_unloaded_resume_completed": true,
            "secondary_resume_reported_tokens": resume_usage,
            "wrong_account_resume_denied": true,
            "stored_owner_resolution": true,
            "missing_and_ambiguous_owner_denied": true,
            "history_store": "native_in_memory",
        }))
    })
    .await;
    // This manager belongs exclusively to the acceptance test, not the live daemon.
    let cleanup = manager
        .shutdown_all_threads_bounded(Duration::from_secs(15))
        .await;
    ensure!(
        cleanup.submit_failed.is_empty() && cleanup.timed_out.is_empty(),
        "qualification thread cleanup failed"
    );
    let receipt = result??;
    std::fs::write(
        std::env::var_os("CODEX_QUALIFY_RECEIPT").context("CODEX_QUALIFY_RECEIPT")?,
        serde_json::to_vec_pretty(&receipt)?,
    )?;
    Ok(())
}
