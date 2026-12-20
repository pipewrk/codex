import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostBrokerTools } from './host-transport.mjs';
import { createHostPins } from './host-dispatch.mjs';
import { createWorkerMcpHttp } from './http.mjs';
import { createPocketIdAuthenticator } from './pocket-id-auth.mjs';
import { parseIdentityPolicy } from './identity-policy.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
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
  const token = await new SignJWT({ client_id: policy.clients[0], scope: policy.scopes.join(' ') })
    .setProtectedHeader({ alg: 'RS256', typ: 'at+jwt' })
    .setIssuer(issuer).setAudience([resource, issuer]).setSubject(route.memberId)
    .setIssuedAt().setExpirationTime('5m').setJti(randomUUID()).sign(privateKey);
  const authenticate = createPocketIdAuthenticator({
    policy, keys: publicKey, isCurrent: () => true,
    fetcher: async (url, options) => {
      assert.equal(url.href, new URL('/api/oidc/userinfo', issuer).href);
      assert.match(options.headers.authorization, /^Bearer /);
      const checked = options.headers.authorization.slice(7);
      assert.equal(checked, token);
      return new Response(JSON.stringify({ sub: route.memberId, groups: [policy.requiredGroup] }), { status: 200 });
    },
  });
  const invoked = [];
  const receiver = createWorkerMcpHttp({
    resource, issuer, scopes: policy.scopes, authenticate,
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
  const send = ({ route: selected, request, timeoutMs, maxResponseBytes }) => {
    assert.deepEqual(selected, route);
    return new Promise((resolve, reject) => {
      const req = httpRequest({ hostname: '127.0.0.1', port, path: request.path, method: request.method, headers: request.headers }, res => {
        const chunks = []; let size = 0;
        res.on('data', chunk => { size += chunk.length; if (size > maxResponseBytes) res.destroy(Error('response too large')); else chunks.push(chunk); });
        res.on('error', reject);
        res.on('end', () => resolve({ statusCode: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.setTimeout(timeoutMs, () => req.destroy(Error('receiver timeout')));
      req.on('error', reject);
      req.end(request.body);
    });
  };
  const tools = createHostBrokerTools({ route, bearerToken: token, send });
  const result = await tools.callTool(null, { name: 'member_projects', arguments: {} });
  assert.equal(result.structuredContent.subject, route.memberId);
  assert.deepEqual(invoked, ['member_projects']);
  const denied = createHostBrokerTools({ route, bearerToken: 'invalid-original', send });
  assert.equal((await denied.callTool(null, { name: 'member_projects', arguments: {} })).structuredContent.status, 'host_transport_unavailable');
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
