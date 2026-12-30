import test from 'node:test';
import assert from 'node:assert/strict';
import {createRemoteJWKSet,customFetch,exportJWK,generateKeyPair,SignJWT} from 'jose';
import {operations} from './operations.mjs';
import {createPocketIdAuthenticator} from './pocket-id-auth.mjs';
import {parseIdentityPolicy} from './identity-policy.mjs';
const policy=parseIdentityPolicy(JSON.stringify({schemaVersion:1,issuer:'https://id.fixture.invalid',resource:'https://codex.fixture.invalid/mcp',permission:'urn:fixture:codex:workers',requiredGroup:'fixture-admin',clients:['https://chatgpt.com/oauth/client.json','https://chatgpt.com/oauth/codex/client.json'],members:[{username:'fixture',uid:1001,subject:'test-subject'}]}));
const {issuer,resource,scopes}=policy;
const {privateKey,publicKey}=await generateKeyPair('RS256');
const ctx={issuer,resource,scopes};
const now=Math.floor(Date.now()/1000);
const claims={iss:issuer,aud:[issuer,resource],sub:'test-subject',iat:now,exp:now+300,jti:'fixture',client_id:'https://chatgpt.com/oauth/client.json',scope:scopes.join(' ')};
const issue=(changes={},type='at+jwt')=>new SignJWT({...claims,...changes}).setProtectedHeader({alg:'RS256',typ:type}).sign(privateKey);
const auth=(groups=['fixture-admin'],sub='test-subject')=>createPocketIdAuthenticator({policy,isCurrent:()=>true,keys:publicKey,fetcher:async()=>Response.json({sub,groups})});
test('stalled shared key response fails closed and a later request reloads once', {timeout:operations.authenticationTimeoutMs+5000}, async()=>{
  const jwk=await exportJWK(publicKey);
  let loads=0,checks=0;
  const verify=createPocketIdAuthenticator({
    policy,isCurrent:()=>true,reportUnavailable:true,
    createKeys:()=>createRemoteJWKSet(new URL('/keys',issuer),{
      timeoutDuration:operations.authenticationTimeoutMs,
      [customFetch]:async()=>++loads===1
        ? new Response(new ReadableStream({}))
        : Response.json({keys:[jwk]}),
    }),
    fetcher:async()=>{checks++;return Response.json({sub:claims.sub,groups:['fixture-admin']})},
  });
  const token=await issue();
  await Promise.all([1,2].map(()=>assert.rejects(verify(token,ctx),{name:'AuthenticationUnavailable'})));
  assert.equal(loads,1);
  assert.equal(checks,0);
  assert.deepEqual(await verify(token,ctx),{issuer,subject:claims.sub});
  assert.equal(loads,2);
  assert.equal(checks,1);
});
test('exact individual resource and stable admitted clients',async()=>{
  for(const client_id of ['https://chatgpt.com/oauth/client.json','https://chatgpt.com/oauth/codex/client.json'])
    assert.deepEqual(await auth()(await issue({client_id}),ctx),{issuer,subject:'test-subject'});
});
test('foreign resource, scope, issuer, client, expired or future token denied',async()=>{
  for(const changes of [
    {aud:[issuer,'https://ops.realtasia.sg/mcp']},{aud:[issuer,resource,'extra']},{aud:resource},
    {scope:'openid groups'},{iss:'https://wrong.invalid'},{client_id:'unknown'},
    {exp:now-100},{iat:now+100},{jti:''}])
    assert.equal(await auth()(await issue(changes),ctx),null);
  assert.equal(await auth()(await issue({},'JWT'),ctx),null);
  assert.equal(await auth()(await issue(),{...ctx,resource:'https://ops.realtasia.sg/mcp'}),null);
});
test('current membership, caller identity and UserInfo availability are authoritative',async()=>{
  const token=await issue();
  assert.equal(await auth([])(token,ctx),null);
  assert.equal(await auth(['fixture-admin'],'other')(token,ctx),null);
  const refused=createPocketIdAuthenticator({policy,isCurrent:()=>true,keys:publicKey,fetcher:async()=>new Response('',{status:401})});
  assert.equal(await refused(token,ctx),null);
});

test('policy withdrawal during UserInfo fails closed',async()=>{
  let current=true;
  const verify=createPocketIdAuthenticator({policy,isCurrent:()=>current,keys:publicKey,
      fetcher:async()=>{current=false;return Response.json({sub:'test-subject',groups:['fixture-admin']})}});
  assert.equal(await verify(await issue(),ctx),null);
});

test('dedicated runner scope is separate from general native worker grants',async()=>{
 const p={...policy,runner:{clientId:'fixture-runner',permission:'urn:fixture:runner',scopes:['openid','groups','urn:fixture:runner']}};
 const verify=createPocketIdAuthenticator({policy:p,isCurrent:()=>true,keys:publicKey,fetcher:async()=>Response.json({sub:'test-subject',groups:['fixture-admin']})});
 assert.deepEqual(await verify(await issue({client_id:'fixture-runner',scope:p.runner.scopes.join(' ')}),ctx),{issuer,subject:'test-subject',runner:true});
 assert.equal(await verify(await issue({client_id:'fixture-runner',scope:scopes.join(' ')}),ctx),null);
 assert.equal(await verify(await issue({client_id:'fixture-runner',scope:[...p.runner.scopes,policy.permission].join(' ')}),ctx),null);
 assert.equal(await verify(await issue({scope:p.runner.scopes.join(' ')}),ctx),null);
});
