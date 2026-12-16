//! Keeps thread membership and Guardian publication atomic under one registry lock.
//! Refresh pauses registration during policy loading. Policy loads and session
//! updates happen outside the lock.

use crate::CodexThread;
use crate::ConfigRefreshOutcome;
use crate::config::Config;
use codex_config::CloudConfigBundleBinding;
use codex_config::CloudConfigBundleBindingStatus;
use codex_config::GuardianPolicySnapshot;
use codex_login::AuthOwner;
use codex_protocol::ThreadId;
use futures::future::BoxFuture;
use futures::future::join_all;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;
use tokio::sync::RwLockMappedWriteGuard;
use tokio::sync::RwLockReadGuard;
use tokio::sync::RwLockWriteGuard;
use tokio::sync::watch;
use tracing::warn;

type LiveThreads = HashMap<ThreadId, Arc<CodexThread>>;

/// Reads the current managed Guardian requirements using the host's config authority.
pub trait GuardianPolicyLoader: Send + Sync {
    fn load_guardian_policy_snapshot(
        &self,
        revision: u64,
    ) -> BoxFuture<'_, std::io::Result<GuardianPolicySnapshot>>;
}

#[derive(Default)]
pub(crate) struct ThreadRegistry {
    pub(crate) state: RwLock<ThreadRegistryState>,
}

/// Internal publication domain allocated by the trusted host. Zero is the
/// existing default runtime. It is not an RPC selector or persisted identity.
#[derive(Clone, Copy, Debug, Default, Eq, Hash, PartialEq)]
pub(super) struct GuardianDomainId(pub(super) usize);

#[derive(Default)]
pub(crate) struct ThreadRegistryState {
    pub(crate) threads: LiveThreads,
    guardian_domains: HashMap<GuardianDomainId, GuardianPublication>,
}

#[derive(Default)]
struct GuardianPublication {
    last_guardian_revision: u64,
    pub(super) published_guardian_revision: u64,
    guardian_refresh: Option<watch::Receiver<()>>,
}

impl GuardianPublication {
    fn reserve_guardian_policy_revision(&mut self) -> std::io::Result<u64> {
        self.last_guardian_revision = self
            .last_guardian_revision
            .checked_add(1)
            .ok_or_else(|| std::io::Error::other("Guardian observation revisions exhausted"))?;
        Ok(self.last_guardian_revision)
    }

    pub(super) fn pending_guardian_refresh(&self) -> Option<watch::Receiver<()>> {
        self.guardian_refresh
            .as_ref()
            .filter(|confirmation| confirmation.has_changed().is_ok())
            .cloned()
    }
}

impl ThreadRegistryState {
    fn publication(&mut self, domain: GuardianDomainId) -> &mut GuardianPublication {
        self.guardian_domains.entry(domain).or_default()
    }

    pub(super) fn published_guardian_revision(&self, domain: GuardianDomainId) -> u64 {
        self.guardian_domains
            .get(&domain)
            .map_or(0, |state| state.published_guardian_revision)
    }

    pub(super) fn pending_guardian_refresh(
        &self,
        domain: GuardianDomainId,
    ) -> Option<watch::Receiver<()>> {
        self.guardian_domains
            .get(&domain)
            .and_then(GuardianPublication::pending_guardian_refresh)
    }
}

fn check_owner(owner: Option<&AuthOwner>) -> std::io::Result<()> {
    if owner.is_some_and(|owner| !owner.is_current()) {
        return Err(std::io::Error::other("Guardian account owner changed"));
    }
    Ok(())
}

impl ThreadRegistry {
    /// Release capacity while removal is still exclusive. A replacement can
    /// register under the same ID as soon as the caller drops the write lock.
    pub(super) fn remove(threads: &mut LiveThreads, id: &ThreadId) -> Option<Arc<CodexThread>> {
        threads.remove(id).inspect(|thread| {
            let services = &thread.session.services;
            services.local_agent_runtime.forget_v2_residency(*id);
            services.mcp_runtime.revoke_ema();
        })
    }

