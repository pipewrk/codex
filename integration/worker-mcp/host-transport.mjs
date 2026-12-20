import { randomUUID } from 'node:crypto';

const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const bounded = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\x00-\x20\x7f]/.test(value);
const unavailable = () => ({
  structuredContent: { status: 'host_transport_unavailable', retry: 'reconcile_before_resubmitting' },
  content: [{ type: 'text', text: 'Selected member host broker is unavailable. No automatic retry was attempted. Reconcile the original request before resubmitting a mutation.' }],
  isError: true,
});

/**
 * Create the ingress client for a previously resolved, fixed host/member route.
 * `send` owns only the host-specific connection and HTTP framing. It must
 * deliver the original bearer to the receiving member broker, which verifies
 * issuer, subject and current membership itself.
 */
export function createHostBrokerTools({ route, bearerToken, send, timeoutMs = 15_000, maxRequestBytes = MAX_REQUEST_BYTES, maxResponseBytes = MAX_RESPONSE_BYTES }) {
  if (!route || !bounded(route.memberId) || !bounded(route.hostId) ||
      !((Number.isSafeInteger(route.connectionRef) && route.connectionRef > 0) || (typeof route.connectionRef === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(route.connectionRef))))
    throw new Error('A validated fixed host route is required');
  if (typeof bearerToken !== 'string' || bearerToken.length === 0 || bearerToken.length > 16_384 || /[\r\n]/.test(bearerToken))
    throw new Error('Original end-user bearer is required');
  if (typeof send !== 'function') throw new Error('Host-specific transport must be injected');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000 ||
      !Number.isSafeInteger(maxRequestBytes) || maxRequestBytes < 1 || maxRequestBytes > MAX_REQUEST_BYTES ||
      !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > MAX_RESPONSE_BYTES)
    throw new Error('Invalid host transport bounds');

  async function rpc(method, params) {
    const id = randomUUID();
    let body;
    try { body = JSON.stringify({ jsonrpc: '2.0', id, method, params }); }
    catch { return unavailable(); }
    if (Buffer.byteLength(body) > maxRequestBytes) return unavailable();
    const request = Object.freeze({
      method: 'POST', path: '/mcp',
      headers: Object.freeze({
        authorization: `Bearer ${bearerToken}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'content-length': String(Buffer.byteLength(body)),
      }),
      body,
    });
    try {
      const response = await send(Object.freeze({ route, request, timeoutMs, maxResponseBytes }));
      if (!response || response.statusCode !== 200 || typeof response.body !== 'string' || Buffer.byteLength(response.body) > maxResponseBytes)
        return unavailable();
      const message = JSON.parse(response.body);
      if (!message || message.jsonrpc !== '2.0' || message.id !== id || !message.result || message.error) return unavailable();
      return message.result;
    } catch {
      return unavailable();
    }
  }

  return Object.freeze({ listTools: () => rpc('tools/list', {}), callTool: (_caller, params) => rpc('tools/call', params) });
}
