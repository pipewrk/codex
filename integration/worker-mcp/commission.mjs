import {operations} from './operations.mjs';
// The host's existing assignment authority owns the attempt claim and receipts.
// This adapter does not allocate accounts, maintain a second task ledger,
// retry uncertain submissions, or relax the native execution boundary.
import {createHash} from 'node:crypto';
import {createConnection} from 'node:net';
import WS from 'ws';
import {usageState} from './usage-state.mjs';
const policyDigest=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const assignment=/^[A-Za-z0-9][A-Za-z0-9_./:-]{0,299}$/;
const fp=id=>typeof id==='string'&&id.length?createHash('sha256').update(id).digest('hex').slice(0,16):null;
export const commissionTool={
    name:'worker_commission',
    description:'Commission one existing authorised engineering assignment in its already assigned native runtime. Returns native thread and turn receipt, not completion. Reuse the same requestId to reconcile an uncertain submission; do not retry under another account.',
    inputSchema:{type:'object',properties:{assignmentId:{type:'string',description:'Authoritative assignment reference'},requestId:{type:'string',format:'uuid',description:'Stable idempotency reference for this commissioning attempt'}},required:['assignmentId','requestId'],additionalProperties:false},
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};
const receiptStatuses = new Set(['claiming','creating','thread_created','submitting','accepted',
    'runtime_unavailable','account_mismatch','ordinary_blocked','usage_unknown','spend_control_blocked',
    'effective_scope_mismatch','reconciliation_required','blocked','not_authorised']);
const response=r=>({structuredContent:r,content:[{type:'text',text:JSON.stringify(r)}],isError:r.status!=='accepted'});
function openRpc(socket,timeoutMs){
    const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket),maxPayload:4*1024*1024,handshakeTimeout:timeoutMs});
    const pending=new Map();let seq=0;
    const closed=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Native transport closed'))}pending.clear()};
    ws.on('error',closed);ws.on('close',closed);
    ws.on('message',raw=>{
        let m;try{m=JSON.parse(raw)}catch{return ws.terminate()}
        if(m.method){
            if(m.id!==undefined)ws.send(JSON.stringify({id:m.id,error:{code:-32000,message:'No manual approval granted by commissioning adapter'}}));
            return;
        }
        const p=pending.get(m.id);
        if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error('Native request rejected')):p.resolve(m.result)}
    });
    return {
        async initialize(){
            await new Promise((resolve,reject)=>{
                ws.once('open',resolve);ws.once('error',reject);
            });
            await this.rpc('initialize',{clientInfo:{name:'estate-worker-commission',version:'1.0.0'},capabilities:{experimentalApi:true}});
            ws.send(JSON.stringify({method:'initialized'}));
        },
        rpc(method,params){
            return new Promise((resolve,reject)=>{
                if(ws.readyState!==WS.OPEN)return reject(Error('Native transport closed'));
                const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Native request timeout'))},timeoutMs);
                pending.set(id,{resolve,reject,timer});
                ws.send(JSON.stringify({id,method,params}));
            });
        },
        close(){ws.terminate()}
    };
}
function validGrant(g,caller,args,now){
    return g&&g.issuer===caller.issuer&&g.subject===caller.subject&&g.assignmentId===args.assignmentId&&
        g.requestId===args.requestId&&g.permission==='workers:commission'&&
        g.operation==='engineering:read'&&typeof g.nativeBinding==='string'&&g.nativeBinding.length>0&&
        typeof g.revision==='string'&&g.revision.length>0&&
        typeof g.policyRevision==='string'&&policyDigest.test(g.policyRevision)&&
        typeof g.cwd==='string'&&g.cwd.startsWith('/')&&typeof g.brief==='string'&&g.brief.length>0&&g.brief.length<=64000&&
        typeof g.accountFingerprint==='string'&&/^[0-9a-f]{16}$/.test(g.accountFingerprint)&&
        Number.isSafeInteger(g.expiresAt)&&g.expiresAt>now();
}
const stableFields=['issuer','subject','assignmentId','requestId','permission','operation','nativeBinding','revision','policyRevision','cwd','brief','accountFingerprint'];

