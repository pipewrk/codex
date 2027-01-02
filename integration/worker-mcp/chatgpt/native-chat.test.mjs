import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, stat, symlink} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer as createHttpServer} from 'node:http';
import {createServer as createNetServer} from 'node:net';
import {WebSocketServer} from 'ws';
import {openNativeChat} from './native-chat.mjs';
import {openReceiptStore} from './receipts.mjs';
import {discoverDesktop, openPipe, ownedSocket} from './rpc.mjs';

const destination = '11111111-1111-4111-8111-111111111111';
const source = '22222222-2222-4222-8222-222222222222';
const message = {threadId: destination, prompt: 'Neutral native transport check.\n', operationId: 'native-test-one'};
const catalogue = {tools: ['read_thread', 'send_message_to_thread'].map(name => ({name, namespace: 'codex_app'}))};
const response = value => ({success: true, contentItems: [{type: 'inputText', text: JSON.stringify(value)}]});
const listen = (server, path) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(path, resolve);
});

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'communications-native-test-'));
  const controlSocket = join(directory, 'control.sock');
  const pipePath = join(directory, 'desktop.sock');
  const receiptPath = join(directory, 'state', 'codex-native-chat', 'native-chat.sqlite');
  const calls = [], clients = new Set();
  let sends = 0, title = 'Existing regular chat';
  const http = createHttpServer();
  const webSockets = new WebSocketServer({server: http});
  webSockets.on('connection', socket => {
    socket.on('message', data => {
      const request = JSON.parse(data);
      calls.push({channel: 'control', ...request});
      if (!('id' in request)) return;
      const values = {
        initialize: {userAgent: 'native-test/0.178.0', codexHome: options.codexHome ?? join(process.env.HOME, '.codex')},
        'thread/start': {thread: {id: source, ephemeral: options.ephemeral !== false, turns: []}},
        'thread/unsubscribe': {status: 'unsubscribed'},
        'account/read': {account: {type: 'chatgpt'}, userId: 'owner-fixture'},
        'account/rateLimits/read': {accountId: 'workspace-fixture'}
      };
      socket.send(JSON.stringify({id: request.id, result: values[request.method] ?? {}}));
    });
  });
  const pipe = createNetServer(socket => {
    clients.add(socket);
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => {});
    let buffer = Buffer.alloc(0);
    const reply = (id, result) => {
      const body = Buffer.from(JSON.stringify({jsonrpc: '2.0', id, result}));
      const header = Buffer.alloc(4);
      header.writeUInt32LE(body.length);
      if (options.fragment) {
        socket.write(header.subarray(0, 2));
        setImmediate(() => socket.write(Buffer.concat([header.subarray(2), body])));
      } else socket.write(Buffer.concat([header, body]));
    };
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= buffer.readUInt32LE() + 4) {
        const size = buffer.readUInt32LE();
        const request = JSON.parse(buffer.subarray(4, size + 4));
        buffer = buffer.subarray(size + 4);
        calls.push({channel: 'desktop', ...request});
        if (options.invalidFrame) {
          const bad = Buffer.alloc(4);
          bad.writeUInt32LE(9 * 1024 * 1024);
          socket.write(bad);
          continue;
        }
        if (request.method === 'tools/list') {
          reply(request.id, options.renameEnabled
            ? {tools: [...catalogue.tools, {name: 'set_thread_title', namespace: 'codex_app'}]} : catalogue);
          continue;
        }
        if (request.params.tool === 'read_thread') {
          options.beforeReadReply?.();
          reply(request.id, response({
            thread: {id: request.params.arguments.threadId, kind: options.kind ?? 'chatgpt', title, status: {type: 'idle'}},
            // A stale snapshot is deliberately not a recipient receipt.
            turns: [{id: 'older-turn', status: 'completed', items: []}]
          }));
          continue;
        }
        if (request.params.tool === 'set_thread_title') {
          title=request.params.arguments.title;
          reply(request.id,response({threadId: request.params.arguments.threadId}));
          continue;
        }
        if (request.params.tool === 'send_message_to_thread') {
          sends++;
          if (options.disconnectOnSend) { socket.destroy(); continue; }
          if (options.silentOnSend) continue;
          if (options.toolFailure) {
            reply(request.id, {success: false, contentItems: [{type: 'inputText', text: 'Native send did not return a result.'}]});
          } else {
            reply(request.id, response({threadId: options.returnedThreadId ?? request.params.arguments.threadId}));
          }
        }
      }
    });
  });
  await listen(http, controlSocket);
  await listen(pipe, pipePath);
  t.after(async () => {
    for (const socket of clients) socket.destroy();
    for (const socket of webSockets.clients) socket.terminate();
    await Promise.all([
      new Promise(resolve => pipe.close(resolve)),
      new Promise(resolve => http.close(resolve)),
      new Promise(resolve => webSockets.close(resolve))
    ]);
    await rm(directory, {recursive: true, force: true});
  });
  return {
    directory, controlSocket, pipePath, receiptPath, calls,
    get sends() { return sends; },
    open: (settings = {}) => openNativeChat({
      controlSocket, pipePath, timeoutMs: options.timeoutMs ?? 2000,
      receiptStoreFactory: () => openReceiptStore(receiptPath), ...settings
    })
  };
}

