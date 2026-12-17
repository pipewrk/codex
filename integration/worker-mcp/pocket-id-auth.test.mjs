import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPair,SignJWT} from 'jose';
import {createPocketIdAuthenticator,issuer,resource,scopes} from './pocket-id-auth.mjs';
const {privateKey,publicKey}=await generateKeyPair('RS256');
const ctx={issuer,resource,scopes};
const now=Math.floor(Date.now()/1000);
const claims={iss:issuer,aud:[issuer,resource],sub:'test-subject',iat:now,exp:now+300,jti:'fixture',client_id:'https://chatgpt.com/oauth/client.json',scope:scopes.join(' ')};
const issue=(changes={},type='at+jwt')=>new SignJWT({...claims,...changes}).setProtectedHeader({alg:'RS256',typ:type}).sign(privateKey);
const auth=(groups=['termix-admin'],sub='test-subject')=>createPocketIdAuthenticator({keys:publicKey,fetcher:async()=>Response.json({sub,groups})});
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
  assert.equal(await auth(['termix-admin'],'other')(token,ctx),null);
  const refused=createPocketIdAuthenticator({keys:publicKey,fetcher:async()=>new Response('',{status:401})});
  assert.equal(await refused(token,ctx),null);
});
