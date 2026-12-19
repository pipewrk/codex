// The only downstream is the already authenticated caller's own broker.
import {request} from 'node:http';
import {randomUUID} from 'node:crypto';
import {operations} from './operations.mjs';
export function brokerTools({socketPath,token,timeoutMs=operations.upstreamTimeoutMs}){
 const rpc=(method,params)=>new Promise((resolve,reject)=>{
   const id=randomUUID(),body=JSON.stringify({jsonrpc:'2.0',id,method,params});
   let timer;
   const req=request({socketPath,path:'/mcp',method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream','content-length':Buffer.byteLength(body)}},res=>{
     let size=0;const chunks=[];
     res.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024)res.destroy(Error('broker response too large'));else chunks.push(chunk)});
     res.on('error',reject);res.on('aborted',()=>reject(Error('broker aborted')));
     res.on('end',()=>{try{const m=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(res.statusCode!==200||m.id!==id||!m.result||m.error)throw Error('broker request rejected');resolve(m.result)}catch(e){reject(e)}});
   });
   timer=setTimeout(()=>req.destroy(Error('broker deadline')),timeoutMs);
   req.on('error',reject);req.on('close',()=>clearTimeout(timer));
   req.end(body);
 });
 return {listTools:()=>rpc('tools/list',{}),callTool:(_caller,params)=>rpc('tools/call',params)};
}
export function composeIngressTools(local,own){
 return {
   async listTools(caller){
     const a=await local.listTools(caller);
     if(caller.runner)return a;
     try{const b=await own.listTools(caller);if(!Array.isArray(b.tools))throw Error('invalid broker catalogue');return {tools:[...b.tools.filter(t=>!local.names.has(t.name)),...a.tools]}}
     catch{return a}
   },
   async callTool(caller,params){
     if(local.names.has(params.name))return local.callTool(caller,params,own);
     if(caller.runner)return {structuredContent:{status:'not_authorised'},content:[{type:'text',text:'Session runner scope does not grant direct native tools.'}],isError:true};
     try{
       const out=await own.callTool(caller,params);
       // Publish only the broker's explicitly opted-in, bounded metadata.
       // Projection failure must not falsify an accepted native execution.
       let publication;
       try{publication=local.recordStandalone?.(caller,params,out)}catch{publication={status:'unavailable'}}
       return publication?{...out,structuredContent:{...out.structuredContent,pulsePublication:publication},content:[...(out.content??[]),{type:'text',text:JSON.stringify({pulsePublication:publication})}]}:out;
     }
     catch{return {structuredContent:{status:'runtime_unavailable'},content:[{type:'text',text:'Own member broker unavailable.'}],isError:true}}
   }
 };
}
