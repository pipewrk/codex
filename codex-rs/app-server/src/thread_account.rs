//! Account context for native thread admission.
//!
//! A host resolves an account before loading its effective configuration.
//! This is an internal runtime binding, not a client-supplied credential
//! selector, assignment grant, or replacement for transport authorisation.
use std::sync::Arc;

use codex_core::config::Config;
use codex_core::{AccountAdmission, ForkSnapshot, NewThread, StartThreadOptions, ThreadManager};
use codex_login::AuthManager;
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
}

impl ThreadAccountContext {
    pub(crate) fn new(config_manager: ConfigManager, auth_manager: Arc<AuthManager>) -> Self {
        let admission = AccountAdmission::capture(Arc::clone(&auth_manager)).ok();
        Self {
            config_manager,
            auth_manager,
            admission,
        }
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
        if Arc::ptr_eq(&manager.auth_manager(), &self.auth_manager) {
            return Box::pin(manager.start_thread(options)).await;
        }
        self.verify_config(&options.config)?;
        // Core checks that the selected policy controller matches the owner.
        Box::pin(manager.start_thread_with_admission(options, self.admission()?)).await
    }
}
