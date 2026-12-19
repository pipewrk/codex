// Estate placement references a native Codex Project; it does not own roots.
// Only the authenticated host supplies the native project and authority adapters.
import {createHash} from 'node:crypto';
import {realpath,stat} from 'node:fs/promises';
import {isAbsolute,normalize} from 'node:path';
import {createAssignmentAdmission} from '../mcp-authority/assignment.mjs';
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(v);
const profile=v=>id(v)||typeof v==='string'&&/^:[a-z][a-z0-9-]{0,63}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const root=v=>typeof v==='string'&&isAbsolute(v)&&normalize(v)===v&&v!=='/'&&!v.includes('\0');
const digest=v=>createHash('sha256').update(v).digest('hex');
const sameRoots=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.every((v,i)=>v===b[i]);

export function parseProjectPolicy(bytes) {
  const d=JSON.parse(bytes);
  if(!exact(d,['schemaVersion','projects'])||d.schemaVersion!==2||!Array.isArray(d.projects)||d.projects.length>256)throw Error('invalid project policy');
  const projects=new Map();
  for(const p of d.projects){
    if(!exact(p,['project','resource','host','projectId','permissions','operations'])||
       ![p.project,p.resource,p.host,p.projectId].every(id)||!profile(p.permissions)||
       !Array.isArray(p.operations)||!p.operations.length||!p.operations.every(id)||
       new Set(p.operations).size!==p.operations.length||projects.has(p.project))
      throw Error('invalid project placement');
    projects.set(p.project,Object.freeze({...p,operations:Object.freeze([...p.operations])}));
  }
  return Object.freeze({revision:digest(bytes),lookup:project=>projects.get(project)});
}

export function createProjectContextResolver({readPolicy,readAssignment,readNativeAuthority,readProject,now=Date.now,resolvePath=realpath,statPath=stat}) {
  // The project adapter is scoped to this principal and target runtime.
  // Neither project metadata nor the permission-profile name is a grant.
  return async function resolve(caller,request){
    if(!id(caller?.subject)||!id(caller?.workerId)||typeof caller.issuer!=='string'||!caller.issuer.startsWith('https://')||
       !exact(request,['assignmentId','project','operation'])||!Object.values(request).every(id))throw Error('invalid project request');
    const policy=await readPolicy(),p=policy.lookup(request.project);
    if(!p||!p.operations.includes(request.operation))throw Error('project operation not configured');
    let assignmentRevision,nativeRevision,projectRevision,roots;
    const readRoots=async()=>{
      const result=await readProject({caller,host:p.host,projectId:p.projectId});
      const project=result?.project;
      if(project?.id!==p.projectId||!Array.isArray(project.roots)||!project.roots.length||project.roots.length>128)
        throw Error('native project unavailable');
      const paths=project.roots.map(r=>r?.path);
      if(!paths.every(root)||new Set(paths).size!==paths.length)throw Error('invalid native project roots');
      for(const path of paths){
        if(await resolvePath(path)!==path||!(await statPath(path)).isDirectory())throw Error('project root not canonical');
      }
      return paths;
    };
    const admit=createAssignmentAdmission({now,readAssignment:async assignmentId=>{
      const a=await readAssignment(assignmentId);
      if(!a||a.authorisingIssuer!==caller.issuer||a.authorisingSubject!==caller.subject||
         a.project!==p.project||!id(a.revision))return null;
      assignmentRevision=a.revision;
      return a;
    },readNativeAuthority:async scope=>{
      roots=await readRoots();
      projectRevision=digest(JSON.stringify({id:p.projectId,roots}));
      const n=await readNativeAuthority({...scope,issuer:caller.issuer,project:p.project,host:p.host,
        projectId:p.projectId,runtimeWorkspaceRoots:[...roots],permissions:p.permissions});
      if(!n||n.issuer!==caller.issuer||n.project!==p.project||n.host!==p.host||n.projectId!==p.projectId||
         !sameRoots(n.runtimeWorkspaceRoots,roots)||n.permissions!==p.permissions||!id(n.revision))return null;
      nativeRevision=n.revision;
      return n;
    }});
    const grant=await admit({assignmentId:request.assignmentId,workerId:caller.workerId,resource:p.resource,operation:request.operation});
    if((await readPolicy()).revision!==policy.revision||!sameRoots(await readRoots(),roots))throw Error('project policy changed');
    // Match the native thread/start fields. First native root is the default cwd.
    return Object.freeze({...grant,authorisingIssuer:caller.issuer,project:p.project,host:p.host,
      projectId:p.projectId,cwd:roots[0],runtimeWorkspaceRoots:Object.freeze([...roots]),permissions:p.permissions,
      policyRevision:policy.revision,projectRevision,assignmentRevision,nativeRevision});
  };
}
