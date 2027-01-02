import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMemberChat, memberChatNames} from './member-chat.mjs';
import {openReceiptStore} from './chatgpt/receipts.mjs';
import {NativeChatError} from './chatgpt/rpc.mjs';
import {ensureDesktopRuntime, desktopUnit} from './chatgpt/runtime.mjs';

const threadId = '11111111-1111-4111-8111-111111111111';
const input = {threadId, operationId: 'correlated-native-message', message: 'A neutral owner-authorised message.'};
const owner = {subject: 'jason-subject'};
const call = (tools, name, args = input, caller = owner) => tools.callTool(caller, {name, arguments: args});
async function fixture(t, subject = owner.subject) {
  const directory = await mkdtemp(join(tmpdir(), 'codex-member-chat-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  const calls = [];
  const openStore = () => openReceiptStore(join(directory, 'native-chat.sqlite'));
  const options = {
    subject, directory, receiptStoreFactory: openStore,
    ensureRuntime: async () => { calls.push(['runtime', subject]); },
    openClient: async ({assertCurrent}) => ({
      async read(id, options) {
        assertCurrent(); calls.push(['read', subject, id, options]);
        return {thread: {id, kind: 'chatgpt', title: 'Fixture chat'}};
      },
      async send(message) {
        assertCurrent(); calls.push(['send', subject, message]);
        const store = openStore();
        try {
          store.reserve(message);
          const receipt = {status: 'submitted', operationId: message.operationId, threadId: message.threadId, recipientReceipt: 'unverified'};
          store.submitted(message.operationId, receipt);
          return receipt;
        } finally { store.close(); }
      },
      async close() { calls.push(['closed', subject]); }
    })
  };
  return {options, calls, openStore, tools: createMemberChat(options)};
}

test('only the authenticated owner can discover or invoke native chat tools', async t => {
  const f = await fixture(t);
  assert.deepEqual(new Set((await f.tools.listTools(owner)).tools.map(t => t.name)), memberChatNames);
  for (const caller of [{subject: 'chris-subject'}, {...owner, runner: true}, null]) {
    assert.deepEqual(await f.tools.listTools(caller), {tools: []});
    assert.equal((await call(f.tools, 'member_chat_send', input, caller)).structuredContent.status, 'not_authorised');
  }
  assert.deepEqual(f.calls, []);
});

test('exact addressing rejects account, host, socket and extra-field substitution before native access', async t => {
  const f = await fixture(t);
  for (const extra of [{subject: 'chris-subject'}, {hostId: 'fedora'}, {controlSocket: '/other.sock'}, {home: '/home/chris'}]) {
    const r = await call(f.tools, 'member_chat_send', {...input, ...extra});
    assert.equal(r.structuredContent.status, 'invalid_request');
  }
  for (const args of [null, [], {...input, threadId: 'Quip'}, {...input, operationId: ''}]) {
    assert.equal((await call(f.tools, 'member_chat_send', args)).structuredContent.status, 'invalid_request');
  }
  assert.deepEqual(f.calls, []);
});

test('member send retains an exact receipt and replay survives a fresh broker with no desktop', async t => {
  const f = await fixture(t);
  const first = await call(f.tools, 'member_chat_send');
  assert.equal(first.isError, false);
  assert.equal(first.structuredContent.recipientReceipt, 'unverified');
  assert.equal(f.calls.filter(c => c[0] === 'send').length, 1);
  const offline = createMemberChat({...f.options,
    ensureRuntime: async () => { throw Error('must not start a desktop'); },
    openClient: async () => { throw Error('must not connect'); }
  });
  assert.deepEqual((await call(offline, 'member_chat_send')).structuredContent, {...first.structuredContent, duplicate: true});
  assert.equal((await call(offline, 'member_chat_send', {...input, message: 'Changed'})).structuredContent.status, 'operation_conflict');
  const retained = await call(offline, 'member_chat_receipt', {operationId: input.operationId});
  assert.equal(retained.structuredContent.receipt.state, 'submitted');
  assert.equal(f.calls.filter(c => c[0] === 'send').length, 1);
});

test('a durable pending send survives process loss and cannot invoke the desktop again', async t => {
  const f = await fixture(t);
  const store = f.openStore();
  store.reserve({threadId, prompt: input.message, operationId: input.operationId});
  store.close();
  const r = await call(f.tools, 'member_chat_send');
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent.status, 'send_outcome_unknown');
  assert.deepEqual(f.calls, []);
});

test('independent member brokers retain separate operation IDs and cannot read each other receipts', async t => {
  const jason = await fixture(t), chris = await fixture(t, 'chris-subject');
  await call(jason.tools, 'member_chat_send');
  assert.equal((await call(chris.tools, 'member_chat_receipt', {operationId: input.operationId}, {subject: 'chris-subject'})).structuredContent.status, 'not_found');
  assert.equal((await call(jason.tools, 'member_chat_receipt', {operationId: input.operationId}, {subject: 'chris-subject'})).structuredContent.status, 'not_authorised');
  await call(chris.tools, 'member_chat_send', input, {subject: 'chris-subject'});
  assert.deepEqual(jason.calls.filter(c => c[0] === 'send').map(c => c[1]), ['jason-subject']);
  assert.deepEqual(chris.calls.filter(c => c[0] === 'send').map(c => c[1]), ['chris-subject']);
});

test('policy withdrawal during native readiness prevents connection and submission', async t => {
  const f = await fixture(t);
  let current = true;
  const tools = createMemberChat({...f.options, isCurrent: () => current,
    ensureRuntime: async () => { current = false; }
  });
  assert.equal((await call(tools, 'member_chat_send')).structuredContent.status, 'not_authorised');
  assert.deepEqual(f.calls, []);
});

test('readback remains exact and does not reveal results after policy withdrawal', async t => {
  const f = await fixture(t);
  const good = await call(f.tools, 'member_chat_read', {threadId, includeTurns: true, turnLimit: 2});
  assert.equal(good.structuredContent.thread.id, threadId);
  assert.deepEqual(f.calls.find(c => c[0] === 'read').slice(2), [threadId, {includeTurns: true, turnLimit: 2}]);
  let current = true, closed = false;
  const tools = createMemberChat({...f.options, isCurrent: () => current,
    openClient: async () => ({read: async () => { current = false; return {private: 'do not disclose'}; }, close: async () => { closed = true; }})
  });
  const denied = await call(tools, 'member_chat_read', {threadId});
  assert.equal(denied.structuredContent.status, 'not_authorised');
  assert.equal(JSON.stringify(denied).includes('do not disclose'), false);
  assert.equal(closed, true);
});

test('native dispatch checks current authority and never returns raw errors or secrets', async t => {
  const f = await fixture(t);
  const tools = createMemberChat({...f.options,
    openClient: async ({assertCurrent}) => ({send: async () => { assertCurrent(); throw Error('private token value'); }, close: async () => {}})
  });
  const r = await call(tools, 'member_chat_send');
  assert.equal(r.structuredContent.status, 'native_chat_unavailable');
  assert.equal(JSON.stringify(r).includes('private token'), false);
});

test('desktop lifecycle uses the actual owner bus and one fixed unit without a shell', async () => {
  const calls = [];
  await ensureDesktopRuntime({
    user: {uid: 1234, homedir: '/home/fixture'}, home: '/home/fixture',
    execute: async (...args) => { calls.push(args); }
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 2), ['/usr/bin/systemctl', ['--user', 'start', desktopUnit]]);
  assert.equal(calls[0][2].env.XDG_RUNTIME_DIR, '/run/user/1234');
  assert.equal(calls[0][2].env.DBUS_SESSION_BUS_ADDRESS, 'unix:path=/run/user/1234/bus');
  for (const params of [
    {user: {uid: 0, homedir: '/root'}, home: '/root'},
    {user: {uid: 1234, homedir: '/home/fixture'}, home: '/home/other'}
  ]) await assert.rejects(ensureDesktopRuntime({...params, execute: async () => { throw Error('must not execute'); }}), {code: 'wrong_native_home'});
  await assert.rejects(ensureDesktopRuntime({
    user: {uid: 1234, homedir: '/home/fixture'}, home: '/home/fixture',
    execute: async () => { throw Error('private bus diagnostic'); }
  }), {code: 'desktop_runtime_unavailable'});
});

test('authenticated MCP ingress forwards only to the caller broker and preserves token revocation', async t => {
  const {createWorkerMcpHttp} = await import('./http.mjs');
  const {brokerTools} = await import('./ingress-tools.mjs');
  const jason = await fixture(t), chris = await fixture(t, 'chris-subject');
  const issuer = 'https://identity.fixture.invalid', resource = 'https://codex.fixture.invalid/mcp';
  const tokens = new Map([['jason-token', {...owner, issuer}], ['chris-token', {subject: 'chris-subject', issuer}]]);
  const options = {issuer, resource, scopes: ['fixture:workers']};
  const directory = await mkdtemp(join(tmpdir(), 'codex-chat-http-'));
  const sockets = { 'jason-subject': join(directory, 'jason.sock'), 'chris-subject': join(directory, 'chris.sock') };
  const brokers = [jason, chris].map(f => createWorkerMcpHttp({
    ...options, tools: f.tools,
    authenticate: async token => tokens.get(token)?.subject === f.options.subject ? tokens.get(token) : null
  }));
  const listen = (server, address) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(address, resolve); });
  await listen(brokers[0], sockets[owner.subject]); await listen(brokers[1], sockets['chris-subject']);
  const ingress = createWorkerMcpHttp({
    ...options, authenticate: async token => tokens.get(token),
    prepareTools: (caller, token) => brokerTools({socketPath: sockets[caller.subject], token})
  });
  await listen(ingress, {host: '127.0.0.1', port: 0});
  const invoke = async (token, name, args) => {
    const response = await fetch('http://127.0.0.1:' + ingress.address().port + '/mcp', {
      method: 'POST', headers: {accept: 'application/json, text/event-stream', 'content-type': 'application/json', ...(token ? {authorization: 'Bearer ' + token} : {})},
      body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}})
    });
    return {status: response.status, body: await response.json()};
  };
  try {
    assert.equal((await invoke(null, 'member_chat_send', input)).status, 401);
    assert.equal((await invoke('jason-token', 'member_chat_send', input)).body.result.structuredContent.status, 'submitted');
    const other = {...input, threadId: '33333333-3333-4333-8333-333333333333'};
    assert.equal((await invoke('chris-token', 'member_chat_send', other)).body.result.structuredContent.threadId, other.threadId);
    assert.deepEqual(jason.calls.filter(c => c[0] === 'send').map(c => c[2].threadId), [input.threadId]);
    assert.deepEqual(chris.calls.filter(c => c[0] === 'send').map(c => c[2].threadId), [other.threadId]);
    const ownReceipt = await invoke('jason-token', 'member_chat_receipt', {operationId: input.operationId});
    assert.equal(ownReceipt.body.result.structuredContent.receipt.threadId, input.threadId);
    tokens.delete('jason-token');
    assert.equal((await invoke('jason-token', 'member_chat_send', {...input, operationId: 'revoked'})).status, 401);
    assert.equal(jason.calls.filter(c => c[0] === 'send').length, 1);
  } finally {
    for (const server of [ingress, ...brokers]) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    await rm(directory, {recursive: true, force: true});
  }
});

