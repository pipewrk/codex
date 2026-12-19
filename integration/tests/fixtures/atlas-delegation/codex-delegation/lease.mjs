// Host-side assignment delegation. The resolver is an authenticated Termix
// authority adapter; it is not supplied by the model or the RPC caller.
// No OpenAI login, account switching or credential routing happens here.
import {randomUUID} from 'node:crypto';
import {isAbsolute,normalize} from 'node:path';
const workspaceRoots=e=>e.runtimeWorkspaceRoots??[e.cwd];
const validRoots=e=>Array.isArray(workspaceRoots(e))&&workspaceRoots(e).length>0&&workspaceRoots(e).length<=128&&workspaceRoots(e).includes(e.cwd)&&new Set(workspaceRoots(e)).size===workspaceRoots(e).length&&workspaceRoots(e).every(p=>typeof p==='string'&&isAbsolute(p)&&normalize(p)===p&&p!=='/');

const identifier = v => typeof v === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(v);
const fields = ['leaseId', 'assignmentId', 'threadId', 'actor', 'project', 'operation'];
const equalBinding = (a, b) => fields.every(k => a[k] === b[k]);

export function createExecutionDelegation({resolveApprovedLease, provision, stop, rpc, now = Date.now}) {
  const active = new Map();
  const consumed = new Set(); // Synthetic single-process ledger; native authority owns durable consumption.
  async function approved(binding) {
    if (!fields.every(k => identifier(binding?.[k]))) throw new Error('invalid assignment binding');
    const grant = await resolveApprovedLease(binding.leaseId);
    if (!grant || !equalBinding(binding, grant) || grant.status !== 'approved' ||
        !identifier(grant.approvedBy) || !Number.isSafeInteger(grant.expiresAt) ||
        grant.expiresAt <= now() || grant.operation !== 'fixture.read') {
      throw new Error('no matching active fixture authority');
    }
    return grant;
  }
  async function revoke(leaseId) {
    const item = active.get(leaseId);
    if (!item) return false;
    // The executor is the enforcement boundary. Removing UI selection alone
    // cannot revoke existing processes or the executor transport.
    item.revoked = true;
    if (item.stopping) return item.stopping;
    const stopping = Promise.resolve(item.provisioning).catch(() => {}).then(() => item.executor ? stop(item.executor) : undefined).then(() => {
      active.delete(leaseId); return true;
    }).catch(error => { item.stopping = undefined; throw error; });
    item.stopping = stopping;
    return stopping;
  }
  async function acquire(binding) {
    const grant = await approved(binding);
    if (active.has(binding.leaseId) || consumed.has(binding.leaseId)) throw new Error('lease already in use or consumed');
    // Reserve before awaiting provisioning to avoid concurrent duplicate grants.
    const item = {binding: Object.freeze({...binding}), revoked: false, executor: undefined};
    active.set(binding.leaseId, item);
    consumed.add(binding.leaseId);
    item.provisioning = Promise.resolve().then(() => provision({grant, environmentId: 'delegation-' + randomUUID()})).then(executor => { item.executor = executor; return executor; });
    try {
      await item.provisioning;
      await approved(binding);
      if (item.revoked) throw new Error('lease revoked');
      const e = item.executor;
      // This candidate is deliberately restricted to locally provisioned test
      // executors; no external URL or arbitrary credential can be injected.
      if (!/^delegation-[a-f0-9-]{36}$/.test(e?.environmentId) ||
          !/^ws:\/\/127\.0\.0\.1:[0-9]+(?:\/[^?#]*)?$/.test(e?.url) ||
          typeof e.token !== 'string' || e.token.length < 32 ||
          typeof e.cwd !== 'string' || !e.cwd.startsWith('/') || !validRoots(e)) throw new Error('invalid fixture executor');
      await rpc('environment/add', {environmentId:e.environmentId,execServerUrl:e.url,
        authBearerToken:e.token,connectTimeoutMs:2000});
      await approved(binding);
      if (item.revoked) throw new Error('lease revoked');
      return {environmentId:e.environmentId,cwd:e.cwd,runtimeWorkspaceRoots:[...workspaceRoots(e)],expiresAt:grant.expiresAt};
    } catch (error) {
      await revoke(binding.leaseId);
      throw error;
    }
  }
  async function select(binding) {
    const item = active.get(binding.leaseId);
    if (!item || item.revoked || !equalBinding(binding,item.binding)) throw new Error('lease not attached to assignment');
    try { await approved(binding); }
    catch (error) { await revoke(binding.leaseId); throw error; }
    if (item.revoked) throw new Error('lease revoked');
    const e = item.executor;
    return {environmentId:e.environmentId,cwd:e.cwd,runtimeWorkspaceRoots:[...workspaceRoots(e)]};
  }
  async function sweep() {
    for (const [id,item] of active) {
      try { await approved(item.binding); }
      catch { await revoke(id); }
    }
  }
  return Object.freeze({acquire,select,revoke,sweep});
}
