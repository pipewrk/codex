//! Account context for native thread admission.
//!
//! A host resolves an account before loading its effective configuration.
//! This is an internal runtime binding, not a client-supplied credential
//! selector, assignment grant, or replacement for transport authorisation.
use std::collections::BTreeMap;
use std::sync::Arc;

use codex_core::config::Config;
use codex_core::{AccountAdmission, ForkSnapshot, NewThread, StartThreadOptions, ThreadManager};
use codex_login::AuthManager;
use codex_model_provider_info::ModelProviderInfo;
use codex_protocol::ThreadId;
use codex_protocol::error::{CodexErr, Result as CodexResult};
use codex_protocol::mcp::ClientMcpExtensions;
use codex_protocol::protocol::W3cTraceContext;
use codex_thread_store::ReadThreadParams;

use crate::config_manager::ConfigManager;

#[derive(Clone)]
pub(crate) struct ThreadAccountContext {
    config_manager: ConfigManager,
    auth_manager: Arc<AuthManager>,
    admission: Option<AccountAdmission>,
    ordinary_usage_source: Option<(String, ModelProviderInfo)>,
}

/// Trusted host enrolment. An alias is bound to one native owner and policy
/// source; it is not a client credential selector. The registry does not pool
/// personal subscription allowances or reassign denied or existing work.
#[derive(Default)]
pub(crate) struct ThreadAccountRegistry {
    accounts: BTreeMap<String, EnrolledAccount>,
}

struct EnrolledAccount {
    identity: (String, String),
    context: ThreadAccountContext,
}

impl ThreadAccountRegistry {
    pub(crate) fn enrol(
        &mut self,
        alias: String,
        context: ThreadAccountContext,
    ) -> CodexResult<()> {
        let identity = context.identity()?;
        if alias.is_empty()
            || alias.len() > 128
            || self.accounts.contains_key(&alias)
            || self.accounts.values().any(|existing| {
                existing.context.config_manager.codex_home() == context.config_manager.codex_home()
                    || existing.identity == identity
            })
        {
            return Err(CodexErr::InvalidRequest(
                "duplicate or invalid native account enrolment".to_owned(),
            ));
        }
        self.accounts.insert(alias, EnrolledAccount { identity, context });
        Ok(())
    }

    /// The caller is the trusted host resolving an already authorised assignment.
    /// No implicit default, quota fallback, or client-supplied home path.
    pub(crate) fn resolve(&self, assigned_alias: &str) -> CodexResult<&ThreadAccountContext> {
        let enrolled = self.accounts.get(assigned_alias).ok_or_else(|| {
            CodexErr::InvalidRequest("assignment account is not enrolled".to_owned())
        })?;
        if enrolled.context.identity()? != enrolled.identity {
            return Err(CodexErr::InvalidRequest("enrolled account owner changed".to_owned()));
        }
        Ok(&enrolled.context)
    }

    pub(crate) fn install_guardian_domains(
        &self,
        mut manager: ThreadManager,
    ) -> CodexResult<ThreadManager> {
        for alias in self.accounts.keys() {
            let context = self.resolve(alias)?;
            let admission = context.admission()?;
            if !Arc::ptr_eq(&manager.auth_manager(), &context.auth_manager) {
                manager = manager.with_account_guardian_policy_loader(
                    admission,
                    Arc::new(context.config_manager.clone()),
                )?;
            }
        }
        Ok(manager)
    }
}

impl ThreadAccountContext {
    pub(crate) fn new(config_manager: ConfigManager, auth_manager: Arc<AuthManager>) -> Self {
        let admission = AccountAdmission::capture(Arc::clone(&auth_manager)).ok();
        Self {
            config_manager,
            auth_manager,
            admission,
            ordinary_usage_source: None,
        }
    }

    /// Use the owner retained before the native entitlement read. This is
    /// created only by the server's account processor, never by RPC input.
    pub(crate) fn for_ordinary_worker(
        config_manager: ConfigManager,
        auth_manager: Arc<AuthManager>,
        admission: AccountAdmission,
        chatgpt_base_url: String,
        provider: ModelProviderInfo,
    ) -> CodexResult<Self> {
        let current = AccountAdmission::capture(Arc::clone(&auth_manager))?;
        if !admission.same_owner(&current) {
            return Err(CodexErr::InvalidRequest(
                "worker account changed during admission".to_owned(),
            ));
        }
        Ok(Self {
            config_manager,
            auth_manager,
            admission: Some(admission),
            ordinary_usage_source: Some((chatgpt_base_url, provider)),
        })
    }

