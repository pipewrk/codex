// Native worker MCP tool handlers. The estate transport must supply a verified
// Pocket ID caller and resolve the current native assignment/resource grant.
// No credential selector or generic RPC proxy.
import {commissionTool} from "./commission.mjs";
import {createHash} from 'node:crypto';

const definitions = [
    {
        name: 'worker_list',
        description: 'List native workers explicitly visible under the current authorised assignment. Returns lifecycle metadata, not private conversation content.',
        inputSchema: {type:'object',properties:{},additionalProperties:false},
    },
    {
        name: 'worker_usage',
        description: 'Read the native ordinary entitlement for one assigned worker. Unknown or exhausted capacity is not a placement recommendation. No inference is submitted.',
        inputSchema: {type:'object',properties:{threadId:{type:'string',format:'uuid'}},required:['threadId'],additionalProperties:false},
    },
].map(t=>({...t,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}));

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fingerprint = id => typeof id==='string'&&id.length ? createHash('sha256').update(id).digest('hex').slice(0,16):null;
const boundedString = v=>typeof v==='string'?v.slice(0,128):null;
const finite = v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const fail = ()=>({isError:true,content:[{type:'text',text:'Worker resource unavailable or not authorised.'}]});
const result = structuredContent=>({content:[{type:'text',text:JSON.stringify(structuredContent)}],structuredContent,isError:false});

export function createWorkerTools({resolveGrant,readNative,mayCommission,commission,now=Date.now}) {
    // Both injected functions belong to the trusted estate activation layer,
    // not to MCP request arguments or unverified client metadata.
    async function grant(caller) {
        if(!caller||typeof caller.issuer!=='string'||typeof caller.subject!=='string'||!caller.subject)throw Error('unverified caller');
        const g=await resolveGrant(caller);
        if(!g||g.issuer!==caller.issuer||g.subject!==caller.subject||
            typeof g.assignmentId!=='string'||!g.assignmentId||
            typeof g.nativeBinding!=='string'||!g.nativeBinding||
            !Number.isSafeInteger(g.expiresAt)||g.expiresAt<=now()||
            !Array.isArray(g.permissions)||!Array.isArray(g.workers)||g.workers.length>100)throw Error('grant unavailable');
        const ids=new Set();
        for(const w of g.workers){
            if(typeof w.threadId!=='string'||!uuid.test(w.threadId)||ids.has(w.threadId)||!/^[0-9a-f]{16}$/.test(w.accountFingerprint))throw Error('invalid native binding');
            ids.add(w.threadId);
        }
        return g;
    }
    async function recheck(caller,previous,permission,worker) {
        const current=await grant(caller);
        if(current.assignmentId!==previous.assignmentId||current.nativeBinding!==previous.nativeBinding||
            !current.permissions.includes(permission)||
            (worker&&!current.workers.some(w=>w.threadId===worker.threadId&&w.accountFingerprint===worker.accountFingerprint)))throw Error('grant changed');
        return current;
    }
    return {
        async listTools(caller) {
            let g;
            try{g=await grant(caller)}catch{/* No current read grant. Commission permission is independently resolved. */}
            const visible=definitions.filter(t=>g?.permissions.includes(t.name==='worker_list'?'workers:read':'workers:usage'));
            if(commission&&mayCommission&&await mayCommission(caller)===true)visible.push(commissionTool);
            return {tools:visible.map(t=>structuredClone(t))};
        },
        async callTool(caller,{name,arguments:args={}}={}) {
            try {
                if(!args||typeof args!=='object'||Array.isArray(args))return fail();
                if(name==='worker_commission'&&commission&&mayCommission&&await mayCommission(caller)===true)
                    return await commission(caller,args);
                const g=await grant(caller);
                if(name==='worker_list'&&Object.keys(args).length===0&&g.permissions.includes('workers:read')){
                    const workers=[];
                    for(const w of g.workers){
                        await recheck(caller,g,'workers:read',w);
                        const r=await readNative(g.nativeBinding,'thread/read',{threadId:w.threadId,includeTurns:false});
                        await recheck(caller,g,'workers:read',w);
                        if(r?.thread?.id!==w.threadId)throw Error('native thread mismatch');
                        const t=r.thread;
                        // Never return cwd, preview, turns, paths, Git metadata,
                        // raw session IDs, arbitrary status payloads or config.
                        workers.push({threadId:w.threadId,model:boundedString(t.model),reasoningEffort:boundedString(t.reasoningEffort),
                            status:boundedString(t.status?.type),updatedAt:finite(t.updatedAt)});
                    }
                    const finalGrant=await recheck(caller,g,'workers:read');
                    if(g.workers.some(w=>!finalGrant.workers.some(v=>v.threadId===w.threadId&&v.accountFingerprint===w.accountFingerprint)))throw Error('grant changed');
                    return result({assignmentId:g.assignmentId,workers});
                }
                if(name==='worker_usage'&&Object.keys(args).length===1&&typeof args.threadId==='string'&&uuid.test(args.threadId)&&g.permissions.includes('workers:usage')){
                    const w=g.workers.find(w=>w.threadId===args.threadId);
                    if(!w)return fail();
                    await recheck(caller,g,'workers:usage',w);
                    const r=await readNative(g.nativeBinding,'account/rateLimits/read',{threadId:w.threadId,excludeResetCreditDetails:true});
                    await recheck(caller,g,'workers:usage',w);
                    if(fingerprint(r?.accountId)!==w.accountFingerprint)throw Error('native account mismatch');
                    const rate=r.rateLimits??{};
                    const ordinary=typeof r.ordinaryUsageAllowed==='boolean'?r.ordinaryUsageAllowed:null;
                    const window=v=>v?{usedPercent:finite(v.usedPercent),windowDurationMins:finite(v.windowDurationMins),resetsAt:finite(v.resetsAt)}:null;
                    return result({assignmentId:g.assignmentId,threadId:w.threadId,ordinaryUsageAllowed:ordinary,
                        status:ordinary===false?'ordinary_blocked':ordinary===null?'unknown':rate.spendControlReached===true?'spend_control_blocked':'ordinary_allowed',
                        primary:window(rate.primary),secondary:window(rate.secondary),observedAt:new Date(now()).toISOString()});
                }
            } catch {
                // Native errors may quote private paths, account details or
                // configuration. Do not relay them to the external caller.
            }
            return fail();
        }
    };
}
