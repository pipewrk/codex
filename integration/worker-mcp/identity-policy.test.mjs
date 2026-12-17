import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseIdentityPolicy,memberForUser,memberForSubject,brokerSocket} from './identity-policy.mjs';
const source={schemaVersion:1,issuer:'https://id.fixture.invalid',resource:'https://codex.fixture.invalid/mcp',
  permission:'urn:fixture:codex:workers',requiredGroup:'fixture-admin',clients:['https://client.fixture.invalid/client.json'],
  members:[{username:'worker',uid:1001,subject:'one'},{username:'reviewer',uid:1002,subject:'two'}]};
const parse=v=>parseIdentityPolicy(JSON.stringify(v));
test('one validated immutable mapping serves ingress and local broker',()=>{
  const p=parse(source);
  const worker=memberForSubject(p,'one');
  assert.equal(worker,memberForUser(p,{username:'worker',uid:1001}));
  assert.equal(brokerSocket(worker),'/run/atlas-codex-mcp/worker.sock');
  assert.equal(memberForUser(p,{username:'worker',uid:1002}),undefined);
  assert.equal(memberForSubject(p,'foreign'),undefined);
  assert.ok(Object.isFrozen(worker)&&Object.isFrozen(p.members));
  const revised=parse({...source,members:source.members.slice(1)});
  assert.notEqual(p.revision,revised.revision);
  assert.equal(memberForSubject(revised,'one'),undefined);
});
test('ambiguous or unsafe identity deployment documents rejected',()=>{
  for(const change of [
    {issuer:'http://id.fixture.invalid'},
    {resource:'https://codex.fixture.invalid/mcp?extra=1'},
    {permission:'openid'},
    {clients:['https://user:pass@client.fixture.invalid/client.json']},
    {members:[...source.members,{username:'other',uid:1001,subject:'three'}]},
    {members:[...source.members,{username:'other',uid:1003,subject:'one'}]},
    {members:[{username:'../root',uid:1001,subject:'one'}]},
    {members:[{username:'root',uid:0,subject:'one'}]},
    {members:[{...source.members[0],socket:'/tmp/other.sock'}]},
    {extra:true}
  ])assert.throws(()=>parse({...source,...change}));
});

test('inventory readers must be explicitly enrolled; no default administrative expansion',()=>{
  assert.deepEqual(parse(source).inventoryReaders,[]);
  assert.deepEqual(parse({...source,inventoryReaders:['one']}).inventoryReaders,['one']);
  assert.throws(()=>parse({...source,inventoryReaders:['foreign']}));
  assert.throws(()=>parse({...source,inventoryReaders:['one','one']}));
});
