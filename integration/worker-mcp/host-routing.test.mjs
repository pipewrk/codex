import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostRegistry, dispatchHostRoute, resolveHostRoute, retainHostRouteReceipt } from './host-routing.mjs';

const registry = () => createHostRegistry({
  hosts: [{ hostId: 'atlas', online: true }, { hostId: 'fedora', online: true }],
  members: [
    { memberId: 'jasonnathan', routes: [{ hostId: 'atlas', connectionRef: 1 }, { hostId: 'fedora', connectionRef: 4 }] },
    { memberId: 'jasonjn', routes: [{ hostId: 'fedora', connectionRef: 5 }] },
  ],
});

test('validates stable infrastructure IDs separately from Termix connection references', () => {
  const value = registry();
  assert.deepEqual(resolveHostRoute(value, { memberId: 'jasonnathan', hostId: 'fedora' }), {
    allowed: true, route: { memberId: 'jasonnathan', hostId: 'fedora', connectionRef: 4 },
  });
  assert.throws(() => createHostRegistry({ hosts: [{ hostId: 'atlas', online: true }, { hostId: 'atlas', online: true }], members: [] }), /duplicate infrastructure host/);
  assert.throws(() => createHostRegistry({ hosts: [{ hostId: 'atlas', online: true }], members: [{ memberId: 'x', routes: [{ hostId: 'atlas', connectionRef: 'profile-x' }] }] }), /member host route/);
  assert.throws(() => createHostRegistry({ hosts: [{ hostId: 'atlas', online: true }], members: [{ memberId: 'x', routes: [{ hostId: 'unknown', connectionRef: 1 }] }] }), /member host route/);
});

test('omitted host selection defaults to Atlas for backward compatibility', () => {
  assert.deepEqual(resolveHostRoute(registry(), { memberId: 'jasonnathan' }), {
    allowed: true, route: { memberId: 'jasonnathan', hostId: 'atlas', connectionRef: 1 },
  });
});

test('unknown, ambiguous and unmapped selections fail closed', () => {
  assert.deepEqual(resolveHostRoute(registry(), { memberId: 'jasonnathan', hostId: 'oci' }), { allowed: false, reason: 'unknown_host' });
  const duplicate = { hosts: [{ hostId: 'atlas', online: true }, { hostId: 'atlas', online: true }], members: [{ memberId: 'jasonnathan', routes: [{ hostId: 'atlas', connectionRef: 1 }] }] };
  assert.deepEqual(resolveHostRoute(duplicate, { memberId: 'jasonnathan', hostId: 'atlas' }), { allowed: false, reason: 'ambiguous_host' });
  assert.deepEqual(resolveHostRoute(registry(), { memberId: 'jasonjn', hostId: 'atlas' }), { allowed: false, reason: 'member_host_not_mapped' });
});

test('member-local identities map independently and receipts pin host and connection', () => {
  const value = registry();
  const atlas = resolveHostRoute(value, { memberId: 'jasonnathan' });
  const fedora = resolveHostRoute(value, { memberId: 'jasonjn', hostId: 'fedora' });
  const receipt = retainHostRouteReceipt({ requestId: 'request-1' }, fedora);
  assert.deepEqual(receipt.hostRoute, { memberId: 'jasonjn', hostId: 'fedora', connectionRef: 5 });
  assert.throws(() => retainHostRouteReceipt(receipt, atlas), /already pinned/);
  assert.equal(Object.isFrozen(receipt.hostRoute), true);
});

test('offline or failed selected host never switches to another host', async () => {
  let calls = 0;
  const offline = createHostRegistry({ hosts: [{ hostId: 'atlas', online: true }, { hostId: 'fedora', online: false }], members: [{ memberId: 'm', routes: [{ hostId: 'atlas', connectionRef: 1 }, { hostId: 'fedora', connectionRef: 2 }] }] });
  assert.deepEqual(await dispatchHostRoute(offline, { memberId: 'm', hostId: 'fedora' }, async () => { calls++; }), { allowed: false, reason: 'host_offline' });
  assert.equal(calls, 0);
  const result = await dispatchHostRoute(registry(), { memberId: 'jasonnathan', hostId: 'fedora' }, async route => { calls++; assert.equal(route.hostId, 'fedora'); throw Error('unavailable'); });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'host_unavailable');
  assert.equal(result.route.hostId, 'fedora');
  assert.equal(calls, 1);
});
