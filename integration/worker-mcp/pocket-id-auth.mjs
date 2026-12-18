import {operations} from './operations.mjs';
// Resource-specific workforce authentication. Never accept a Termix, Mail or
// generic identity token as a Codex resource token.
import { createRemoteJWKSet, jwtVerify } from 'jose';

export function createPocketIdAuthenticator({
  policy, isCurrent,
  keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', policy.issuer), { timeoutDuration: operations.authenticationTimeoutMs }),
  fetcher = fetch,
} = {}) {
  if(typeof isCurrent!=='function')throw Error('Identity policy currentness check required');
  const {issuer,resource,scopes,requiredGroup}=policy;
  const clients=new Set(policy.clients);
  return async function authenticate(token, context) {
    try {
      if (!isCurrent() || context?.resource !== resource || context?.issuer !== issuer ||
          !Array.isArray(context?.scopes) || context.scopes.length!==scopes.length || !scopes.every(s => context.scopes.includes(s)) ||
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
          !clients.has(payload.client_id)&&payload.client_id!==policy.runner?.clientId) return null;
      const held = typeof payload.scope === 'string' ? payload.scope.split(/\s+/) :
        Array.isArray(payload.scp) ? payload.scp : [];
      const runner=Boolean(policy.runner&&payload.client_id===policy.runner.clientId);
      if (!(runner?policy.runner.scopes:scopes).every(s => held.includes(s))) return null;
      if(runner&&held.includes(policy.permission))return null;
      const response = await fetcher(new URL('/api/oidc/userinfo', issuer), {
        headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
        signal: AbortSignal.timeout(operations.authenticationTimeoutMs),
        redirect: 'error',
      });
      if (!response.ok) return null;
      const identity = await response.json();
      if (identity?.sub !== payload.sub || !Array.isArray(identity.groups) ||
          !identity.groups.includes(requiredGroup) || !isCurrent()) return null;
      // This is authentication only. Native assignment resolution controls
      // tool eligibility and all execution; do not derive grants from groups.
      return { issuer, subject: payload.sub, ...(runner?{runner:true}:{}) };
    } catch { return null; }
  };
}
