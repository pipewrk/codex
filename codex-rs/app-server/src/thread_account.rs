//! Account context for native thread admission.
//!
//! A host resolves an account before loading its effective configuration.
//! This is an internal runtime binding, not a client-supplied credential
//! selector, assignment grant, or replacement for transport authorisation.
use std::sync::Arc;

use codex_core::{NewThread, StartThreadOptions, ThreadManager};
use codex_login::AuthManager;
use codex_protocol::error::{CodexErr, Result as CodexResult};

use crate::config_manager::ConfigManager;

#[derive(Clone)]
pub(crate) struct ThreadAccountContext {
    config_manager: ConfigManager,
    auth_manager: Arc<AuthManager>,
}

impl ThreadAccountContext {
    pub(crate) fn new(config_manager: ConfigManager, auth_manager: Arc<AuthManager>) -> Self {
        Self {
            config_manager,
            auth_manager,
        }
    }

    pub(crate) fn config_manager(&self) -> &ConfigManager {
        &self.config_manager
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
        if options.config.codex_home.as_path() != self.config_manager.codex_home() {
            return Err(CodexErr::InvalidRequest(
                "thread configuration belongs to a different account context".to_owned(),
            ));
        }
        // Core checks that the selected policy controller matches the owner.
        Box::pin(manager.start_thread_with_auth(options, Arc::clone(&self.auth_manager))).await
    }
}
