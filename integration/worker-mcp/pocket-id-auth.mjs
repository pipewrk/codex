import {operations} from './operations.mjs';
// Resource-specific workforce authentication. Never accept a Termix, Mail or
// generic identity token as a Codex resource token.
import { createRemoteJWKSet, jwtVerify } from 'jose';

export const issuer = 'https://id.realtasia.sg';
export const resource = 'https://codex.realtasia.sg/mcp';
export const permission = 'urn:realtasia:codex:workers';
export const scopes = Object.freeze(['openid', 'groups', permission]);
const clients = new Set([
  'https://chatgpt.com/oauth/client.json',
  'https://chatgpt.com/oauth/codex/client.json',
]);

export function createPocketIdAuthenticator({
  keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer), { timeoutDuration: operations.authenticationTimeoutMs }),
  fetcher = fetch,
} = {}) {
  return async function authenticate(token, context) {
    try {
      if (context?.resource !== resource || context?.issuer !== issuer ||
          !Array.isArray(context?.scopes) || !scopes.every(s => context.scopes.includes(s)) ||
          typeof token !== 'string' || token.length > 16384) return null;
      const { payload, protectedHeader } = await jwtVerify(token, keys, {
        issuer, audience: resource, algorithms: ['RS256'],
        requiredClaims: ['sub', 'iat', 'exp', 'jti', 'client_id'],
        clockTolerance: 30,
      });
      const now = Math.floor(Date.now()/1000);
      if (protectedHeader.typ !== 'at+jwt' ||
          !Array.isArray(payload.aud) || payload.aud.length !== 2 ||
          !payload.aud.includes(resource) || !payload.aud.includes(issuer) ||
          typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255 ||
          typeof payload.jti !== 'string' || !payload.jti ||
          typeof payload.iat !== 'number' || payload.iat > now + 30 ||
          !clients.has(payload.client_id)) return null;
      const held = typeof payload.scope === 'string' ? payload.scope.split(/\s+/) :
        Array.isArray(payload.scp) ? payload.scp : [];
      if (!scopes.every(s => held.includes(s))) return null;
      const response = await fetcher(new URL('/api/oidc/userinfo', issuer), {
        headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
        signal: AbortSignal.timeout(operations.authenticationTimeoutMs),
        redirect: 'error',
      });
      if (!response.ok) return null;
      const identity = await response.json();
      if (identity?.sub !== payload.sub || !Array.isArray(identity.groups) ||
          !identity.groups.includes('termix-admin')) return null;
      // This is authentication only. Native assignment resolution controls
      // tool eligibility and all execution; do not derive grants from groups.
      return { issuer, subject: payload.sub };
    } catch { return null; }
  };
}