test('actual Unix transports use an empty native caller, exact ChatGPT destination and no model turn', async t => {
  const f = await fixture(t, {fragment: true});
  const client = await f.open();
  const result = await client.send(message);
  assert.equal(result.status, 'submitted');
  assert.equal(result.recipientReceipt, 'unverified');
  assert.equal(result.threadId, destination);
  assert.equal(result.sourceContext.threadId, source);
  assert.equal(result.sourceContext.modelTurns, 0);
  assert.deepEqual(await client.close(), {contextReleased: true});
  assert.equal(f.sends, 1);
  const start = f.calls.find(call => call.method === 'thread/start');
  assert.equal(start.params.ephemeral, true);
  assert.equal(f.calls.filter(call => call.method === 'turn/start').length, 0);
  const sent = f.calls.find(call => call.params?.tool === 'send_message_to_thread');
  assert.equal(sent.params.callerSource, 'codex');
  assert.equal(sent.params.hostId, 'local');
  assert.equal(sent.params.threadId, source);
  assert.notEqual(sent.params.threadId, destination);
  assert.match(sent.params.turnId, /^mcp-turn-/);
  assert.deepEqual(sent.params.arguments, {threadId: destination, prompt: message.prompt});
  assert.equal(f.calls.filter(call => call.method === 'thread/unsubscribe').length, 1);
  assert.equal((await stat(f.receiptPath)).mode & 0o777, 0o600);
});

test('submitted receipt suppresses an identical send across client restart', async t => {
  const f = await fixture(t);
  let client = await f.open();
  const original = await client.send(message);
  await client.close();
  client = await f.open();
  const repeated = await client.send(message);
  assert.deepEqual(repeated, {...original, duplicate: true});
  assert.equal(f.sends, 1);
  await assert.rejects(client.send({...message, prompt: 'Changed payload'}), {code: 'operation_conflict'});
  assert.equal(f.sends, 1);
  await client.close();
});

test('disconnect after dispatch remains uncertain and cannot replay after restart', async t => {
  const f = await fixture(t, {disconnectOnSend: true});
  let client = await f.open();
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown', operationId: message.operationId, threadId: destination});
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown'});
  assert.equal(f.sends, 1);
  await client.close();
  const store = openReceiptStore(f.receiptPath);
  assert.equal(store.read(message.operationId).state, 'uncertain');
  store.close();
  client = await f.open();
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown'});
  assert.equal(f.sends, 1);
  await client.close();
});

test('timeout never resends and does not interpret stale readback as delivery', async t => {
  const f = await fixture(t, {silentOnSend: true, timeoutMs: 80});
  const client = await f.open();
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown'});
  const snapshot = await client.read(destination, {includeTurns: true});
  assert.equal(snapshot.turns[0].id, 'older-turn');
  const store = openReceiptStore(f.receiptPath);
  assert.equal(store.read(message.operationId).state, 'uncertain');
  store.close();
  assert.equal(f.sends, 1);
  await client.close();
});

