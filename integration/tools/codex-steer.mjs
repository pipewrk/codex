#!/usr/bin/env node
// A one-shot client for the current user's managed Codex app-server.
// No remote listener, shared credentials, queued turns or approval handling.
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';

const [action, threadId, expectedTurnId, ...words] = process.argv.slice(2);
const usage = 'Usage: node tools/codex-steer.mjs status THREAD_ID | steer THREAD_ID ACTIVE_TURN_ID MESSAGE';
if (!threadId || !['status', 'steer'].includes(action) ||
    (action === 'status' && expectedTurnId !== undefined) ||
    (action === 'steer' && (!expectedTurnId || !words.join(' ').trim()))) {
  console.error(usage);
  process.exit(2);
}

const require = createRequire(import.meta.url);
let WebSocket;
try {
  WebSocket = require('ws');
} catch {
  console.error('Native steering requires the host Node.js ws package (Atlas: node-ws). No packages were installed.');
  process.exit(1);
}
const socket = join(homedir(), '.codex/app-server-control/app-server-control.sock');
const ws = new WebSocket('ws+unix://' + socket + ':/rpc', { handshakeTimeout: 5000 });
const pending = new Map();
let seq = 0;
let timer;
const fail = (error) => {
  for (const request of pending.values()) request.reject(error);
  pending.clear();
};
ws.on('error', fail);
ws.on('close', () => fail(new Error('Codex control socket closed')));
ws.on('message', (data) => {
  let reply;
  try { reply = JSON.parse(data.toString()); } catch { return; }
  const request = pending.get(reply.id);
  if (!request) return;
  pending.delete(reply.id);
  if (reply.error) request.reject(new Error(reply.error.message || 'Native RPC rejected'));
  else request.resolve(reply.result);
});
function rpc(method, params) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }), (error) => {
      if (error) { pending.delete(id); reject(error); }
    });
  });
}
try {
  timer = setTimeout(() => {
    fail(new Error('Native control request timed out; inspect the transcript before retrying'));
    ws.terminate();
  }, 12000);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
    ws.once('close', () => reject(new Error('Connection closed before opening')));
  });
  await rpc('initialize', {
    clientInfo: { name: 'atlas-worker-control', version: '1.0' },
    capabilities: { experimentalApi: true }
  });
  ws.send(JSON.stringify({ method: 'initialized', params: {} }));
  const { thread } = await rpc('thread/read', { threadId, includeTurns: false });
  const status = thread?.status;
  if (!status) throw new Error('No native thread status returned');
  if (action === 'status') {
    const page = await rpc('thread/turns/list', { threadId, limit: 1 });
    const latest = page?.data?.[0];
    console.log(JSON.stringify({ threadId, status, latestTurnId: latest?.id, latestTurnStatus: latest?.status }));
  } else {
    if (status.type !== 'active') throw new Error('Thread is not active; no steer sent');
    if (status.activeFlags?.includes('waitingOnApproval')) {
      throw new Error('Thread awaits native approval; no steer sent');
    }
    const result = await rpc('turn/steer', {
      threadId, expectedTurnId,
      input: [{ type: 'text', text: words.join(' ') }]
    });
    if (result?.turnId !== expectedTurnId) throw new Error('Unexpected turn receipt; inspect the transcript before retrying');
    console.log(JSON.stringify({ threadId, turnId: result.turnId, accepted: true }));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  ws.close();
}
