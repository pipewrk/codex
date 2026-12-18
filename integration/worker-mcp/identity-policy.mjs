// Deployment projection of existing workforce, exact delegated API grants and
// local Unix enrolment. Not a grant store or a provider account selector.
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bounded=v=>typeof v==='string'&&v.length>0&&v.length<=255&&!/[\x00-\x20\x7f]/.test(v);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function https(value,path) {
    if(typeof value!=='string')throw Error('Invalid identity URL');
    const url=new URL(value);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
       (path!==undefined&&url.pathname!==path)||value!==(path==='/'?url.origin:url.href))
        throw Error('Invalid identity URL');
    return value;
}
export function parseIdentityPolicy(bytes) {
    const v=JSON.parse(bytes);
    if(!exact(v,['schemaVersion','issuer','resource','permission','requiredGroup','clients','members',...(Object.hasOwn(v??{},'inventoryReaders')?['inventoryReaders']:[]),...(Object.hasOwn(v??{},'runner')?['runner']:[])])||v.schemaVersion!==1)
        throw Error('Invalid identity policy');
    const issuer=https(v.issuer,'/'),resource=https(v.resource,'/mcp');
    if(!bounded(v.permission)||!/^[A-Za-z0-9:._-]+$/.test(v.permission)||
       ['openid','groups','profile','email','offline_access'].includes(v.permission)||
       !bounded(v.requiredGroup)||!Array.isArray(v.clients)||!v.clients.length||
       v.clients.length>32||!Array.isArray(v.members)||v.members.length>128)
        throw Error('Invalid identity policy');
    const clients=v.clients.map(c=>https(c));
    if(new Set(clients).size!==clients.length)throw Error('Duplicate clients');
    const seenNames=new Set(),seenSubjects=new Set(),seenUids=new Set();
    const members=v.members.map(m=>{
        if(!exact(m,['username','uid','subject'])||!bounded(m.subject)||
           typeof m.username!=='string'||!/^[a-z_][a-z0-9_-]{0,31}$/.test(m.username)||
           !Number.isSafeInteger(m.uid)||m.uid<=0||seenNames.has(m.username)||
           seenSubjects.has(m.subject)||seenUids.has(m.uid))throw Error('Invalid or duplicate member binding');
        seenNames.add(m.username);seenSubjects.add(m.subject);seenUids.add(m.uid);
        return Object.freeze({...m});
    });
    const inventoryReaders=Object.hasOwn(v,"inventoryReaders")?v.inventoryReaders:[];
    if(!Array.isArray(inventoryReaders)||inventoryReaders.some(s=>!seenSubjects.has(s))||
       new Set(inventoryReaders).size!==inventoryReaders.length)throw Error('Invalid inventory reader binding');
    let runner=null;
    if(v.runner!==undefined){
      if(!exact(v.runner,['clientId','permission'])||!bounded(v.runner.clientId)||!bounded(v.runner.permission)||!/^urn:[A-Za-z0-9:._-]+$/.test(v.runner.permission)||v.runner.permission===v.permission||clients.includes(v.runner.clientId))throw Error('Invalid session runner policy');
      runner=Object.freeze({...v.runner,scopes:Object.freeze(['openid','groups',v.runner.permission])});
    }
    return Object.freeze({runner,inventoryReaders:Object.freeze([...inventoryReaders]),issuer,resource,permission:v.permission,requiredGroup:v.requiredGroup,
        scopes:Object.freeze(['openid','groups',v.permission]),clients:Object.freeze(clients),
        members:Object.freeze(members),revision:digest(bytes)});
}
export const brokerSocket=member=>join('/run/atlas-codex-mcp',member.username+'.sock');
export const memberForUser=(policy,user)=>policy.members.find(m=>m.username===user.username&&m.uid===user.uid);
export const memberForSubject=(policy,subject)=>policy.members.find(m=>m.subject===subject);
export function readIdentityPolicy(path='/etc/atlas-codex/identity.json') {
    // Both services use the fixed root-controlled path. No caller override.
    const dir=lstatSync(dirname(path));
    if(!dir.isDirectory()||dir.uid!==0||(dir.mode&0o022))throw Error('Untrusted policy directory');
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const st=fstatSync(fd);
        if(!st.isFile()||st.uid!==0||(st.mode&0o022)||st.size>65536)throw Error('Untrusted identity policy');
        const bytes=readFileSync(fd);
        if(bytes.length>65536)throw Error('Identity policy too large');
        return parseIdentityPolicy(bytes);
    }finally{closeSync(fd)}
}
export function currentIdentityPolicy(policy,path) {
    try{return readIdentityPolicy(path).revision===policy.revision}catch{return false}
}
