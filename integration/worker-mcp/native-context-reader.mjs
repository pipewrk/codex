// Bounded delivery for native consumers. Caller owns authorization and root
// selection; the canonical executable owns all filesystem discovery.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {isAbsolute,relative,sep} from 'node:path';
import {userInfo} from 'node:os';
const run=promisify(execFile);
const inside=(root,p)=>typeof p==='string'&&isAbsolute(p)&&!relative(root,p).split(sep).some(x=>x==='..')&&!isAbsolute(relative(root,p));
export async function readNativeContext({root,target=root,authority,binary='/usr/local/bin/agents-md-resolver'}){
 const identity=userInfo();
 const executionIdentity={uid:identity.uid,user:identity.username};
 const unavailable={contextOutcome:'context_unavailable',instructions:[],executionIdentity};
 if(identity.uid===0||!isAbsolute(root??'')||!isAbsolute(target??'')||!inside(root,target)||typeof authority!=='string'||!authority)return unavailable;
 try{
  const {stdout}=await run(binary,['--ancestry','--root',root,'--',target],{encoding:'utf8',timeout:5000,maxBuffer:8*1024*1024});
  const docs=JSON.parse(stdout);
  if(!Array.isArray(docs)||docs.some(d=>!inside(root,d.path)||!inside(root,d.source)||typeof d.content!=='string'))return unavailable;
  const instructions=docs.map(d=>({authority,path:d.path,source:d.source,content:d.content,sha256:createHash('sha256').update(d.content).digest('hex')}));
  return {contextOutcome:instructions.length?'resolved':'missing_context',instructions,executionIdentity};
 }catch{return unavailable}
}
