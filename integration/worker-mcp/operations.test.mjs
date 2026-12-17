import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operations,parseOperations} from './operations.mjs';
test('operational deadlines are editable, immutable and validated',()=>{
    assert.equal(operations.runtimeStatusTimeoutMs,25000);
    assert.equal(parseOperations({...operations,runtimeStatusTimeoutMs:20000}).runtimeStatusTimeoutMs,20000);
    for(const change of [{runtimeStatusTimeoutMs:0},{requestTimeoutMs:1},{authenticationTimeoutMs:'3000'},
      {upstreamTimeoutMs:1000},{unknown:true},{headersTimeoutMs:120001}])
        assert.throws(()=>parseOperations({...operations,...change}));
    assert.ok(Object.isFrozen(operations));
});
