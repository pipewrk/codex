import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
const {WebSocketServer}=createRequire(import.meta.url)('ws');

test('native RPC checkpoint: steer exact active turn, observe idle, resume acknowledged root only once',async()=>{
    const dir=mkdtempSync(join(tmpdir(),'codex-release-test-'));
    const socket=join(dir,'rpc'),journal=join(dir,'journal.json');
    let active=true,turn='turn-1',marker='',steers=0,resumes=0;
    const server=createServer();
    const ws=new WebSocketServer({server});
    ws.on('connection',conn=>conn.on('message',raw=>{
        const msg=JSON.parse(raw),p=msg.params||{};
        if(!('id' in msg))return;
        let result;
        switch(msg.method){
            case 'initialize': result={};break;
            case 'thread/loaded/list': result={data:['root'],nextCursor:null};break;
            case 'thread/read': result={thread:{id:'root',parentThreadId:null,ephemeral:false,status:{type:active?'active':'idle'}}};break;
            case 'thread/turns/list': result={data:[{id:turn,status:active?'inProgress':'completed',items:marker?[{type:'agentMessage',text:'Saved checkpoint.\n'+marker}]:[]}]};break;
            case 'turn/steer':
                assert.equal(p.expectedTurnId,'turn-1');
                assert.equal(p.threadId,'root');
                marker=p.input[0].text.match(/CODEX_RELEASE_PAUSED:[a-f0-9-]+/)[0];
                assert.match(p.clientUserMessageId,/^[a-f0-9-]{36}$/);
                steers++;active=false;result={turnId:turn};break;
            case 'turn/start':
                assert.equal(p.threadId,'root');assert.match(p.input[0].text,/Resume your previously checkpointed/);
                resumes++;active=true;turn='turn-2';result={turn:{id:turn,status:'inProgress'}};break;
            default: throw Error(msg.method);
        }
        conn.send(JSON.stringify({id:msg.id,result}));
    }));
    await new Promise(r=>server.listen(socket,r));
    const run=mode=>new Promise((resolve,reject)=>{
        const child=spawn(process.execPath,[new URL('../worker-drain.mjs',import.meta.url).pathname,mode,socket,journal,'fixture']);
        let output='';child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
        child.on('exit',code=>code===0?resolve(output):reject(Error(output)));
    });
    try{
        assert.match(await run('drain'),/Native idle confirmed/);
        const state=()=>Object.values(JSON.parse(readFileSync(journal,'utf8')).workers)[0];
        assert.equal(state().phase,'paused');assert.equal(steers,1);
        assert.match(await run('resume'),/Resumed checkpointed root/);
        assert.equal(state().phase,'resumed');
        await run('resume');assert.equal(resumes,1);
    }finally{
        for(const c of ws.clients)c.terminate();
        await new Promise(r=>ws.close(r));
        await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});
    }
});
