import {operations} from './operations.mjs';
// Per-member broker with a separate Unix identity. Inherited listener from
// systemd socket activation; no shared access to either private native socket.
import {userInfo} from 'node:os';
import {createWorkerMcpHttp} from './http.mjs';
import {createPocketIdAuthenticator,resource,issuer,scopes} from './pocket-id-auth.mjs';
import {createRuntimeTools,readOwnRuntime} from './runtime-status.mjs';
const identities=Object.freeze({
  jasonnathan:'10a0e177-c12c-4c4d-bd50-9d80062ff4c0',
  chris:'22119baa-ad28-4e3a-a566-f1f908da9ccf'
});
const user=userInfo();
const subject=identities[user.username];
if(!subject||user.uid===0)throw Error('unbound runtime');
if(process.argv[2]==='--probe') {
  console.log(JSON.stringify(await readOwnRuntime()));
}else{
  const verify=createPocketIdAuthenticator();
  const authenticate=async(token,context)=>{const c=await verify(token,context);return c?.subject===subject?c:null};
  const server=createWorkerMcpHttp({resource,issuer,scopes,authenticate,tools:createRuntimeTools({subject})});
  if(Number(process.env.LISTEN_FDS)!==1||Number(process.env.LISTEN_PID)!==process.pid)throw Error('systemd socket required');
  server.requestTimeout=operations.requestTimeoutMs;
  server.headersTimeout=operations.headersTimeoutMs;
  server.listen({fd:3},()=>console.log('Codex member MCP ready'));
}