    pub(crate) async fn verify_ordinary_worker_thread(
        &self,
        thread: &codex_core::CodexThread,
    ) -> CodexResult<()> {
        self.verify_config(thread.config().await.as_ref())?;
        let admission = self.admission()?;
        let retained = thread.thread_extension_data().get::<AccountAdmission>();
        if retained
            .as_ref()
            .is_none_or(|owner| !admission.same_owner(owner))
        {
            return Err(CodexErr::InvalidRequest(
                "thread does not retain the admitted worker account".to_owned(),
            ));
        }
        Ok(())
    }

    pub(crate) fn admission(&self) -> CodexResult<AccountAdmission> {
        self.admission
            .as_ref()
            .filter(|admission| admission.is_current())
            .cloned()
            .ok_or_else(|| {
                CodexErr::InvalidRequest("account admission is unavailable or stale".to_owned())
            })
    }

    fn identity(&self) -> CodexResult<(String, String)> {
        self.admission()?;
        let auth = self
            .auth_manager
            .auth_cached()
            .filter(|auth| auth.is_chatgpt_auth())
            .ok_or_else(|| {
                CodexErr::InvalidRequest("native ChatGPT identity unavailable".to_owned())
            })?;
        match (auth.get_chatgpt_user_id(), auth.get_account_id()) {
            (Some(user), Some(account)) if !user.is_empty() && !account.is_empty() => {
                Ok((user, account))
            }
            _ => Err(CodexErr::InvalidRequest("incomplete native account identity".to_owned())),
        }
    }

    pub(crate) fn config_manager(&self) -> &ConfigManager {
        &self.config_manager
    }

    /// Resolve an unloaded thread among contexts the trusted host has already
    /// admitted for this caller. This does not establish permission to read
    /// the thread. No default-account fallback, login switch or path selection.
    pub(crate) async fn resolve_stored_owner<'a>(
        manager: &ThreadManager,
        thread_id: ThreadId,
        admitted: &'a [Self],
    ) -> CodexResult<&'a Self> {
        let stored = manager
            .thread_store()
            .read_thread(ReadThreadParams {
                thread_id,
                include_archived: false,
                include_history: false,
            })
            .await
            .map_err(|_| {
                CodexErr::InvalidRequest("account-bound thread metadata unavailable".to_owned())
            })?;
        let (Some(user), Some(account)) = (
            stored.creator_user_id.as_deref(),
            stored.creator_account_id.as_deref(),
        ) else {
            return Err(CodexErr::InvalidRequest(
                "thread has no account binding".to_owned(),
            ));
        };
        let mut matches = admitted.iter().filter(|context| {
            context.admission().is_ok()
                && context.auth_manager.auth_cached().is_some_and(|auth| {
                    auth.is_chatgpt_auth()
                        && auth.get_chatgpt_user_id().as_deref() == Some(user)
                        && auth.get_account_id().as_deref() == Some(account)
                })
        });
        let owner = matches.next().ok_or_else(|| {
            CodexErr::InvalidRequest("the thread's original account is not admitted".to_owned())
        })?;
        if matches.next().is_some() {
            return Err(CodexErr::InvalidRequest(
                "ambiguous admitted account context".to_owned(),
            ));
        }
        owner.admission()?;
        Ok(owner)
    }

    fn verify_config(&self, config: &Config) -> CodexResult<()> {
        if let Some((base_url, provider)) = &self.ordinary_usage_source
            && (config.chatgpt_base_url != *base_url
                || config.model_provider != *provider
                || config.model_provider_id != "openai"
                || !config.model_provider.supports_codex_backend_routes()
                || !codex_model_provider::provider_uses_first_party_auth_path(
                    &config.model_provider,
                ))
        {
            return Err(CodexErr::InvalidRequest(
                "worker provider differs from the admitted native usage source".to_owned(),
            ));
        }
        if config.codex_home.as_path() != self.config_manager.codex_home() {
            return Err(CodexErr::InvalidRequest(
                "thread configuration belongs to a different account context".to_owned(),
            ));
        }
        if config.application_network_policy != self.auth_manager.application_network_policy() {
            return Err(CodexErr::InvalidRequest(
                "thread configuration and account policy do not match".to_owned(),
            ));
        }
        Ok(())
    }

    pub(crate) async fn resume_root(
        &self,
        manager: &ThreadManager,
        config: Config,
        thread_id: ThreadId,
        parent_trace: Option<W3cTraceContext>,
        client_mcp_extensions: ClientMcpExtensions,
    ) -> CodexResult<NewThread> {
        self.verify_config(&config)?;
        Box::pin(manager.resume_account_bound_thread(
            config,
            thread_id,
            self.admission()?,
            parent_trace,
            client_mcp_extensions,
        ))
        .await
    }

    pub(crate) async fn fork_legacy_root(
        &self,
        manager: &ThreadManager,
        snapshot: ForkSnapshot,
        options: StartThreadOptions,
        source_thread_id: ThreadId,
    ) -> CodexResult<NewThread> {
        self.verify_config(&options.config)?;
        Box::pin(manager.fork_account_bound_thread(
            snapshot,
            options,
            source_thread_id,
            self.admission()?,
        ))
        .await
    }

    /// Retain ordinary root semantics for the runtime's existing owner.
    /// Other owners must take the explicit native root-authentication path.
    pub(crate) async fn start_root(
        &self,
        manager: &ThreadManager,
        options: StartThreadOptions,
    ) -> CodexResult<NewThread> {
        if self.ordinary_usage_source.is_none()
            && Arc::ptr_eq(&manager.auth_manager(), &self.auth_manager)
        {
            return Box::pin(manager.start_thread(options)).await;
        }
        self.verify_config(&options.config)?;
        // Core checks that the selected policy controller matches the owner.
        Box::pin(manager.start_thread_with_admission(options, self.admission()?)).await
    }
}

