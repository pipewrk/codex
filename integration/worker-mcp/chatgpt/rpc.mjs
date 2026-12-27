import {connect} from 'node:net';
import {stat, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import WebSocket from 'ws';

const maximumFrameBytes = 8 * 1024 * 1024; // Installed native pipe contract.

export class NativeChatError extends Error {
  constructor(code, message, {requestSent = false, cause} = {}) {
    super(message, {cause});
    this.name = 'NativeChatError';
    this.code = code;
    this.requestSent = requestSent;
  }
}

export async function ownedSocket(path) {
  const info = await stat(path);
  if (!info.isSocket() || info.uid !== process.getuid()) {
    throw new NativeChatError('wrong_socket_owner', 'Use the current Unix owner’s native socket.');
  }
}

function requests(write, close, timeoutMs) {
  const pending = new Map();
  let stopped = false;
  const fail = error => {
    stopped = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new NativeChatError('native_connection_lost', 'Native connection closed before the response.', {
        requestSent: entry.sent, cause: error
      }));
    }
    pending.clear();
  };
  return {
    receive(raw) {
      let reply;
      try { reply = JSON.parse(raw.toString()); }
      catch { fail(new Error('Invalid native JSON')); close(); return; }
      const entry = pending.get(reply.id);
      if (!entry) return; // Unrelated native notifications remain with their owner.
      clearTimeout(entry.timer);
      pending.delete(reply.id);
      if (reply.error) entry.reject(new NativeChatError('native_rpc_error', reply.error.message, {requestSent: entry.sent}));
      else entry.resolve(reply.result);
    },
    fail,
    notify(method, params = {}) { write(JSON.stringify({method, params})); },
    request(method, params, id = randomUUID()) {
      if (stopped) return Promise.reject(new NativeChatError('native_connection_closed', 'Native connection is closed.'));
      if (pending.has(id)) return Promise.reject(new NativeChatError('duplicate_request_id', 'Request is already in flight.'));
      return new Promise((resolve, reject) => {
        const entry = {resolve, reject, sent: false};
        entry.timer = setTimeout(() => {
          pending.delete(id);
          reject(new NativeChatError('native_response_timeout', 'Native response timed out; reconcile before another send.', {requestSent: entry.sent}));
        }, timeoutMs);
        pending.set(id, entry);
        try {
          entry.sent = true;
          write(JSON.stringify({jsonrpc: '2.0', id, method, params}));
        } catch (cause) {
          clearTimeout(entry.timer);
          pending.delete(id);
          reject(new NativeChatError('native_write_failed', 'Native write failed; reconcile before another send.', {requestSent: true, cause}));
        }
      });
    },
    close() { fail(new Error('Client closed')); close(); }
  };
}

export async function openPipe(path, {timeoutMs = 60000} = {}) {
  await ownedSocket(path);
  const socket = connect({path});
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const rpc = requests(raw => {
    const body = Buffer.from(raw);
    if (body.length > maximumFrameBytes) throw new Error('Native frame too large');
    const header = Buffer.alloc(4);
    header.writeUInt32LE(body.length);
    socket.write(Buffer.concat([header, body]));
  }, () => socket.destroy(), timeoutMs);
  let buffer = Buffer.alloc(0);
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const size = buffer.readUInt32LE();
      if (size === 0 || size > maximumFrameBytes) {
        rpc.fail(new Error('Invalid native frame size'));
        socket.destroy();
        return;
      }
      if (buffer.length < size + 4) return;
      rpc.receive(buffer.subarray(4, size + 4));
      buffer = buffer.subarray(size + 4);
    }
  });
  socket.on('error', rpc.fail);
  socket.on('close', () => rpc.fail(new Error('Pipe closed')));
  return rpc;
}

export async function openControl(path, {timeoutMs = 60000} = {}) {
  await ownedSocket(path);
  const socket = new WebSocket('ws+unix://' + path + ':/rpc', {handshakeTimeout: timeoutMs});
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
    socket.once('close', () => reject(new Error('Control socket closed before opening')));
  });
  const rpc = requests(raw => socket.send(raw), () => socket.close(), timeoutMs);
  socket.on('message', rpc.receive);
  socket.on('error', rpc.fail);
  socket.on('close', () => rpc.fail(new Error('Control socket closed')));
  return rpc;
}

export async function discoverDesktop({pipePath, pipeDirectory, timeoutMs = 60000}) {
  const candidates = pipePath ? [pipePath] : (await readdir(pipeDirectory))
    .filter(name => name.endsWith('.sock')).map(name => join(pipeDirectory, name));
  const available = [];
  for (const path of candidates) {
    let pipe;
    try {
      pipe = await openPipe(path, {timeoutMs});
      const catalogue = await pipe.request('tools/list', {threadStartKind: 'default'});
      const names = new Set(catalogue.tools?.filter(t => t.namespace === 'codex_app').map(t => t.name));
      if (!['read_thread', 'send_message_to_thread'].every(name => names.has(name))) {
        throw new NativeChatError('missing_native_tools', 'Desktop does not expose the required native chat tools.');
      }
      available.push({pipe, path, catalogue});
    } catch (error) {
      pipe?.close();
      if (pipePath) throw error;
    }
  }
  if (available.length === 1) return available[0];
  for (const item of available) item.pipe.close();
  if (available.length > 1) throw new NativeChatError('ambiguous_desktop', 'Multiple native desktops are available. Select the owning desktop pipe explicitly.');
  throw new NativeChatError('desktop_unavailable', 'No running native desktop chat tool pipe is available for this Unix owner.');
}
