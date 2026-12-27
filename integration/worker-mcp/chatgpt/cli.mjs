#!/usr/bin/env node
import {openNativeChat, readRetainedSubmission} from './native-chat.mjs';
import {openReceiptStore} from './receipts.mjs';

let client, output, exitCode = 0;
try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const input = JSON.parse(Buffer.concat(chunks).toString());
  if (!input || !['probe', 'read', 'send', 'receipt'].includes(input.action)) {
    throw new Error('Provide one JSON request on stdin with action probe, read, send or receipt.');
  }
  const allowed = {
    probe: ['action'],
    receipt: ['action', 'operationId'],
    read: ['action', 'threadId', 'includeTurns'],
    send: ['action', 'threadId', 'prompt', 'operationId']
  }[input.action];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Unexpected request field.');
  if (input.action === 'receipt') {
    if (typeof input.operationId !== 'string' || !input.operationId.trim()) throw new Error('operationId is required.');
    const store = openReceiptStore();
    try { output = {ok: true, result: store.read(input.operationId)}; } finally { store.close(); }
  } else {
    const retained = input.action === 'send' ? readRetainedSubmission(input) : null;
    if (retained) output = {ok: true, result: retained};
    else {
      client = await openNativeChat();
      const result = input.action === 'probe' ? client.probe()
        : input.action === 'read' ? await client.read(input.threadId, {includeTurns: input.includeTurns === true})
        : await client.send(input);
      output = {ok: true, result};
    }
  }
} catch (error) {
  exitCode = error.code === 'send_outcome_unknown' ? 2 : 1;
  output = {
    ok: false, code: error.code ?? 'invalid_request', message: error.message,
    ...(error.operationId ? {operationId: error.operationId, threadId: error.threadId} : {})
  };
} finally {
  if (client) {
    try { output.cleanup = await client.close(); }
    catch { output.cleanup = {contextReleased: false, warning: 'Context release could not be confirmed. Do not repeat a submitted send.'}; }
  }
}
console.log(JSON.stringify(output));
process.exitCode = exitCode;
