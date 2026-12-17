// Operational tuning only. Never accepts caller-supplied policy or alters
// authentication, authority, project scope, sandbox, or provider admission.
import {readFileSync} from 'node:fs';
export function parseOperations(value) {
    const keys=['authenticationTimeoutMs','nativeReadTimeoutMs','commissionRpcTimeoutMs',
        'runtimeStatusTimeoutMs','upstreamTimeoutMs','requestTimeoutMs','headersTimeoutMs'];
    if(!value||typeof value!=='object'||Array.isArray(value)||
       Object.keys(value).length!==keys.length||
       !keys.every(k=>Number.isSafeInteger(value[k])&&value[k]>=100&&value[k]<=120000))
        throw Error('Invalid operations policy');
    if(value.headersTimeoutMs>value.requestTimeoutMs||
       value.runtimeStatusTimeoutMs+value.authenticationTimeoutMs*2>=value.upstreamTimeoutMs||
       value.upstreamTimeoutMs>=value.requestTimeoutMs)throw Error('Inconsistent operation deadlines');
    return Object.freeze(Object.fromEntries(keys.map(k=>[k,value[k]])));
}
// Operator-owned file, read at service start. Existing bundled defaults are
// unchanged; a deployment can replace them without changing the executable.
export const operations=parseOperations(JSON.parse(readFileSync(
    process.env.CODEX_WORKER_OPERATIONS_FILE||new URL('./operations.json',import.meta.url),'utf8')));