#[cfg(test)]
mod registry_tests {
    use super::*;
    use base64::Engine;
    use codex_login::CodexAuth;
    use std::path::PathBuf;

    fn fixture(home: &str, user: &str, workspace: &str) -> ThreadAccountContext {
        let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
            serde_json::json!({"https://api.openai.com/auth": {"chatgpt_user_id": user}}).to_string()
        );
        let auth = CodexAuth::from_external_chatgpt_tokens(&format!("e30.{claims}.sig"), workspace, None).unwrap();
        let home = PathBuf::from(home);
        let loader = ConfigManager::new(home.clone(), Vec::new(), Default::default(), true, Default::default(), Default::default(), Arc::new(codex_config::NoopThreadConfigLoader));
        ThreadAccountContext::new(loader, AuthManager::from_auth_for_testing_with_home(auth, home))
    }

    #[test]
    fn native_account_registry_preserves_explicit_ownership() {
        let mut registry = ThreadAccountRegistry::default();
        let a = fixture("/fixture/primary", "user-a", "workspace-a");
        let b = fixture("/fixture/secondary", "user-b", "workspace-b");
        let c = fixture("/fixture/third", "user-c", "workspace-c");
        registry.enrol("a".into(), a.clone()).unwrap();
        registry.enrol("b".into(), b.clone()).unwrap();
        registry.enrol("c".into(), c.clone()).unwrap();
        assert!(registry.resolve("b").unwrap().admission().unwrap().same_owner(&b.admission().unwrap()));
        assert!(registry.resolve("c").unwrap().admission().unwrap().same_owner(&c.admission().unwrap()));
        assert!(registry.resolve("missing").is_err());
        assert!(registry.enrol("a".into(), c.clone()).is_err());
        assert!(registry.enrol("duplicate-user-workspace".into(), fixture("/fixture/copy", "user-b", "workspace-b")).is_err());
        assert!(registry.enrol("duplicate-home".into(), fixture("/fixture/secondary", "user-d", "workspace-d")).is_err());
        assert!(registry.enrol("".into(), fixture("/fixture/other", "user-d", "workspace-d")).is_err());
        assert!(registry.resolve("a").unwrap().admission().unwrap().same_owner(&a.admission().unwrap()));
    }
}
