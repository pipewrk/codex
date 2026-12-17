import {operations} from './operations.mjs';
// Fixed read-only native RPC transport. The trusted activation layer supplies
// one already-authorised binding; callers cannot set a socket or RPC method.
import {createConnection} from 'node:net';
import WS from 'ws';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createNativeWorkerReader({resolveSocket,timeoutMs=operations.nativeReadTimeoutMs}) {
    return async function readNative(binding,method,params) {
        if(typeof params?.threadId!=='string'||!uuid.test(params.threadId)||
            !(method==='thread/read'&&params.includeTurns===false&&Object.keys(params).length===2||
              method==='account/rateLimits/read'&&params.excludeResetCreditDetails===true&&Object.keys(params).length===2))throw Error('Native read not permitted');
        const socket=await resolveSocket(binding);
        if(typeof socket!=='string'||!socket.startsWith('/')||!socket.endsWith('.sock'))throw Error('Native binding unavailable');
        return new Promise((resolve,reject)=>{
            const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket),maxPayload:4*1024*1024,handshakeTimeout:timeoutMs});
            let phase=0,settled=false;
            const timer=setTimeout(()=>finish(Error('Native read timeout')),timeoutMs);
            function finish(error,value){
                if(settled)return;
                settled=true;clearTimeout(timer);ws.terminate();
                error?reject(error):resolve(value);
            }
            ws.on('error',()=>finish(Error('Native read transport unavailable')));
            ws.on('close',()=>finish(Error('Native read transport closed')));
            ws.on('open',()=>ws.send(JSON.stringify({id:1,method:'initialize',params:{clientInfo:{name:'estate-worker-read',version:'1.0.0'},capabilities:{experimentalApi:true}}})));
            ws.on('message',raw=>{
                let m;try{m=JSON.parse(raw)}catch{return finish(Error('Invalid native response'))}
                if(m.method){
                    if(m.id!==undefined)return finish(Error('Unexpected native approval request'));
                    return;
                }
                if(phase===0&&m.id===1&&!m.error){
                    phase=1;
                    ws.send(JSON.stringify({method:'initialized'}));
                    ws.send(JSON.stringify({id:2,method,params}));
                }else if(phase===1&&m.id===2){
                    finish(m.error?Error('Native read rejected'):null,m.result);
                }else if(m.id===1||m.id===2)finish(Error('Native read rejected'));
            });
        });
    };
}
