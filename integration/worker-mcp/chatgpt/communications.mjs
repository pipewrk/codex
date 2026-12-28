import {homedir} from 'node:os';
import {join} from 'node:path';
import {NativeChatError, openControl} from './rpc.mjs';

// Reuse the owner's native hosted MCP connection. Native ChatGPT owns its
// credentials, grant renewal and connector selection. This context has no turns.
export function createOwnCommunications({
  home = homedir(), cwd = process.cwd(), connectControl = openControl
} = {}) {
  let opening, connection;
  const discard = value => { value?.control.close(); if (connection === value) connection = undefined; };
  const open = async () => {
    if (connection) return connection;
    if (opening) return opening;
    opening = (async () => {
      let control, threadId;
      try {
        control = await connectControl(join(home, '.codex/app-server-control/app-server-control.sock'));
        const runtime = await control.request('initialize', {
          clientInfo: {name: 'codex-communications', version: '0.1.0'},
          capabilities: {experimentalApi: true}
        });
        if (runtime.codexHome !== join(home, '.codex')) {
          throw new NativeChatError('wrong_native_home', 'Native home mismatch.');
        }
        control.notify('initialized', {});
        const started = await control.request('thread/start', {
          ephemeral: true, cwd, serviceName: 'codex-communications'
        });
        threadId = started.thread?.id;
        if (typeof threadId !== 'string' || !threadId || started.thread.ephemeral !== true || started.thread.turns?.length) {
          throw new NativeChatError('invalid_native_context', 'An empty native context is required.');
        }
        connection = {control, threadId};
        return connection;
      } catch (error) {
        control?.close();
        throw error;
      }
    })();
    try { return await opening; } finally { opening = undefined; }
  };
  return {
    async route(args) {
      const value = await open();
      try {
        const result = await value.control.request('mcpServer/tool/call', {
          threadId: value.threadId, server: 'codex_apps',
          tool: 'telegram_chatgpt.assistant_route', arguments: args
        });
        if (result?.isError || !result?.structuredContent) {
          throw new NativeChatError('communications_authorisation_unavailable', 'The owner Communications connection is unavailable.');
        }
        return result.structuredContent;
      } catch (error) {
        // Next use rediscovers the native connection after a grant/app refresh.
        // Never retry an operation here or start an inference turn.
        discard(value);
        throw error;
      }
    },
    async close() {
      const value = connection ?? (opening ? await opening.catch(() => null) : null);
      if (!value) return;
      try { await value.control.request('thread/unsubscribe', {threadId: value.threadId}); }
      finally { discard(value); }
    }
  };
}
