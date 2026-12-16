// Read-only bridge from JSON lines to the existing native Unix WebSocket.
import {createRequire} from 'node:module';
import {createConnection} from 'node:net';
import {createInterface} from 'node:readline';
const WS=createRequire(import.meta.url)('ws');
const socket=process.argv[2];
if(!socket)throw Error('Native socket required');
const ws=new WS('ws://localhost/',{createConnection:()=>createConnection(socket)});
await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject)});
ws.on('message',data=>process.stdout.write(data.toString()+'\n'));
ws.on('error',()=>{process.exitCode=1;ws.close()});
const input=createInterface({input:process.stdin});
for await(const line of input){
 const m=JSON.parse(line);
 if(!['initialize','initialized','account/rateLimits/read'].includes(m.method)){
   ws.close();throw Error('Not a read-only usage request');
 }
 ws.send(line);
}
ws.close();
