import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {once} from 'node:events';
import {createServer, request} from 'node:http';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SignJWT} from 'jose';
import {
  communicationsValidationEndpoint as path,
  createCommunicationsValidationHandler, createNativeCodexReadback,
} from './communications-validation.mjs';
import {sendPrivateBroker} from './host-dispatch.mjs';

const issuer = 'https://id.fixture.invalid';
const subject = 'member-fixture';
const threadIds = {
  atlas: '11111111-1111-4111-8111-111111111111',
  fedora: '22222222-2222-4222-8222-222222222222',
};
const envelope = (hostId, operation = 'validate') => ({
  issuer, subject, hostId, operation, inbox_id: 'sub_' + hostId,
  thread_id: threadIds[hostId], delivery_kind: 'native_codex',
});

async function listen(t, handler, ...args) {
  const server = createServer(async (req, res) => {
    if (!await handler(req, res)) {
      res.writeHead(404).end();
    }
  });
  server.listen(...args);
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return server;
}

function post(socketPath, value) {
  const body = JSON.stringify(value);
  return new Promise((resolve, reject) => {
    const req = request({socketPath, path, method: 'POST', headers: {
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
    }}, async res => {
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      resolve({status: res.statusCode, proof: JSON.parse(Buffer.concat(chunks))});
    });
    req.on('error', reject).end(body);
  });
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'comms-validate-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const {privateKey, publicKey} = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({type: 'spki', format: 'pem'});
  let grant = true, peerKey = publicPem, allowRoute = true, invalidateOnRead = false;
  let filterResponse = response => response;
  const reads = [], lookup = [];
  const records = Object.fromEntries(['atlas', 'fedora'].map(hostId => {
    const {operation, hostId: _, ...route} = envelope(hostId);
    return [route.inbox_id, {...route, member: 'Fixture owner', state: 'pending'}];
  }));
  const readback = hostId => createNativeCodexReadback({
    issuer, subject, hostId, isCurrent: () => true,
    communications: {async route({inbox_id}) {
      lookup.push([hostId, inbox_id]);
      if (!grant) throw Error('revoked Communications grant');
      return records[inbox_id];
    }},
    openCodexClient: async () => ({
      async read(threadId) {
        reads.push([hostId, threadId]);
        if (invalidateOnRead) grant = false;
        return {thread: threadIds[hostId] === threadId ? {id: threadId} : null};
      },
      async close() {},
    }),
  });
  const receiver = await listen(t, createCommunicationsValidationHandler({
    issuer, subject, hostId: 'fedora', peer: '127.0.0.1', isCurrent: () => true,
    readback: readback('fedora'), readPeerKey: () => peerKey,
  }), 0, '127.0.0.1');
  const port = receiver.address().port;
  const socket = join(dir, 'atlas.sock');
  await listen(t, createCommunicationsValidationHandler({
    issuer, subject, hostId: 'atlas', isCurrent: () => true, readback: readback('atlas'),
    readRoutes: () => allowRoute ? [{subject, hostId: 'fedora', address: '127.0.0.1', port}] : [],
    readSigningKey: () => privateKey,
    send: route => async frame => filterResponse(await sendPrivateBroker(route)(frame)),
  }), socket);
  return {socket, port, privateKey, reads, lookup, records,
    revoke: () => { grant = false; },
    revokeDuringRead: () => { invalidateOnRead = true; },
    withdrawRoute: () => { allowRoute = false; },
    withdrawPeerKey: () => { peerKey = null; },
    filterResponse: filter => { filterResponse = filter; },
  };
}

test('the owner Unix broker validates original pending destinations on their selected hosts', async t => {
  const f = await fixture(t);
  for (const host of ['atlas', 'fedora']) {
    const {operation, ...identity} = envelope(host);
    assert.deepEqual(await post(f.socket, envelope(host)), {
      status: 200, proof: {...identity, status: 'validated', state: 'pending', member: 'Fixture owner'},
    });
    assert.equal((await post(f.socket, envelope(host, 'authorise'))).proof.status, 'inbox_unavailable');
    f.records[identity.inbox_id].state = 'active';
    assert.deepEqual(await post(f.socket, envelope(host, 'authorise')), {
      status: 200, proof: {...identity, status: 'authorised', state: 'active', member: 'Fixture owner'},
    });
  }
  assert.deepEqual(f.reads, [
    ['atlas', threadIds.atlas], ['atlas', threadIds.atlas],
    ['fedora', threadIds.fedora], ['fedora', threadIds.fedora],
  ]);
});

