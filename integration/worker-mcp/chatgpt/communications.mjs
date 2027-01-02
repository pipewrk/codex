import {homedir} from 'node:os';
import {join} from 'node:path';
import {NativeChatError, openControl} from './rpc.mjs';


// App namespaces are chosen by each owner's connection. Resolve the advertised
// operation in that same native context; a display name is not an identity.
async function discoverRouteTool(control, threadId) {
  const candidates = new Map(), tools = new Map();
  const cursors = new Set();
  let cursor;
  do {
    const page = await control.request('mcpServerStatus/list', {
      threadId, serverName: 'codex_apps', detail: 'toolsAndAuthOnly',
      ...(cursor ? {cursor} : {})
    });
    if (!Array.isArray(page?.data)) {
      throw new NativeChatError('communications_discovery_unavailable', 'The owner Communications catalogue is unavailable.');
    }
    for (const server of page.data) {
      if (server.name !== 'codex_apps') continue;
      if (server.toolsError) {
        throw new NativeChatError('communications_discovery_unavailable', 'The owner Communications catalogue is incomplete.');
      }
      for (const [name, tool] of Object.entries(server.tools ?? {})) {
        const connector = tool?._meta?.connector_id ?? tool?._meta?.connectorId;
        if (tool?.name === name
          && typeof connector === 'string' && connector
          && tool._meta?._codex_apps?.synthetic_link !== true) {
          tools.set(name,connector);
          if(name.endsWith('.assistant_route')) candidates.set(name,connector);
        }
      }
    }
    cursor = page.nextCursor;
    if (cursor != null && (typeof cursor !== 'string' || !cursor || cursors.has(cursor))) {
      throw new NativeChatError('communications_discovery_unavailable', 'The owner Communications catalogue is incomplete.');
    }
    if (cursor) cursors.add(cursor);
  } while (cursor);
  if (candidates.size !== 1) {
    throw new NativeChatError(candidates.size ? 'communications_connection_ambiguous' : 'communications_connection_unavailable',
      'One connected Communications route operation is required.');
  }
  const [[name,id]] = candidates;
  const catalogue = {route:name};
  for(const method of ['assistant_send','assistant_history','assistant_register']){
    const advertised = name.replace(/assistant_route$/,method);
    if(tools.get(advertised)===id) catalogue[method]=advertised;
  }
  return catalogue;
}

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
        const routeTool = await discoverRouteTool(control, threadId);
        connection = {control, threadId, routeTool};
        return connection;
      } catch (error) {
        if (threadId) try { await control.request('thread/unsubscribe', {threadId}); } catch {}
        control?.close();
        throw error;
      }
    })();
    try { return await opening; } finally { opening = undefined; }
  };
  async function invoke(method,args,reconnect=false) {
      const value = await open();
      try {
        const tool = value.routeTool[method];
        if(!tool)throw new NativeChatError('communications_connection_unavailable','Missing connected operation.');
        const result = await value.control.request('mcpServer/tool/call', {
          threadId: value.threadId, server: 'codex_apps',
          tool, arguments: args
        });
        if (result?.isError || !result?.structuredContent) {
          throw new NativeChatError('communications_authorisation_unavailable', 'The owner Communications connection is unavailable.');
        }
        return result.structuredContent;
      } catch (error) {
        discard(value);
        // A cached control socket can outlive the daemon. Rediscover once
        // only for a disconnected route read, never for sends or denied grants.
        if (reconnect && method === 'route' && error instanceof NativeChatError
            && ['native_connection_closed','native_connection_lost'].includes(error.code)) {
          return invoke(method,args);
        }
        throw error;
      }
  }
  return {
    route:args=>invoke('route',args,true),
    assistant_send:args=>invoke('assistant_send',args),
    assistant_register:args=>invoke('assistant_register',args),
    assistant_history:args=>invoke('assistant_history',args),
    async close() {
      const value = connection ?? (opening ? await opening.catch(() => null) : null);
      if (!value) return;
      try { await value.control.request('thread/unsubscribe', {threadId: value.threadId}); }
      finally { discard(value); }
    }
  };
}
