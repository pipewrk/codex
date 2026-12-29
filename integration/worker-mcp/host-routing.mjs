// Pure host selection contract. Infrastructure identity, connection
// identity, and the authenticated member subject are separate values. This module
// chooses a route; an injected transport remains responsible for execution.
import {isIP} from 'node:net';
const bounded = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\x00-\x20\x7f]/.test(value);
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const deny = reason => Object.freeze({ allowed: false, reason });

export function tailnetConnectionRef(address, port) {
  if (typeof address !== 'string' || isIP(address) !== 4) return null;
  const [first, second] = address.split('.').map(Number);
  if (first !== 100 || second < 64 || second > 127 ||
      !Number.isSafeInteger(port) || port < 1024 || port > 65535) return null;
  return `tailnet:${address}:${port}`;
}

export function isRemoteConnectionRef(value) {
  if (Number.isSafeInteger(value)) return value > 0;
  if (typeof value !== 'string') return false;
  const [, address, port] = value.split(':');
  return value === tailnetConnectionRef(address, Number(port));
}

function connectionRef(value) {
  return value === null || isRemoteConnectionRef(value);
}

/** Validate and freeze an explicit host/member routing registry. */
export function createHostRegistry({ hosts, members }) {
  if (!Array.isArray(hosts) || hosts.length === 0 || hosts.length > 64 || !Array.isArray(members) || members.length > 128)
    throw new Error('Invalid host registry');
  const hostIds = new Set();
  const normalizedHosts = hosts.map(host => {
    if (!exact(host, ['hostId', 'online']) || !bounded(host.hostId) || typeof host.online !== 'boolean' || hostIds.has(host.hostId))
      throw new Error('Invalid or duplicate infrastructure host');
    hostIds.add(host.hostId);
    return Object.freeze({ hostId: host.hostId, online: host.online });
  });
  const memberNames = new Set();
  const normalizedMembers = members.map(member => {
    if (!exact(member, ['memberId', 'routes']) || !bounded(member.memberId) || memberNames.has(member.memberId) ||
        !Array.isArray(member.routes) || member.routes.length === 0 || member.routes.length > hosts.length)
      throw new Error('Invalid or duplicate member routing');
    memberNames.add(member.memberId);
    const routedHosts = new Set();
    const routes = member.routes.map(route => {
      if (!exact(route, ['hostId', 'connectionRef']) || !hostIds.has(route.hostId) || !connectionRef(route.connectionRef) || routedHosts.has(route.hostId))
        throw new Error('Invalid or duplicate member host route');
      routedHosts.add(route.hostId);
      return Object.freeze({ hostId: route.hostId, connectionRef: route.connectionRef });
    });
    return Object.freeze({ memberId: member.memberId, routes: Object.freeze(routes) });
  });
  return Object.freeze({ hosts: Object.freeze(normalizedHosts), members: Object.freeze(normalizedMembers) });
}

/** Resolve one pinned route; omitted host selection retains Atlas compatibility. */
export function resolveHostRoute(registry, { memberId, hostId } = {}) {
  if (!registry || !Array.isArray(registry.hosts) || !Array.isArray(registry.members) || !bounded(memberId)) return deny('invalid_request');
  const selectedHostId = hostId === undefined ? 'atlas' : hostId;
  if (!bounded(selectedHostId)) return deny('invalid_host_id');
  const hosts = registry.hosts.filter(host => host.hostId === selectedHostId);
  if (hosts.length === 0) return deny('unknown_host');
  if (hosts.length !== 1) return deny('ambiguous_host');
  const members = registry.members.filter(member => member.memberId === memberId);
  if (members.length === 0) return deny('unknown_member');
  if (members.length !== 1) return deny('ambiguous_member');
  const routes = members[0].routes.filter(route => route.hostId === selectedHostId);
  if (routes.length === 0) return deny('member_host_not_mapped');
  if (routes.length !== 1) return deny('ambiguous_member_host');
  if (!hosts[0].online) return deny('host_offline');
  return Object.freeze({ allowed: true, route: Object.freeze({ memberId, hostId: selectedHostId, connectionRef: routes[0].connectionRef }) });
}

/** Retain the selected infrastructure and connection in an operation receipt. */
export function retainHostRouteReceipt(receipt, route) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt) || !route?.allowed ||
      !exact(route.route, ['memberId', 'hostId', 'connectionRef']) || !bounded(route.route.memberId) ||
      !bounded(route.route.hostId) || !connectionRef(route.route.connectionRef))
    throw new Error('Invalid retained host route');
  if (receipt.hostRoute && (receipt.hostRoute.memberId !== route.route.memberId || receipt.hostRoute.hostId !== route.route.hostId || receipt.hostRoute.connectionRef !== route.route.connectionRef))
    throw new Error('Host route is already pinned');
  return Object.freeze({ ...receipt, hostRoute: Object.freeze({ ...route.route }) });
}

/** Invoke only the selected route. Offline or failed routes are never switched. */
export async function dispatchHostRoute(registry, request, transport) {
  const resolved = resolveHostRoute(registry, request);
  if (!resolved.allowed) return resolved;
  if (typeof transport !== 'function') throw new Error('Host transport must be injected');
  try {
    return Object.freeze({ allowed: true, route: resolved.route, value: await transport(resolved.route) });
  } catch {
    return Object.freeze({ allowed: false, reason: 'host_unavailable', route: resolved.route });
  }
}