test('process loss after durable reservation cannot cause automatic duplicate delivery', async t => {
  const f = await fixture(t);
  const store = openReceiptStore(f.receiptPath);
  store.reserve(message);
  store.close(); // Simulates process loss after the durable send boundary.
  const client = await f.open();
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown'});
  assert.equal(f.sends, 0);
  await client.close();
});

test('independent configured receipt stores do not share operation IDs', async t => {
  const a = await fixture(t), b = await fixture(t);
  const first = await a.open(), second = await b.open();
  await first.send(message);
  await second.send(message);
  assert.equal(a.sends, 1);
  assert.equal(b.sends, 1);
  await first.close();
  await second.close();
});

test('a Codex destination cannot silently become a worker turn', async t => {
  const f = await fixture(t, {kind: 'codex'});
  const client = await f.open();
  await assert.rejects(client.send(message), {code: 'wrong_native_destination'});
  assert.equal(f.sends, 0);
  await client.close();
});

test('mismatched native send receipt is uncertain and is retained', async t => {
  const f = await fixture(t, {returnedThreadId: 'another-chat'});
  const client = await f.open();
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown'});
  assert.equal(f.sends, 1);
  await client.close();
});

test('a native tool failure never triggers an alternative socket or second send', async t => {
  const f = await fixture(t, {toolFailure: true});
  const client = await f.open();
  await assert.rejects(client.send(message), {code: 'send_outcome_unknown'});
  assert.equal(f.sends, 1);
  await client.close();
});

test('non-ephemeral native context is released and never used for a tool call', async t => {
  const f = await fixture(t, {ephemeral: false});
  await assert.rejects(f.open(), {code: 'invalid_native_context'});
  assert.equal(f.calls.filter(call => call.method === 'tools/call').length, 0);
  assert.equal(f.calls.filter(call => call.method === 'thread/unsubscribe').length, 1);
});

test('discovery ignores ordinary files and refuses to guess between active desktops', async t => {
  const a = await fixture(t), b = await fixture(t);
  await writeFile(join(a.directory, 'stale.sock'), 'not a socket');
  const found = await discoverDesktop({pipeDirectory: a.directory, timeoutMs: 100});
  assert.equal(found.path, a.pipePath);
  found.pipe.close();
  // Explicit caller selection works independently of other active sessions.
  const other = await discoverDesktop({pipePath: b.pipePath, timeoutMs: 100});
  other.pipe.close();
  await symlink(b.pipePath, join(a.directory, 'other.sock'));
  await assert.rejects(discoverDesktop({pipeDirectory: a.directory, timeoutMs: 100}), {code: 'ambiguous_desktop'});
  await assert.rejects(ownedSocket(join(a.directory, 'stale.sock')), {code: 'wrong_socket_owner'});
});

test('an oversized native frame closes the connection without accepting a response', async t => {
  const f = await fixture(t, {invalidFrame: true});
  const pipe = await openPipe(f.pipePath, {timeoutMs: 100});
  await assert.rejects(pipe.request('tools/list', {}), {code: 'native_connection_lost'});
  pipe.close();
});


test('a retained submitted operation returns without another native read', async t => {
  const f = await fixture(t);
  const client = await f.open();
  const sent = await client.send(message);
  await client.close();
  const before = f.calls.length;
  assert.deepEqual(await client.send(message), {...sent, duplicate: true});
  await assert.rejects(client.send({...message, prompt: 'Different payload'}), {code: 'operation_conflict'});
  assert.equal(f.calls.length, before);
  await client.close();
});

test('CLI replays and uncertain receipts are available with no native desktop connection', async t => {
  const f = await fixture(t);
  const store = openReceiptStore(f.receiptPath);
  store.reserve(message);
  const sent = {status: 'submitted', operationId: message.operationId, threadId: destination, recipientReceipt: 'unverified'};
  store.submitted(message.operationId, sent);
  store.close();
  const run = input => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [new URL('./cli.mjs', import.meta.url).pathname], {
      env: {...process.env, STATE_DIRECTORY: undefined, XDG_STATE_HOME: join(f.directory, 'state'), CODEX_APP_TOOLS_PIPE_PATH: join(f.directory, 'absent.sock')},
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.resume();
    child.on('error', reject);
    child.on('exit', code => {
      try { resolve({code, output: JSON.parse(output)}); } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify(input));
  });
  const replay = await run({action: 'send', ...message});
  assert.equal(replay.code, 0);
  assert.deepEqual(replay.output.result, {...sent, duplicate: true});
  const pending = {...message, operationId: 'offline-uncertain'};
  const reopened = openReceiptStore(f.receiptPath);
  reopened.reserve(pending);
  reopened.close();
  const uncertain = await run({action: 'send', ...pending});
  assert.equal(uncertain.code, 2);
  assert.equal(uncertain.output.code, 'send_outcome_unknown');
  assert.equal(f.calls.length, 0);
});

