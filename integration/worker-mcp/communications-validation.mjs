import {createPrivateKey, createPublicKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {jwtVerify, SignJWT} from 'jose';
import {createOwnCommunications} from './chatgpt/communications.mjs';
import {openNativeCodex} from './codex-thread.mjs';
import {loadHostRoutes, sendPrivateBroker} from './host-dispatch.mjs';
import {readTrustedPolicyFile} from './identity-policy.mjs';
import {operations} from './operations.mjs';

export const communicationsValidationEndpoint = '/internal/communications-codex-validation';
const credentialName = 'communications-validation-key';
const serviceIssuer = 'urn:realtasia:codex:member-validation';
const audience = hostId => `urn:realtasia:codex:communications-validation:${hostId}`;
const assertionType = 'codex-communications-validation+jwt';
const assertionSeconds = 30;
const routeFields = ['issuer', 'subject', 'inbox_id', 'thread_id', 'delivery_kind'];
const identityFields = [...routeFields, 'hostId'];
const inputFields = [...identityFields, 'operation'];
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
const statusFor = operation => operation === 'validate' ? 'validated' : 'authorised';
const valid = envelope => exact(envelope, inputFields)
  && inputFields.every(field => typeof envelope[field] === 'string')
  && ['validate', 'authorise'].includes(envelope.operation)
  && envelope.delivery_kind === 'native_codex'
  && /^[a-z][a-z0-9-]{0,63}$/.test(envelope.hostId)
  && /^[a-zA-Z0-9_-]{1,100}$/.test(envelope.inbox_id)
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(envelope.thread_id);
const statesFor = operation => operation === 'validate' ? ['pending', 'active'] : ['active'];
const proofFor = (envelope, route) => Object.fromEntries([
  ...identityFields.map(field => [field, envelope[field]]), ['status', statusFor(envelope.operation)],
  ['state', route.state], ['member', route.member]
]);
const proofMatches = (proof, envelope) => exact(proof, [...identityFields, 'status', 'state', 'member'])
  && identityFields.every(field => proof[field] === envelope[field])
  && proof.status === statusFor(envelope.operation) && statesFor(envelope.operation).includes(proof.state)
  && typeof proof.member === 'string' && proof.member.length <= 200;
const fail = (status, code = 403) => Object.assign(new Error(status), {status, code});
const denied = () => fail('not_authorised');
const unavailable = () => fail('native_validation_unavailable', 503);

export function createNativeCodexReadback({
  issuer, subject, hostId, isCurrent,
  communications = createOwnCommunications(), openCodexClient = openNativeCodex,
}) {
  return async envelope => {
    if (!valid(envelope) || envelope.issuer !== issuer || envelope.subject !== subject
        || envelope.hostId !== hostId) throw denied();
    const assertCurrent = async () => {
      if (!isCurrent()) throw denied();
      const route = await communications.route({inbox_id: envelope.inbox_id});
      if (!isCurrent() || !route || !routeFields.every(field => route[field] === envelope[field])
        || (route.host_id !== undefined && route.host_id !== null && route.host_id !== hostId)) throw denied();
      if (!statesFor(envelope.operation).includes(route.state)) throw fail('inbox_unavailable');
      if (typeof route.member !== 'string' || route.member.length > 200) throw unavailable();
      return route;
    };
    await assertCurrent();
    // Native readback can load a saved thread for its scoped account check.
    // It cannot create a thread or submit a turn.
    const client = await openCodexClient({assertCurrent});
    try {
      const {thread} = await client.read(envelope.thread_id);
      if (thread?.id !== envelope.thread_id) throw denied();
      return proofFor(envelope, await assertCurrent());
    } finally {
      await client.close();
    }
  };
}

function signingKey() {
  const dir = process.env.CREDENTIALS_DIRECTORY;
  if (!dir) throw unavailable();
  return createPrivateKey(readFileSync(join(dir, credentialName)));
}

export function createCommunicationsValidationHandler({
  issuer, subject, hostId, peer, isCurrent, readback,
  readRoutes, readSigningKey = signingKey, readPeerKey, send = sendPrivateBroker,
}) {
  const check = envelope => {
    if (!valid(envelope)) throw fail('invalid_request', 400);
    if (!isCurrent() || envelope.issuer !== issuer || envelope.subject !== subject) throw denied();
  };
  const selectRoute = envelope => {
    const routes = readRoutes();
    const route = routes.find(r => r.hostId === envelope.hostId && r.subject === subject);
    if (!route) throw denied();
    return route;
  };
  const forward = async envelope => {
    const route = selectRoute(envelope);
    const token = await new SignJWT({request: envelope})
      .setProtectedHeader({alg: 'EdDSA', typ: assertionType})
      .setIssuer(serviceIssuer).setAudience(audience(route.hostId)).setSubject(subject)
      .setIssuedAt().setExpirationTime(`${assertionSeconds}s`).sign(readSigningKey());
    const {statusCode, body} = await send(route)({
      request: {
        path: communicationsValidationEndpoint, method: 'POST', body: token,
        headers: {'content-type': 'application/jwt', 'content-length': Buffer.byteLength(token)},
      },
      timeoutMs: operations.upstreamTimeoutMs, maxResponseBytes: 2048,
    });
    if (!isCurrent()) throw denied();
    const latest = selectRoute(envelope);
    if (latest.connectionRef !== route.connectionRef || latest.address !== route.address || latest.port !== route.port) {
      throw denied();
    }
    const proof = JSON.parse(body);
    if (statusCode === 403) throw fail(proof.status === 'inbox_unavailable' ? 'inbox_unavailable' : 'not_authorised');
    if (statusCode !== 200 || !proofMatches(proof, envelope)) throw unavailable();
    return proof;
  };
  const receive = async token => {
    if (!readPeerKey) throw denied();
    let payload, key;
    try {
      key = readPeerKey();
      ({payload} = await jwtVerify(token, createPublicKey(key), {
        algorithms: ['EdDSA'], typ: assertionType, issuer: serviceIssuer,
        audience: audience(hostId), subject, maxTokenAge: assertionSeconds,
        requiredClaims: ['iat', 'exp', 'sub'],
      }));
      if (payload.exp <= payload.iat || payload.exp - payload.iat > assertionSeconds) throw denied();
    } catch { throw denied(); }
    const envelope = payload.request;
    check(envelope);
    if (envelope.hostId !== hostId) throw denied();
    const proof = await readback(envelope);
    if (!isCurrent() || !Buffer.from(key).equals(Buffer.from(readPeerKey()))) throw denied();
    return proof;
  };
  return async (req, res) => {
    if (req.url !== communicationsValidationEndpoint) return false;
    const reply = (code, value) => {
      res.writeHead(code, {'content-type': 'application/json', 'cache-control': 'no-store'});
      res.end(JSON.stringify(value));
      return true;
    };
    const address = req.socket.remoteAddress;
    if (req.method !== 'POST' || !isCurrent()
        || (peer ? address !== peer && address !== `::ffff:${peer}` : address)) {
      return reply(403, {status: 'not_authorised'});
    }
    try {
      if (req.headers['content-type'] !== (peer ? 'application/jwt' : 'application/json')) {
        throw fail('invalid_request', 400);
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4096) return reply(413, {status: 'invalid_request'});
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks).toString('utf8');
      if (peer) return reply(200, await receive(body));
      let envelope;
      try { envelope = JSON.parse(body); } catch { throw fail('invalid_request', 400); }
      check(envelope);
      return reply(200, await (envelope.hostId === hostId ? readback(envelope) : forward(envelope)));
    } catch (error) {
      const status = ['invalid_request', 'not_authorised', 'inbox_unavailable'].includes(error.status)
        ? error.status : error.code === 'not_authorised' || error.code === 'wrong_native_destination'
          ? 'not_authorised' : 'native_validation_unavailable';
      const code = status === 'invalid_request' ? (error.status === status ? error.code : 400)
        : status === 'native_validation_unavailable' ? 503 : 403;
      return reply(code, {status});
    }
  };
}

export function memberCommunicationsValidation({policy, member, peer, hostId, isCurrent}) {
  const binding = {issuer: policy.issuer, subject: member.subject, hostId, isCurrent};
  return createCommunicationsValidationHandler({
    ...binding, peer,
    readback: createNativeCodexReadback(binding),
    readRoutes: () => loadHostRoutes(policy, undefined, {localHostId: hostId}),
    readPeerKey: () => readTrustedPolicyFile(`/etc/atlas-codex/communications-validation.${member.username}.pub`, {maxBytes: 4096}),
  });
}
