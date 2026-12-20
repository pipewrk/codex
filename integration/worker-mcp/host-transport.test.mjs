import test from 'node:test';
import assert from 'node:assert/strict';
import { createHostBrokerTools } from './host-transport.mjs';

const route = Object.freeze({ memberId: 'jasonjn', hostId: 'fedora', connectionRef: 5 });
const token = 'original-user-token';
const reply = request => ({ statusCode: 200, body: JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(request.body).id, result: { tools: [] } }) });

test('sends bounded MCP HTTP framing over the injected fixed route with original bearer', async () => {
  const calls = [];
  const broker = createHostBrokerTools({ route, bearerToken: token, timeoutMs: 4321, send: async arg => { calls.push(arg); return reply(arg.request); } });
  assert.deepEqual(await broker.listTools(), { tools: [] });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].route, route);
  assert.equal(calls[0].timeoutMs, 4321);
  assert.equal(calls[0].request.method, 'POST');
  assert.equal(calls[0].request.path, '/mcp');
  assert.equal(calls[0].request.headers.authorization, `Bearer ${token}`);
  assert.equal(calls[0].request.headers['content-length'], String(Buffer.byteLength(calls[0].request.body)));
  assert.deepEqual(JSON.parse(calls[0].request.body), { jsonrpc: '2.0', id: JSON.parse(calls[0].request.body).id, method: 'tools/list', params: {} });
});

test('supports native callTool shape without changing the pinned recipient', async () => {
  let called;
  const broker = createHostBrokerTools({ route, bearerToken: token, send: async arg => { called = arg; return reply(arg.request); } });
  await broker.callTool({ subject: 'ignored-by-transport' }, { name: 'member_projects', arguments: {} });
  assert.equal(called.route.memberId, 'jasonjn');
  assert.equal(JSON.parse(called.request.body).method, 'tools/call');
  assert.deepEqual(JSON.parse(called.request.body).params, { name: 'member_projects', arguments: {} });
});

test('reports actionable transport failures and never retries uncertain calls', async () => {
  let calls = 0;
  const broker = createHostBrokerTools({ route, bearerToken: token, send: async () => { calls++; throw Error('link down'); } });
  const result = await broker.callTool(null, { name: 'member_commission', arguments: { requestId: 'request-1' } });
  assert.equal(calls, 1);
  assert.equal(result.structuredContent.status, 'host_transport_unavailable');
  assert.equal(result.structuredContent.retry, 'reconcile_before_resubmitting');
  assert.equal(result.isError, true);
});

test('bounds input/output and rejects malformed, mismatched or unauthenticated responses', async () => {
  let calls = 0;
  const oversized = createHostBrokerTools({ route, bearerToken: token, maxRequestBytes: 32, send: async () => { calls++; } });
  assert.equal((await oversized.callTool(null, { name: 'big', arguments: { value: 'x'.repeat(100) } })).structuredContent.status, 'host_transport_unavailable');
  assert.equal(calls, 0);
  const malformed = createHostBrokerTools({ route, bearerToken: token, send: async () => ({ statusCode: 200, body: '{' }) });
  assert.equal((await malformed.listTools()).structuredContent.status, 'host_transport_unavailable');
  const mismatch = createHostBrokerTools({ route, bearerToken: token, send: async arg => ({ ...reply(arg.request), body: JSON.stringify({ jsonrpc: '2.0', id: 'other', result: {} }) }) });
  assert.equal((await mismatch.listTools()).structuredContent.status, 'host_transport_unavailable');
  const largeResponse = createHostBrokerTools({ route, bearerToken: token, maxResponseBytes: 8, send: async arg => reply(arg.request) });
  assert.equal((await largeResponse.listTools()).structuredContent.status, 'host_transport_unavailable');
});

test('requires a valid route, original bearer and bounded transport configuration', () => {
  assert.throws(() => createHostBrokerTools({ route: { ...route, memberId: '' }, bearerToken: token, send: async () => {} }), /fixed host route/);
  assert.throws(() => createHostBrokerTools({ route, bearerToken: '', send: async () => {} }), /bearer/);
  assert.throws(() => createHostBrokerTools({ route, bearerToken: token, send: async () => {}, timeoutMs: 0 }), /bounds/);
});
