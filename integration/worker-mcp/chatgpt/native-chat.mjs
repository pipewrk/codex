import {homedir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {NativeChatError, openControl, discoverDesktop} from './rpc.mjs';
import {openReceiptStore} from './receipts.mjs';
import {accountFingerprint} from '../native-worker.mjs';

const requiredId = value => typeof value === 'string' && value.trim() === value && value.length > 0;
const threadIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateSend({threadId, prompt, operationId}) {
  if (!threadIdPattern.test(threadId)) throw new NativeChatError('invalid_thread_id', 'An exact existing ChatGPT conversation UUID is required.');
  if (typeof prompt !== 'string' || !prompt.trim() || !requiredId(operationId)) {
    throw new NativeChatError('invalid_send', 'A non-empty prompt and stable operationId are required.');
  }
}

function retainedSubmission(existing) {
  if (!existing) return null;
  if (existing.state === 'submitted') return {...existing.receipt, duplicate: true};
  const error = new NativeChatError('send_outcome_unknown', 'This operation already crossed the send boundary. Reconcile its receipt before another send.', {requestSent: true});
  error.operationId = existing.operationId;
  error.threadId = existing.threadId;
  throw error;
}

export function readRetainedSubmission(input, {receiptStoreFactory = openReceiptStore} = {}) {
  validateSend(input);
  const receipts = receiptStoreFactory();
  try { return retainedSubmission(receipts.lookup(input)); }
  finally { receipts.close(); }
}

function toolResult(reply) {
  const texts = reply?.contentItems?.filter(item => item.type === 'inputText').map(item => item.text) ?? [];
  if (reply?.success !== true) {
    throw new NativeChatError('native_tool_error', texts.join('\n') || 'Native chat tool did not complete.', {requestSent: true});
  }
  return texts.map(text => {
    try { return JSON.parse(text); }
    catch { return {text}; }
  });
}

/**
 * Owner-local native transport. The host's existing Pocket ID shell/session
 * authorises invocation; the native desktop owns its ChatGPT authentication.
 * No account tokens, cookies, inbox registry or inference worker are created.
 */
export async function openNativeChat({
  controlSocket = join(homedir(), '.codex/app-server-control/app-server-control.sock'),
  pipePath = process.env.CODEX_APP_TOOLS_PIPE_PATH,
  pipeDirectory = '/tmp/codex-app-tools-' + process.getuid(),
  timeoutMs = 60000,
  cwd = process.cwd(),
  connectControl = openControl,
  findDesktop = discoverDesktop,
  receiptStoreFactory = openReceiptStore,
  assertCurrent = () => {}
} = {}) {
  let control, desktop, sourceThreadId, receipts;
  const close = async () => {
    let released = false;
    try {
      if (sourceThreadId) {
        const result = await control.request('thread/unsubscribe', {threadId: sourceThreadId});
        released = result.status === 'unsubscribed';
      }
    } finally {
      sourceThreadId = undefined;
      desktop?.pipe.close();
      control?.close();
      receipts?.close();
      receipts = undefined;
    }
    return {contextReleased: released};
  };
  try {
    await assertCurrent();
    desktop = await findDesktop({pipePath, pipeDirectory, timeoutMs});
    control = await connectControl(controlSocket, {timeoutMs});
    const runtime = await control.request('initialize', {
      clientInfo: {name: 'codex-native-chat-native-chat', version: '0.1.0'},
      capabilities: {experimentalApi: true}
    });
    if (runtime.codexHome !== join(homedir(), '.codex')) throw new NativeChatError('wrong_native_home', 'Native home mismatch.');
    control.notify('initialized', {});
    const started = await control.request('thread/start', {
      ephemeral: true, cwd, serviceName: 'codex-native-chat-native-chat'
    });
    sourceThreadId = started.thread?.id;
    if (!requiredId(sourceThreadId) || started.thread.ephemeral !== true || started.thread.turns?.length) {
      throw new NativeChatError('invalid_native_context', 'The native server did not provide an empty ephemeral context.');
    }
    const dispatch = async (tool, args, operationId = randomUUID()) => {
      const requestId = randomUUID();
      const reply = await desktop.pipe.request('tools/call', {
        arguments: args,
        callerSource: 'codex',
        callId: (tool==='set_thread_title'?'chat-title-':'communications-') + operationId,
        hostId: 'local',
        namespace: 'codex_app',
        threadId: sourceThreadId,
        tool,
        // The bundled MCP client uses this fallback for calls without a model turn.
        turnId: 'mcp-turn-' + requestId
      }, requestId);
      return toolResult(reply);
    };
    const read = async (threadId, {includeTurns = false, turnLimit = 1} = {}) => {
      if (!threadIdPattern.test(threadId)) throw new NativeChatError('invalid_thread_id', 'An exact existing ChatGPT conversation UUID is required.');
      await assertCurrent();
      const results = await dispatch('read_thread', {
        threadId, includeTurns, includeOutputs: includeTurns, turnLimit,
        maxOutputCharsPerItem: includeTurns ? 2000 : 0
      });
      const result = results.find(result => result.thread);
      if (result?.thread?.id !== threadId || result.thread.kind !== 'chatgpt') {
        throw new NativeChatError('wrong_native_destination', 'Native readback did not identify the exact regular ChatGPT conversation.');
      }
      return result;
    };
    return {
      probe: () => ({
        transport: 'native-desktop', runtime: runtime.userAgent,
        sourceContext: {threadId: sourceThreadId, ephemeral: true, modelTurns: 0},
        tools: desktop.catalogue.tools.filter(t => ['read_thread', 'send_message_to_thread'].includes(t.name)).map(t => t.name),
        deliveryVerified: false
      }),
      read,
      async readTitle(threadId) {
        if(!desktop.catalogue.tools.some(t=>t.namespace==='codex_app'&&t.name==='set_thread_title')){
          throw new NativeChatError('native_rename_unavailable','The native desktop does not advertise title updates.');
        }
        const identity=async()=>accountFingerprint(await control.request('account/read',{refreshToken:false}),
          await control.request('account/rateLimits/read',{excludeResetCreditDetails:true}));
        const binding=await identity();
        if(!binding)throw new NativeChatError('not_authorised','Native account could not be verified.');
        const {thread}=await read(threadId);
        if(await identity()!==binding)throw new NativeChatError('not_authorised','Native account changed.');
        await assertCurrent();
        return {binding,title:thread.title??null,kind:'chatgpt'};
      },
      async setTitle({threadId,title,operationId}) {
        await assertCurrent();
        await dispatch('set_thread_title',{threadId,title,source:'chatgpt'},operationId);
      },
      async send({threadId, prompt, operationId}) {
        const input = {threadId, prompt, operationId};
        validateSend(input);
        receipts ??= receiptStoreFactory();
        const retained = retainedSubmission(receipts.lookup(input));
        if (retained) return retained;
        // Only a new operation depends on fresh native destination validation.
        const recipient = (await read(threadId)).thread;
        // Finish the final authority read before reserving. No asynchronous
        // work may intervene between reservation and native socket dispatch.
        await assertCurrent();
        const reservation = receipts.reserve(input);
        const raced = retainedSubmission(reservation.existing);
        if (raced) return raced;
        try {
          const results = await dispatch('send_message_to_thread', {threadId, prompt}, operationId);
          if (!results.some(result => result.threadId === threadId)) {
            throw new Error('The native response did not identify the requested destination.');
          }
          const receipt = {
            status: 'submitted', operationId, threadId, title: recipient.title,
            transport: 'native-desktop', recipientReceipt: 'unverified',
            sourceContext: {threadId: sourceThreadId, ephemeral: true, modelTurns: 0}
          };
          receipts.submitted(operationId, receipt);
          return receipt;
        } catch (cause) {
          try { receipts.uncertain(operationId); } catch {}
          const error = new NativeChatError('send_outcome_unknown',
            'The native send outcome is unconfirmed. Reconcile the original message before another send.',
            {requestSent: true, cause});
          error.operationId = operationId;
          error.threadId = threadId;
          throw error;
        }
      },
      close
    };
  } catch (error) {
    try { await close(); } catch {}
    throw error;
  }
}