    pub(crate) async fn read(&self) -> RwLockReadGuard<'_, LiveThreads> {
        RwLockReadGuard::map(self.state.read().await, |state| &state.threads)
    }

    pub(crate) async fn write(&self) -> RwLockMappedWriteGuard<'_, LiveThreads> {
        RwLockWriteGuard::map(self.state.write().await, |state| &mut state.threads)
    }

    pub(super) async fn reserve_guardian_policy_revision(
        &self,
        domain: GuardianDomainId,
    ) -> std::io::Result<u64> {
        self.state
            .write()
            .await
            .publication(domain)
            .reserve_guardian_policy_revision()
    }

    pub(super) async fn prepare_startup_guardian_policy(
        &self,
        config: &mut Config,
        domain: GuardianDomainId,
        loader: Option<&dyn GuardianPolicyLoader>,
        owner: Option<&AuthOwner>,
    ) -> std::io::Result<()> {
        check_owner(owner)?;
        let stale_binding = config.guardian_policy_revision != 0
            && config
                .config_layer_stack
                .guardian_policy_binding()
                .is_some_and(|binding| {
                    binding.read().status != CloudConfigBundleBindingStatus::Current
                });
        let refresh_crossed_load = self.state.read().await.published_guardian_revision(domain)
            > config.guardian_policy_revision;
        let untracked = config.guardian_policy_revision == 0 && loader.is_some();
        if untracked || stale_binding || refresh_crossed_load {
            let snapshot = self
                .load_startup_guardian_policy(domain, loader, owner)
                .await?;
            config.apply_guardian_policy(&snapshot)?;
        }
        Ok(())
    }

    pub(super) async fn load_startup_guardian_policy(
        &self,
        domain: GuardianDomainId,
        loader: Option<&dyn GuardianPolicyLoader>,
        owner: Option<&AuthOwner>,
    ) -> std::io::Result<GuardianPolicySnapshot> {
        check_owner(owner)?;
        let unavailable = || std::io::Error::other("Guardian policy source changed");
        let loader = loader.ok_or_else(unavailable)?;
        let revision = self.reserve_guardian_policy_revision(domain).await?;
        let snapshot = loader.load_guardian_policy_snapshot(revision).await?;
        check_owner(owner)?;
        if snapshot
            .binding
            .as_ref()
            .is_some_and(|binding| binding.read().status != CloudConfigBundleBindingStatus::Current)
        {
            return Err(unavailable());
        }
        Ok(snapshot)
    }

    pub(super) async fn refresh_guardian_policy(
        &self,
        domain: GuardianDomainId,
        loader: &dyn GuardianPolicyLoader,
        owner: Option<&AuthOwner>,
    ) -> std::io::Result<()> {
        check_owner(owner)?;
        // Pause registration before reading. Dropping the sender releases waiters.
        let (registration_pause, revision) = loop {
            let mut wait = {
                let mut state = self.state.write().await;
                if let Some(wait) = state.pending_guardian_refresh(domain) {
                    wait
                } else {
                    let publication = state.publication(domain);
                    let revision = publication.reserve_guardian_policy_revision()?;
                    let (sender, receiver) = watch::channel(());
                    publication.guardian_refresh = Some(receiver);
                    break (sender, revision);
                }
            };
            let _ = wait.changed().await;
        };
        check_owner(owner)?;
        let mut snapshot = loader.load_guardian_policy_snapshot(revision).await?;
        let pending = {
            let mut state = self.state.write().await;
            check_owner(owner)?;
            let binding = snapshot
                .binding
                .as_ref()
                .map(CloudConfigBundleBinding::read);
            if binding
                .as_ref()
                .is_some_and(|guard| guard.status != CloudConfigBundleBindingStatus::Current)
            {
                return Err(std::io::Error::other(
                    "Guardian policy source changed before publication",
                ));
            }
            // A startup may have reserved a revision while the refresh was reading.
            let publication = state.publication(domain);
            snapshot.revision = publication.reserve_guardian_policy_revision()?;
            publication.published_guardian_revision = snapshot.revision;
            state
                .threads
                .values()
                .filter(|thread| {
                    !thread.session_source.is_internal()
                        && thread
                            .thread_extension_data()
                            .get::<GuardianDomainId>()
                            .map_or(GuardianDomainId::default(), |id| *id)
                            == domain
                })
                .cloned()
                .collect::<Vec<_>>()
        };
        drop(registration_pause);
        // Complete updates after registry publication even if the refresh caller is cancelled.
        let owner = owner.cloned();
        let update = tokio::spawn(async move {
            let snapshot = &snapshot;
            let owner = &owner;
            let rejections = join_all(pending.into_iter().map(|thread| async move {
                let rejected = check_owner(owner.as_ref()).is_err()
                    || thread.refresh_guardian_policy(snapshot).await == ConfigRefreshOutcome::Rejected;
                if rejected {
                    warn!(thread_id = %thread.session.thread_id(), "Guardian policy refresh rejected for thread");
                }
                rejected
            }))
            .await;
            if rejections.into_iter().any(|rejected| rejected) {
                return Err(std::io::Error::other(
                    "Guardian policy refresh rejected by one or more live threads",
                ));
            }
            Ok(())
        });
        update.await?
    }
}
