// Single ingress, explicit infrastructure selection, original bearer and
// member-local authority. Durable host pins are routing metadata, not grants.
import {DatabaseSync} from 'node:sqlite';
import {request} from 'node:http';
import {createHostRegistry,resolveHostRoute,tailnetConnectionRef} from './host-routing.mjs';
import {readTrustedPolicyFile} from './identity-policy.mjs';
import {createHostBrokerTools} from './host-transport.mjs';
import {operations} from './operations.mjs';
const host=/^[a-z][a-z0-9-]{0,63}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const direct=new Set(['runtime_status','account_usage','member_projects','member_capabilities','member_project_context','member_commission','member_resume','member_result','member_activity','member_steer','member_thread_rename']);
const fail=(status,reason,hostId)=>({structuredContent:{status,reason,...(hostId?{hostId}:{})},content:[{type:'text',text:JSON.stringify({status,reason,...(hostId?{hostId}:{})})}],isError:true});
export function parseHostRoutes(bytes,policy,{localHostId='atlas'}={}){
 const cfg=JSON.parse(bytes);
 if(!host.test(localHostId)||cfg?.schemaVersion!==1||!Array.isArray(cfg.routes)||cfg.routes.length>128)throw Error('invalid host configuration');
 const subjects=new Set(policy.members.map(m=>m.subject)),seen=new Set(),routes=[];
 for(const r of cfg.routes){
  if(!r||typeof r!=='object')throw Error('invalid remote host route');
  const keys=Object.keys(r).sort().join(',');
  const peer=tailnetConnectionRef(r.address,r.port);
  const existing=keys==='address,connectionRef,hostId,port,subject'&&Number.isSafeInteger(r.connectionRef)&&r.connectionRef>0;
  const direct=keys==='address,hostId,port,subject';
  if((!existing&&!direct)||typeof r.hostId!=='string'||!host.test(r.hostId)||r.hostId===localHostId||!subjects.has(r.subject)||!peer)throw Error('invalid remote host route');
  const key=r.subject+'\0'+r.hostId;
  if(seen.has(key))throw Error('ambiguous remote member route');
  seen.add(key);
  routes.push(Object.freeze({...r,connectionRef:existing?r.connectionRef:peer}));
 }
 return Object.freeze(routes);
}
export function loadHostRoutes(policy,path='/etc/atlas-codex/hosts.json',{localHostId='atlas'}={}){
 try{
  return parseHostRoutes(readTrustedPolicyFile(path,{maxBytes:65536}),policy,{localHostId});
 }catch(e){if(e.code==='ENOENT')return [];throw e}
}
export function sendPrivateBroker({address,port}) {
 return ({request:frame,timeoutMs,maxResponseBytes})=>new Promise((resolve,reject)=>{
  const req=request({host:address,port,path:frame.path,method:frame.method,headers:frame.headers,agent:false},res=>{
   const chunks=[];let size=0;
   res.on('data',chunk=>{size+=chunk.length;if(size>maxResponseBytes)res.destroy(Error('broker response too large'));else chunks.push(chunk)});
   res.on('error',reject);res.on('aborted',()=>reject(Error('broker aborted')));
   res.on('end',()=>resolve({statusCode:res.statusCode,body:Buffer.concat(chunks).toString('utf8')}));
  });
  const timer=setTimeout(()=>req.destroy(Error('host deadline')),timeoutMs);
  req.on('error',reject);req.on('close',()=>clearTimeout(timer));req.end(frame.body);
 });
}
export function createHostPins(databasePath){
 const db=new DatabaseSync(databasePath);
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS host_pins(issuer TEXT NOT NULL,subject TEXT NOT NULL,request_id TEXT NOT NULL,host_id TEXT NOT NULL,connection_ref TEXT NOT NULL,PRIMARY KEY(issuer,subject,request_id));');
 const get=db.prepare('SELECT host_id,connection_ref FROM host_pins WHERE issuer=? AND subject=? AND request_id=?');
 const put=db.prepare('INSERT OR IGNORE INTO host_pins VALUES(?,?,?,?,?)');
 return {
  read(c,id){const r=get.get(c.issuer,c.subject,id);return r?{hostId:r.host_id,connectionRef:r.connection_ref}:null},
  claim(c,id,route){put.run(c.issuer,c.subject,id,route.hostId,String(route.connectionRef));const r=get.get(c.issuer,c.subject,id);return r.host_id===route.hostId&&r.connection_ref===String(route.connectionRef)},
  close:()=>db.close()
 };
}
export function hostAwareBroker({caller,token,member,atlas,routes,pins,localHostId='atlas',sendFactory=sendPrivateBroker}){
 if(!host.test(localHostId))throw Error('invalid local infrastructure host');
 // A rejected configuration withdraws remote routing for this request only.
 // Keep serving the local broker while operators replace the route file.
 const remote=(routes??[]).filter(r=>r.subject===caller.subject);
 if(remote.some(r=>r.hostId===localHostId))throw Error('local infrastructure host cannot be a remote route');
 const registry=createHostRegistry({hosts:[{hostId:localHostId,online:true},...remote.map(r=>({hostId:r.hostId,online:true}))],members:[{memberId:caller.subject,routes:[{hostId:localHostId,connectionRef:null},...remote.map(r=>({hostId:r.hostId,connectionRef:r.connectionRef}))]}]});
 const select=hostId=>resolveHostRoute(registry,{memberId:caller.subject,hostId});
 // Route registries model the local host without a Termix SSH connection ID.
 // Retained pins still use a stable internal binding, preserving Atlas rows
 // written by the earlier dispatcher and distinguishing each host's local OS
 // identity from the configured member's remote connection.
 const pinConnectionRef=route=>route.connectionRef===null
  ?(localHostId==='atlas'?'atlas-local:':'host-local:'+localHostId+':')+member.username
  :String(route.connectionRef);
 const getBroker=route=>{
  if(route.hostId===localHostId)return atlas;
  const target=remote.find(r=>r.hostId===route.hostId&&r.connectionRef===route.connectionRef);
   if(!target)throw Error('remote route unavailable');
  return createHostBrokerTools({route,bearerToken:token,send:sendFactory(target),timeoutMs:operations.upstreamTimeoutMs});
 };
 const hostTool={name:'member_hosts',description:'List infrastructure hosts available to your member identity. Stable hostId is not a Termix SSH connection ID. Registration is not a live health observation.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}};
 return {
  async listTools(c){
   const out=await atlas.listTools(c);
   if(c.runner||!Array.isArray(out.tools))return out;
   return {tools:[...out.tools.map(t=>direct.has(t.name)?{...t,inputSchema:{...t.inputSchema,properties:{...t.inputSchema.properties,hostId:{type:'string',description:`Stable infrastructure host ID. Defaults to this ingress host (${localHostId}); retained requests inherit their original host.`}}}}:t),hostTool]};
  },
  async callTool(c,params){
   if(c.runner)return atlas.callTool(c,params);
   if(params.name==='member_hosts'){
    if(Object.keys(params.arguments??{}).length)return fail('invalid_request','member_hosts accepts no arguments');
    if(routes===null)return fail('host_unavailable','host_registry_unavailable');
    const data={hosts:registry.hosts.map(h=>({hostId:h.hostId,reachability:'not_checked'}))};
    return {structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]};
   }
   if(!direct.has(params.name))return atlas.callTool(c,params);
   const a=params.arguments??{};
   const {hostId:explicit,...args}=a;
   if(explicit!==undefined&&!host.test(explicit))return fail('invalid_request','invalid infrastructure host');
   const id=args.requestId,parent=args.continueFrom;
   if(id!==undefined&&!uuid.test(id)||parent!==undefined&&!uuid.test(parent))return fail('invalid_request','invalid request identity');
   const retained=id?pins.read(c,id):null,previous=parent?pins.read(c,parent):null;
   const selected=explicit??retained?.hostId??(parent?previous?.hostId??localHostId:undefined)??localHostId;
   if(retained&&retained.hostId!==selected||parent&&(previous?.hostId??localHostId)!==selected)return fail('host_conflict','request or continuation belongs to original host',retained?.hostId??previous?.hostId??localHostId);
   if(routes===null&&selected!==localHostId)return fail('host_unavailable','host_registry_unavailable',selected);
   const choice=select(selected);
   if(!choice.allowed)return fail('host_unavailable',choice.reason,selected);
   const route=choice.route;
   const selectedConnectionRef=pinConnectionRef(route);
   if(retained&&retained.connectionRef!==selectedConnectionRef||previous&&previous.connectionRef!==selectedConnectionRef)return fail('host_conflict','retained connection changed',selected);
   if(params.name==='member_commission'){
    if(!id)return fail('invalid_request','commission requires requestId',selected);
    if(selected!==localHostId&&!retained){
     // Existing unindexed receipts belong to this ingress's local host.
     // Check before remote placement; never infer a remote legacy receipt.
     const old=await atlas.callTool(c,{name:'member_result',arguments:{requestId:id}});
     if(old.structuredContent?.status!=='not_found')return fail('host_conflict','existing local receipt or unavailable legacy reconciliation',selected);
    }
    if(!pins.claim(c,id,{hostId:route.hostId,connectionRef:selectedConnectionRef}))return fail('host_conflict','request is pinned to another host',selected);
   }else if(id&&!retained&&selected!==localHostId)return fail('host_conflict','no retained remote request route',selected);
   try{
    const out=await getBroker(route).callTool(c,{...params,arguments:args});
    return {...out,structuredContent:{...out.structuredContent,hostId:selected},content:[...(out.content??[]),{type:'text',text:JSON.stringify({hostId:selected})}]};
   }catch{return fail('host_unavailable','selected broker unavailable; reconcile original request before retry',selected)}
  }
 };
}
