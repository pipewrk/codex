// Repository availability comes from estate policy and this process's Unix
// permissions. Native projects are created only when accepted work needs one.
import {access,readdir,realpath,stat} from 'node:fs/promises';
import {constants} from 'node:fs';
import {homedir} from 'node:os';
import {basename,join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {readTrustedPolicyFile} from './identity-policy.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
export const repositoryRef=root=>'repo:'+root;
export const isRepositoryRef=ref=>typeof ref==='string'&&ref.startsWith('repo:/');
const unavailable=e=>['ENOENT','EACCES','EPERM','ENOTDIR'].includes(e.code);
const repositoryName=root=>root.match(/^\/srv\/([^/]+)\/apps\/[^/]+$/)?.[1]??basename(root);
const sameRoots=(project,roots)=>JSON.stringify(project?.roots?.map(r=>r.path))===JSON.stringify(roots);

export async function listNativeProjects(rpc){
 const projects=[],cursors=new Set();let cursor;
 do{
  const page=await rpc('project/list',{limit:100,...(cursor?{cursor}:{})});
  if(!Array.isArray(page?.data))throw Error('native project catalogue unavailable');
  projects.push(...page.data);
  cursor=page.nextCursor;
  if(cursor&&(typeof cursor!=='string'||cursors.has(cursor)))throw Error('native project pagination loop');
  if(cursor)cursors.add(cursor);
 }while(cursor);
 return projects;
}
async function children(root,seen=new Set()){
 try{
  const canonical=await realpath(root);
  if(seen.has(canonical))return [];
  seen.add(canonical);
  const entries=await readdir(root,{withFileTypes:true});
  const paths=[];
  for(const entry of entries){
   if(!entry.isDirectory()&&!entry.isSymbolicLink())continue;
   const path=join(root,entry.name);
   if(entry.name.startsWith('@'))paths.push(...await children(path,seen));
   else paths.push(path);
  }
  return paths;
 }catch(e){if(unavailable(e))return [];throw e}
}
export async function inspectRepository(path){
 try{
  const root=await realpath(path);
  if(!isAbsolute(root)||root==='/'||!(await stat(root)).isDirectory())return null;
  await access(root,constants.R_OK|constants.X_OK);
  const git=await stat(join(root,'.git'));
  if(!git.isDirectory()&&!git.isFile())return null;
  await access(join(root,'.git'),constants.R_OK);
  let writable=true;
  try{await access(root,constants.W_OK)}catch{writable=false}
  return {root,writable};
 }catch(e){if(unavailable(e))return null;throw e}
}
export function estateRepositoryPolicy(path,issuer){
 const document=JSON.parse(readTrustedPolicyFile(path));
 if(document?.authority?.issuer!==issuer||!document?.projections?.unix)throw Error('estate authority mismatch');
 const unix=document.projections.unix;
 const roots=[
  ...(unix.sharedProjectScope??[]),
  ...(unix.workspaceMounts?.sharedEstateSourcePaths??[]),
  ...(unix.nativeProjectCatalogue??[]).flatMap(p=>p.roots??[])
 ];
 const workspaceRoot=unix.workspaceMounts?.targetRoot;
 if(roots.some(p=>typeof p!=='string'||!isAbsolute(p)||p==='/')||
    workspaceRoot!==undefined&&(typeof workspaceRoot!=='string'||!isAbsolute(workspaceRoot)||workspaceRoot==='/'))
  throw Error('invalid estate repository locations');
 return {roots,workspaceRoot};
}
export function createFederatedProjects({readPolicy,ownRepositories=join(homedir(),'Repos'),inspect=inspectRepository,listChildren=children,readKey}){
 if(typeof readPolicy!=='function')throw Error('estate policy reader required');
 async function available(){
  const policy=await readPolicy();
  const candidates=[...policy.roots,...(policy.workspaceRoot?await listChildren(policy.workspaceRoot):[]),...await listChildren(ownRepositories)];
  const found=new Map();
  for(const path of new Set(candidates)){
   const repository=await inspect(path);
   if(repository&&!found.has(repository.root))found.set(repository.root,{
    projectId:repositoryRef(repository.root),name:repositoryName(repository.root),roots:[repository.root],
    rootCount:1,registered:false,source:'federated',writable:repository.writable
   });
  }
  return [...found.values()];
 }
 async function select(ref){
  if(isRepositoryRef(ref)){
   const repository=await inspect(ref.slice('repo:'.length));
   if(!repository)throw Error('repository_unavailable');
   return {projectId:repositoryRef(repository.root),name:repositoryName(repository.root),roots:[repository.root]};
  }
  const repositories=await available();
  const key=ref.slice('taskgraph:'.length),matches=[];
  for(const p of repositories){
   try{if(await readKey(p.roots[0])===key)matches.push(p)}catch(e){if(!unavailable(e)&&!(e instanceof SyntaxError))throw e}
  }
  if(matches.length!==1)throw Error(matches.length?'canonical_project_ambiguous':'canonical_project_unavailable');
  return matches[0];
 }
 return Object.freeze({
  available,
  async preview(ref){const selected=await select(ref);return {project:{id:selected.projectId,name:selected.name,roots:selected.roots.map(path=>({path})),available:true},roots:selected.roots}},
  async list(rpc){
   const registered=await listNativeProjects(rpc),repositories=await available();
   const projects=registered.map(p=>({projectId:p.id,name:p.name,rootCount:p.roots?.length??0,registered:true,source:'native'}));
   for(const p of repositories){
    const matches=registered.filter(n=>sameRoots(n,p.roots));
    if(matches.length===1){
     const existing=projects.find(n=>n.projectId===matches[0].id);
     Object.assign(existing,{repositoryRef:p.projectId,roots:p.roots,writable:p.writable});
    }else projects.push(p);
   }
   return {projects,more:false};
  },
  async resolve(rpc,ref,{register=false,resolveNative}){
   if(!isRepositoryRef(ref)){
    try{return await resolveNative()}
    catch(e){if(!ref.startsWith('taskgraph:')||e.message!=='canonical_project_unavailable')throw e}
   }
   const selected=await select(ref),roots=selected.roots;
   const catalogue=await listNativeProjects(rpc);
   const matches=catalogue.filter(p=>sameRoots(p,roots));
   if(matches.length>1)throw Error('canonical_project_ambiguous');
   let project=matches[0];
   if(!project&&!register)return {project:{id:selected.projectId,name:selected.name,roots:roots.map(path=>({path})),available:true},roots};
   if(!project){
    const result=await rpc('project/create',{name:selected.name,roots:roots.map(path=>({path})),
     metadata:{'estate.repository':selected.projectId},idempotencyKey:digest('estate-repository-v1\0'+roots[0])});
    project=result?.project;
   }
   if(!project?.id)throw Error('native project creation unavailable');
   const actual=(await rpc('project/read',{projectId:project.id})).project;
   // Re-resolve estate locations and Unix access after the asynchronous native operation.
   const current=await select(ref);
   if(actual?.id!==project.id||!sameRoots(actual,current.roots)||JSON.stringify(current.roots)!==JSON.stringify(roots))
    throw Error('repository authority changed');
   return {project:actual,roots};
  }
 });
}