test('ChatGPT rename is owner-local, verifies the title and retains a separate exact receipt', async t=>{
 const f=await fixture(t);
 let title='Initial title', writes=0;
 const tools=createMemberChat({...f.options,openClient:async({assertCurrent})=>({
  readTitle:async id=>{assert.equal(id,threadId);assertCurrent();return {title,binding:'owner-native',kind:'chatgpt'}},
  setTitle:async args=>{assertCurrent();writes++;title=args.title},
  close:async()=>{}
 })});
 const rename={threadId,operationId:'rename-verification',title:' Revised title '};
 assert.equal((await call(tools,'member_chat_rename',rename,{subject:'foreign'})).structuredContent.status,'not_authorised');
 assert.equal((await call(tools,'member_chat_rename',rename,{...owner,runner:true})).structuredContent.status,'not_authorised');
 assert.equal((await call(tools,'member_chat_rename',{...rename,title:'bad\nname'})).structuredContent.status,'invalid_request');
 assert.equal((await call(tools,'member_chat_rename',{...rename,hostId:'fedora'})).structuredContent.status,'invalid_request');
 const verified=await call(tools,'member_chat_rename',rename);
 assert.deepEqual(verified.structuredContent,{status:'verified',kind:'chatgpt',threadId,title:'Revised title',operationId:rename.operationId});
 title='Owner renamed it again';
 const replay=await call(tools,'member_chat_rename',rename);
 assert.equal(replay.structuredContent.duplicate,true);
 assert.equal(title,'Owner renamed it again');
 assert.equal(writes,1);
 assert.equal((await call(tools,'member_chat_rename',{...rename,title:'Changed'})).structuredContent.status,'operation_conflict');
 assert.equal((await call(tools,'member_chat_receipt',{operationId:rename.operationId})).structuredContent.status,'not_found');
});
