import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostBrokerTools } from './host-transport.mjs';
import { createHostPins, parseHostRoutes, sendPrivateBroker } from './host-dispatch.mjs';
import { createWorkerMcpHttp } from './http.mjs';
import { createPocketIdAuthenticator } from './pocket-id-auth.mjs';
import { parseIdentityPolicy } from './identity-policy.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';

const issuer = 'https://id.realtasia.sg';
const route = Object.freeze({ memberId: 'member-subject', hostId: 'fedora', connectionRef: 5 });

test('fixed host transport reaches the real MCP HTTP receiver and its bearer verifier', async t => {
  const resource = 'https://codex.fixture.invalid/mcp';
  const policy = parseIdentityPolicy(JSON.stringify({
    schemaVersion: 1, issuer, resource, permission: 'urn:fixture:codex:workers',
    requiredGroup: 'fixture-codex-workers', clients: ['https://client.fixture.invalid/client.json'],
    members: [{ username: 'jasonjn', uid: 1001, subject: route.memberId }],
  }));
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const issue = subject => new SignJWT({ client_id: policy.clients[0], scope: policy.scopes.join(' ') })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer(issuer).setAudience([resource, issuer]).setSubject(subject)
    .setIssuedAt().setExpirationTime('5m').setJti(randomUUID()).sign(privateKey);
  const token = await issue(route.memberId);
  const foreign = await issue('another-member');
  const verify = createPocketIdAuthenticator({
    policy, keys: publicKey, isCurrent: () => true,
    fetcher: async (url, options) => {
      assert.equal(url.href, new URL('/api/oidc/userinfo', issuer).href);
      assert.match(options.headers.authorization, /^Bearer /);
      const checked = options.headers.authorization.slice(7);
      assert.ok(checked === token || checked === foreign);
      return Response.json({ sub: checked === token ? route.memberId : 'another-member', groups: [policy.requiredGroup] });
    },
  });
  const invoked = [];
  const receiver = createWorkerMcpHttp({
    resource, issuer, scopes: policy.scopes,
    authenticate: async (bearer, context) => {
      const caller = await verify(bearer, context);
      return caller?.subject === route.memberId ? caller : null;
    },
    tools: {
      listTools: async () => ({ tools: [{ name: 'member_projects', inputSchema: { type: 'object', properties: {} } }] }),
      callTool: async (_caller, params) => {
        invoked.push(params.name);
        return { structuredContent: { status: 'accepted', subject: route.memberId } };
      },
    },
    maxRequestBytes: 1024,
  });
  receiver.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => receiver.once('listening', resolve).once('error', reject));
  t.after(() => new Promise((resolve, reject) => receiver.close(error => error ? reject(error) : resolve())));
  const { port } = receiver.address();
  const [peer] = parseHostRoutes(JSON.stringify({ schemaVersion: 1, routes: [
    { subject: route.memberId, hostId: route.hostId, address: '100.99.59.98', port: 18847 },
  ] }), policy);
  const selectedRoute = { ...route, connectionRef: peer.connectionRef };
  const send = sendPrivateBroker({ address: '127.0.0.1', port });
  const tools = createHostBrokerTools({ route: selectedRoute, bearerToken: token, send });
  const result = await tools.callTool(null, { name: 'member_projects', arguments: {} });
  assert.equal(result.structuredContent.subject, route.memberId);
  assert.deepEqual(invoked, ['member_projects']);
  for (const bearerToken of ['invalid-original', foreign]) {
    const denied = createHostBrokerTools({ route: selectedRoute, bearerToken, send });
    assert.equal((await denied.callTool(null, { name: 'member_projects', arguments: {} })).structuredContent.status, 'host_transport_unavailable');
  }
  const anonymous = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST' });
  assert.equal(anonymous.status, 401);
  assert.deepEqual(invoked, ['member_projects']);
});

test('host route pins survive ingress restart and reject changed destination', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'codex-host-pin-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const caller = { issuer, subject: route.memberId };
  const requestId = randomUUID();
  let pins = createHostPins(join(directory, 'pins.sqlite'));
  assert.equal(pins.claim(caller, requestId, { hostId: route.hostId, connectionRef: route.connectionRef }), true);
  pins.close();
  pins = createHostPins(join(directory, 'pins.sqlite'));
  t.after(() => pins.close());
  assert.deepEqual(pins.read(caller, requestId), { hostId: 'fedora', connectionRef: '5' });
  assert.equal(pins.claim(caller, requestId, { hostId: 'atlas', connectionRef: 1 }), false);
});