export function createCommissioner({claimAttempt,revalidate,recordReceipt,resolveRuntime,now=Date.now,timeoutMs=operations.commissionRpcTimeoutMs}) {
    // claimAttempt must perform the existing authority's atomic claim.
    // A repeat returns the existing receipt, never another claim. A claim
    // that cannot be reconciled after interruption remains uncertain.
    return async function commission(caller,args){
        if(!caller?.issuer||!caller?.subject||!args||Object.keys(args).length!==2||
            typeof args.assignmentId!=='string'||!assignment.test(args.assignmentId)||
            typeof args.requestId!=='string'||!uuid.test(args.requestId))
            return response({status:'not_authorised'});
        let g,client,phase='claiming',receipt={assignmentId:args.assignmentId,requestId:args.requestId,threadId:null,turnId:null,assignmentRevision:null,policyRevision:null};
        const persist=async status=>{
            receipt={...receipt,status};
            await recordReceipt(caller,g,structuredClone(receipt));
        };
        try{
            const claim=await claimAttempt(caller,args);
            if(claim?.kind==='existing'){
                const r=claim.receipt;
                if(!r||r.assignmentId!==args.assignmentId||r.requestId!==args.requestId)throw Error('invalid receipt');
                const threadId=typeof r.threadId==='string'&&uuid.test(r.threadId)?r.threadId:null;
                const turnId=typeof r.turnId==='string'&&r.turnId.length>0?r.turnId:null;
                let status=receiptStatuses.has(r.status)?r.status:'reconciliation_required';
                const assignmentRevision=typeof r.assignmentRevision==='string'&&r.assignmentRevision?r.assignmentRevision:null;
                const policyRevision=typeof r.policyRevision==='string'&&policyDigest.test(r.policyRevision)?r.policyRevision:null;
                if(status==='accepted'&&(!threadId||!turnId||!assignmentRevision||!policyRevision))status='reconciliation_required';
                return response({...receipt,threadId,turnId,status,assignmentRevision,policyRevision});
            }
            if(claim?.kind!=='claimed'||!validGrant(claim.grant,caller,args,now))return response({status:'not_authorised'});
            g=Object.freeze({...claim.grant});
            receipt={...receipt,assignmentRevision:g.revision,policyRevision:g.policyRevision};
            const checkGrant=async()=>{
                const current=await revalidate(caller,g);
                if(!validGrant(current,caller,args,now)||stableFields.some(k=>current[k]!==g[k]))
                    throw Error('assignment authority changed');
            };
            await checkGrant();
            // Runtime resolver is the trusted estate boundary: it must
            // actually enforce the assigned project/Unix/native permissions.
            // A personal daemon with broad access is not an assignment runtime.
            // The canonical resolver must attest the effective native policy
            // of this assignment runtime, not echo the requested revision.
            // Re-observe it at each effect boundary; no client policy override.
            const matchesRuntime=rt=>rt&&rt.nativeBinding===g.nativeBinding&&rt.ordinaryUsageOnly===true&&rt.assignmentScoped===true&&
                rt.effectivePolicyRevision===g.policyRevision&&typeof rt.socket==='string'&&rt.socket.startsWith('/')&&rt.socket.endsWith('.sock');
            const rt=await resolveRuntime(g);
            if(!matchesRuntime(rt)){
                await persist('runtime_unavailable');return response(receipt);
            }
            const socket=rt.socket;
            const checkRuntime=async()=>{
                const current=await resolveRuntime(g);
                if(!matchesRuntime(current)||current.socket!==socket)throw Error('runtime policy or binding changed');
            };
            const checkAuthority=async()=>{await checkRuntime();await checkGrant()};
            client=openRpc(socket,timeoutMs);
            await client.initialize();
            async function usage(threadId){
                const r=await client.rpc('account/rateLimits/read',{...(threadId?{threadId}:{}),excludeResetCreditDetails:true});
                if(fp(r?.accountId)!==g.accountFingerprint)return 'account_mismatch';
                const {status}=usageState(r);
                return status==='ordinary_allowed'?null:status==='unknown'?'usage_unknown':status;
            }
            let denial=await usage();
            if(denial){await persist(denial);return response(receipt)}
            await checkAuthority();
            phase='creating';await persist('creating');
            await checkAuthority();
            const t=await client.rpc('thread/start',{cwd:g.cwd,
                approvalPolicy:'on-request',approvalsReviewer:'auto_review',sandbox:'read-only',ephemeral:false});
            if(!uuid.test(t?.thread?.id??''))throw Error('invalid native thread');
            receipt.threadId=t.thread.id;phase='created';await persist('thread_created');
            if(t.cwd!==g.cwd||typeof t.model!=='string'||!t.model||
                t.approvalPolicy!=='on-request'||t.approvalsReviewer!=='auto_review'||
                t.sandbox?.type!=='readOnly'||t.sandbox?.networkAccess!==false){
                await persist('effective_scope_mismatch');return response(receipt);
            }
            denial=await usage(receipt.threadId);
            if(denial){await persist(denial);return response(receipt)}
            await checkAuthority();
            // Persist submission intent before the native effect; a lost
            // response requires reconciliation through native thread history.
            phase='submitting';await persist('submitting');
            await checkAuthority();
            const turn=await client.rpc('turn/start',{threadId:receipt.threadId,clientUserMessageId:args.requestId,
                input:[{type:'text',text:g.brief}]});
            if(typeof turn?.turn?.id!=='string'||!turn.turn.id)throw Error('invalid native turn');
            receipt.turnId=turn.turn.id;phase='accepted';await persist('accepted');
            return response(receipt);
        }catch{
            const status=phase==='creating'||phase==='created'||phase==='submitting'||phase==='accepted'?'reconciliation_required':'blocked';
            if(g){try{await persist(status)}catch{/* Authority retains the original claim; never repeat the effect. */}}
            return response({...receipt,status});
        }finally{client?.close()}
    };
}