test('wrong selection, issuer, subject, inbox and thread cannot produce a proof or wake', async t => {
  const f = await fixture(t);
  for (const patch of [
    {hostId: 'other'}, {issuer: 'https://other.invalid'}, {subject: 'other'},
    {thread_id: threadIds.atlas}, {inbox_id: 'sub_other'}, {delivery_kind: 'native_chatgpt'},
    {operation: 'deliver'}, {operation: 'receipt'},
  ]) {
    const result = await post(f.socket, {...envelope('fedora'), ...patch});
    assert.ok([400, 403].includes(result.status));
    assert.ok(!result.proof.thread_id);
  }
  assert.deepEqual(f.reads, []);
  f.records.sub_fedora.host_id = 'fedora';
  assert.equal((await post(f.socket, {...envelope('fedora'), hostId: 'atlas'})).status, 403);
  assert.deepEqual(f.reads, []);
  delete f.records.sub_fedora.host_id;
  assert.equal((await post(f.socket, {...envelope('fedora'), hostId: 'atlas'})).status, 403);
  assert.deepEqual(f.reads, [['atlas', threadIds.fedora]]);
  f.withdrawRoute();
  assert.equal((await post(f.socket, envelope('fedora'))).status, 403);
});

test('peer route verifies signed scope and permits neither ordinary resource tokens nor unsigned calls', async t => {
  const f = await fixture(t);
  const transport = sendPrivateBroker({address: '127.0.0.1', port: f.port});
  const send = (body, headers = {}) => transport({request: {path, method: 'POST', body, headers: {
    'content-type': 'application/jwt', 'content-length': Buffer.byteLength(body), ...headers,
  }}, timeoutMs: 5000, maxResponseBytes: 2048});
  const signed = ({aud = 'fedora', iss = 'urn:realtasia:codex:member-validation', sub = subject,
    request = envelope('fedora'), exp = '30s', key = f.privateKey} = {}) =>
    new SignJWT({request}).setProtectedHeader({alg: 'EdDSA', typ: 'codex-communications-validation+jwt'})
      .setIssuer(iss).setAudience('urn:realtasia:codex:communications-validation:' + aud)
      .setSubject(sub).setIssuedAt().setExpirationTime(exp).sign(key);
  assert.equal((await send('{}', {authorization: 'Bearer original-token'})).statusCode, 403);
  for (const fields of [
    {aud: 'atlas'}, {iss: 'https://id.fixture.invalid'}, {sub: 'another-member'},
    {request: envelope('atlas')}, {exp: '1h'}, {exp: '0s'},
    {key: generateKeyPairSync('ed25519').privateKey},
  ]) assert.equal((await send(await signed(fields))).statusCode, 403);
  assert.deepEqual(f.lookup, []);
  f.withdrawPeerKey();
  assert.equal((await send(await signed())).statusCode, 403);
});

test('a revoked owner-native grant prevents a successful proof, including withdrawal during native read', async t => {
  const f = await fixture(t);
  f.revokeDuringRead();
  assert.equal((await post(f.socket, envelope('fedora'))).status, 503);
  assert.deepEqual(f.reads, [['fedora', threadIds.fedora]]);
  f.revoke();
  assert.equal((await post(f.socket, envelope('atlas'))).status, 503);
  assert.equal(f.reads.length, 1);
});

test('the receiving native connection must return the entire canonical original binding', async t => {
  const f = await fixture(t);
  const original = f.records.sub_fedora;
  for (const patch of [
    {issuer: 'https://other.invalid'}, {subject: 'another-owner'}, {inbox_id: 'sub_other'},
    {thread_id: threadIds.atlas}, {delivery_kind: 'native_chatgpt'}, {host_id: 'atlas'},
  ]) {
    f.records.sub_fedora = {...original, ...patch};
    assert.equal((await post(f.socket, envelope('fedora'))).status, 403);
  }
  f.records.sub_fedora = {...original, state: 'retired'};
  assert.equal((await post(f.socket, envelope('fedora'))).proof.status, 'inbox_unavailable');
  assert.deepEqual(f.reads, []);
});

test('the Atlas broker checks the entire receiver proof and rechecks placement after the peer answers', async t => {
  const f = await fixture(t);
  f.filterResponse(response => ({
    ...response, body: JSON.stringify({...JSON.parse(response.body), hostId: 'atlas'}),
  }));
  assert.equal((await post(f.socket, envelope('fedora'))).status, 503);
  f.filterResponse(response => {
    f.withdrawRoute();
    return response;
  });
  assert.equal((await post(f.socket, envelope('fedora'))).status, 403);
});
