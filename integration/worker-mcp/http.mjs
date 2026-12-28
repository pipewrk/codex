import {AuthenticationUnavailable} from './pocket-id-auth.mjs';
// Stateless official MCP SDK transport. The estate's resource-specific
// Pocket ID verifier and canonical authority adapters are mandatory inputs.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {CallToolRequestSchema,ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {coordinatorInstructions} from './commissioning-contract.mjs';
const path='/mcp';
const icons=[{src:'data:image/png;base64,'+readFileSync(new URL('./icon.png',import.meta.url)).toString('base64'),mimeType:'image/png',sizes:['128x128']}];
const presentation={name:'codex-estate-workers',version:'0.1.0',title:'Codex',description:'Coordinate and inspect authorised Codex development sessions and workers.',websiteUrl:'https://codex.realtasia.sg',icons};
const describeTool=tool=>({...tool,title:tool.title||tool.annotations?.title||tool.name.split(/[_\-.]+/).filter(Boolean).map(s=>s[0].toUpperCase()+s.slice(1)).join(' '),icons:tool.icons?.length?tool.icons:icons});
export function createWorkerMcpHttp({resource,issuer,scopes,authenticate,tools,prepareTools,validateRequest,maxRequestBytes,privateHandler}){
    if(new URL(resource).pathname!==path||new URL(resource).protocol!=='https:'||new URL(issuer).protocol!=='https:'||
       !Array.isArray(scopes)||!scopes.length||typeof authenticate!=='function')throw Error('Exact native resource configuration required');
    const metadata=new URL('/.well-known/oauth-protected-resource/mcp',resource).href;
    const challenge='Bearer resource_metadata="'+metadata+'", scope="'+scopes.join(' ')+'"';
    const reply=(res,status,value,headers={})=>{
        res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',...headers});res.end(JSON.stringify(value));
    };
    return createServer(async(req,res)=>{
        const denied=validateRequest?.(req);
        if(denied)return reply(res,denied.status,{error:denied.error});
        if(privateHandler&&await privateHandler(req,res))return;
        if(req.url==='/.well-known/oauth-protected-resource'||req.url==='/.well-known/oauth-protected-resource/mcp'){
            if(req.method!=='GET')return reply(res,405,{error:'method_not_allowed'},{allow:'GET'});
            return reply(res,200,{resource,authorization_servers:[issuer],scopes_supported:scopes,bearer_methods_supported:['header']});
        }
        if(req.url!==path)return reply(res,404,{error:'not_found'});
        const raw=req.headers.authorization;
        if((req.headersDistinct.authorization?.length??0)>1||typeof raw!=='string'||!/^Bearer [A-Za-z0-9._~-]+$/.test(raw)||raw.length>16391)
            return reply(res,401,{error:'authentication_required'},{'www-authenticate':challenge});
        let caller;
        try{caller=await authenticate(raw.slice(7),{resource,issuer,scopes})}catch(error){
            if(error instanceof AuthenticationUnavailable)return reply(res,503,{error:'identity_provider_unavailable'});
        }
        if(!caller||caller.issuer!==issuer||typeof caller.subject!=='string'||!caller.subject)
            return reply(res,401,{error:'invalid_token'},{'www-authenticate':challenge});
        // No cookies, client-supplied session identity or shared bearer.
        if(req.method!=='POST')return reply(res,405,{error:'method_not_allowed'},{allow:'POST'});
        let selected,parsed;
        try{
            selected=prepareTools?await prepareTools(caller,raw.slice(7)):tools;
            if(!selected)return reply(res,403,{error:'native_account_unavailable'});
            if(maxRequestBytes){
                const chunks=[];let size=0;
                for await(const chunk of req){size+=chunk.length;if(size>maxRequestBytes)return reply(res,413,{error:'payload_too_large'});chunks.push(chunk)}
                try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return reply(res,400,{error:'invalid_json'})}
            }
        }catch{return reply(res,503,{error:'worker_service_unavailable'})}
        const server=new Server(presentation,{capabilities:{tools:{}},instructions:coordinatorInstructions});
        const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
        server.setRequestHandler(ListToolsRequestSchema,async()=>{const result=await selected.listTools(caller);return {...result,tools:result.tools.map(describeTool)}});
        server.setRequestHandler(CallToolRequestSchema,request=>selected.callTool(caller,request.params));
        try{
            await server.connect(transport);
            await transport.handleRequest(req,res,parsed);
        }catch{
            if(!res.headersSent)reply(res,500,{error:'worker_service_unavailable'});
        }finally{await server.close()}
    });
}
