// Local coordinator-to-member collaboration. The root-owned broker socket
// admits only the estate ingress service; the sponsor authenticates as
// themselves. No recipient bearer, inference login or runner grant is used.
import {request} from 'node:http';
import {operations} from './operations.mjs';
import {createMemberActivity} from './member-activity.mjs';
const endpoint='/internal/workforce-collaboration';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const str=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n;
export function collaborationTransport({socketPath,token}){
 return envelope=>new Promise((resolve,reject)=>{
  const body=JSON.stringify(envelope);
  const req=request({socketPath,path:endpoint,method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json','content-length':Buffer.byteLength(body)},signal:AbortSignal.timeout(operations.upstreamTimeoutMs)},res=>{
   let n=0;const chunks=[];res.on('data',c=>{n+=c.length;if(n>2*1024*1024)res.destroy(Error('collaboration response too large'));else chunks.push(c)});
   res.on('error',reject);res.on('end',()=>{try{if(res.statusCode!==200)throw Error('collaboration rejected');resolve(JSON.parse(Buffer.concat(chunks)));}catch(e){reject(e);}});
  });req.on('error',reject);req.end(body);
 });
}
export function createCollaborationHandler({issuer,subject,memberName,store,isCurrent,authenticate,activityFactory=opts=>createMemberActivity(opts)}){
 return async(req,res)=>{
  if(req.url!==endpoint)return false;
  const reply=(status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));return true;};
  // This endpoint is never served on the HTTP ingress or remote TCP peers.
  if(req.socket.remoteAddress||req.method!=='POST'||!isCurrent())return reply(403,{status:'not_authorised'});
  try{
   const raw=req.headers.authorization;
   if(typeof raw!=='string'||!/^Bearer [A-Za-z0-9._~-]+$/.test(raw)||raw.length>16391||req.headersDistinct?.authorization?.length>1)return reply(403,{status:'not_authorised'});
   const actor=await authenticate(raw.slice(7));
   if(actor?.issuer!==issuer||actor.runner||!isCurrent())return reply(403,{status:'not_authorised'});
   let n=0;const chunks=[];for await(const c of req){n+=c.length;if(n>32768)return reply(413,{status:'invalid_request'});chunks.push(c);}
   const v=JSON.parse(Buffer.concat(chunks));
   if(!exact(v,['authority','operation','arguments'])||!exact(v.authority,['sessionId','requestId','sender','recipient','projectRef','threadId','turnId','accountRef'])||!['activity','steer'].includes(v.operation))return reply(403,{status:'not_authorised'});
   const a=v.authority,observe=v.operation==='activity';
   if(a.recipient!==subject||!str(a.sender,255)||!(actor.subject===a.sender||observe&&actor.subject===a.recipient)||![a.sessionId,a.requestId,a.threadId,a.turnId].every(uuid)||!str(a.projectRef,128)||!/^codex-[a-f0-9]{12}$/.test(a.accountRef))return reply(403,{status:'not_authorised'});
   if(!(observe?exact(v.arguments,['requestId']):exact(v.arguments,['requestId','expectedTurnId','messageId','message']))||v.arguments.requestId!==a.requestId||!observe&&v.arguments.expectedTurnId!==a.turnId)return reply(403,{status:'not_authorised'});
   // The private ingress has already verified the durable accepted session,
   // participants, consent and exact job receipt. Recheck the receipt and
   // active native owner/project/turn inside the recipient's broker.
   const activity=activityFactory({issuer,subject,memberName,store,isCurrent,collaborationAuthority:a});
   const out=await activity.callTool(actor,{name:observe?'member_activity':'member_steer',arguments:observe?{requestId:a.requestId,limit:20}:v.arguments});
   return reply(200,out);
  }catch{return reply(403,{status:'not_authorised'});}
 };
}