test('wrong native home is rejected before creating a caller context', async t => {
  const f = await fixture(t, {codexHome: '/another-member/.codex'});
  await assert.rejects(f.open(), {code: 'wrong_native_home'});
  assert.equal(f.calls.filter(call => call.method === 'thread/start').length, 0);
  assert.equal(f.calls.filter(call => call.method === 'tools/call').length, 0);
});

test('authority withdrawal before reservation permits the same ID after recovery', async t => {
  let current = true, withdrawOnRead = true;
  const f = await fixture(t, {beforeReadReply: () => { if (withdrawOnRead) current = false; }});
  const assertCurrent = async () => {
    await Promise.resolve();
    if (!current) throw new Error('authority withdrawn');
  };
  let client = await f.open({assertCurrent});
  await assert.rejects(client.send(message), /authority withdrawn/);
  assert.equal(f.sends, 0);
  const store = openReceiptStore(f.receiptPath);
  assert.equal(store.read(message.operationId), null);
  store.close();
  await client.close();

  current = true;
  withdrawOnRead = false;
  client = await f.open({assertCurrent});
  try {
    const receipt = await client.send(message);
    assert.equal(receipt.operationId, message.operationId);
    assert.equal(receipt.status, 'submitted');
    assert.equal(f.sends, 1);
    assert.deepEqual(await client.send(message), {...receipt, duplicate: true});
    await assert.rejects(client.send({...message, prompt: 'Changed payload'}), {code: 'operation_conflict'});
    assert.equal(f.sends, 1);
  } finally { await client.close(); }
});

test('two clients racing the same durable operation dispatch at most once', async t => {
  const f = await fixture(t);
  const first = await f.open(), second = await f.open();
  const results = await Promise.allSettled([first.send(message), second.send(message)]);
  assert.equal(f.sends, 1);
  assert.ok(results.some(result => result.status === 'fulfilled' && result.value.status === 'submitted'));
  for (const result of results) if (result.status === 'rejected') assert.equal(result.reason.code, 'send_outcome_unknown');
  await first.close(); await second.close();
});

test('authority checks finish before the durable send reservation', async t => {
  const f = await fixture(t);
  let authorityChecks = 0;
  const client = await f.open({assertCurrent: async () => {
    authorityChecks++;
    const store = openReceiptStore(f.receiptPath);
    try {
      if (store.read(message.operationId)) {
        throw new Error('Authority failed before socket dispatch after a premature reservation.');
      }
    } finally { store.close(); }
  }});
  try {
    const sent = await client.send(message);
    assert.equal(sent.status, 'submitted');
    assert.ok(authorityChecks > 1);
    assert.equal(f.sends, 1);
  } finally { await client.close(); }
});

test('native desktop rename targets a regular ChatGPT ID and reads back without starting a turn',async t=>{
 const f=await fixture(t,{renameEnabled:true});
 const client=await f.open();
 try{
  const before=await client.readTitle(destination);
  assert.equal(before.kind,'chatgpt');
  await client.setTitle({threadId:destination,title:'Named chat',operationId:'rename-one'});
  const after=await client.readTitle(destination);
  assert.deepEqual(after,{binding:before.binding,title:'Named chat',kind:'chatgpt'});
  const mutation=f.calls.find(call=>call.params?.tool==='set_thread_title');
  assert.equal(mutation.params.callId,'chat-title-rename-one');
  assert.deepEqual(mutation.params.arguments,{threadId:destination,title:'Named chat',source:'chatgpt'});
  assert.equal(f.calls.some(call=>call.method==='turn/start'),false);
 }finally{await client.close();}
});
