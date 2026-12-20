// Facts from the executing member and native effective workspace, not the
// commissioner's chat environment. No additional permission is conferred.
import {hostname,userInfo,platform} from 'node:os';
import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {delimiter,isAbsolute,join} from 'node:path';
import {readNativeContext} from './native-context-reader.mjs';
import {outcomeGuidance} from './commissioning-contract.mjs';

// A bounded host inventory, not a claim that each command is available
// inside every native sandbox. Never include the environment or credentials.
async function hostTools(){
 const paths=(process.env.PATH??'').split(delimiter).filter(isAbsolute).slice(0,64);
 const names=['bash','git','gh','rg','node','npm','bun','python3','cargo','rustc','make','tg','flock','termix','ssh','systemctl','curl'];
 return (await Promise.all(names.map(async name=>{
  for(const path of paths){
   const file=join(path,name);
   try{await access(file,constants.X_OK);return {name,path:file}}catch{}
  }
  return null;
 }))).filter(Boolean);
}

export async function workerContext({mode,roots,nativePermissionProfile=':danger-full-access',taskgraph,continuation,brief},{
 identity=()=>({host:hostname(),user:userInfo().username,platform:platform()}),
 context=readNativeContext,exists=p=>access(p).then(()=>true,()=>false),tools=hostTools
}={}){
 const actual=identity(),root=roots[0];
 const project=await context({root,authority:'atlas-codex-project'}).catch(()=>({contextOutcome:'context_unavailable',instructions:[]}));
 const estate=await exists('/srv/atlas-estate/ATLAS-RUNTIME-OPERATIONS.md');
 const skill=taskgraph&&await exists('/opt/taskgraph/current/worker-skill/SKILL.md');
 const available=await tools().catch(()=>[]);
 const sourcePaths=project.instructions?.map(x=>x.path).filter(x=>typeof x==='string')??[];
 return [
  outcomeGuidance,
  'Native execution context: '+JSON.stringify({host:actual.host,user:actual.user,platform:actual.platform,cwd:root,workspaceRoots:roots,mode,nativePermissionProfile}),
  nativePermissionProfile===':danger-full-access'?'Your native shell runs directly as the enrolled host Unix user in the canonical checkout, with networking and native host tools available subject to real OS and managed policy. Use the actual Git, build, service, SSH and deployment tools for authorised work. No routine sandbox escalation is necessary.':'Your native shell runs on the actual host in the checkout under the configured native permission profile. Honour real native denials. Confirm the effective environment before diagnosing a host capability as unavailable.',
  available.length?'Tools observed in the executing broker PATH: '+available.map(t=>t.name+' ('+t.path+')').join(', ')+'. Check availability and version in your native shell when relevant; broker visibility is not a guarantee of sandbox behaviour.':'',
  'Read applicable project instructions and the relevant code before changing it. Project instruction discovery: '+project.contextOutcome+(sourcePaths.length?'; sources: '+sourcePaths.join(', '):'')+'.',
  estate?'Read /srv/atlas-estate/ATLAS-RUNTIME-OPERATIONS.md for the actual estate execution and coordination procedures.':'',
  skill?'Use the installed TaskGraph worker skill /opt/taskgraph/current/worker-skill/SKILL.md and native tg CLI for the task.':'',
  taskgraph?'TaskGraph task: '+taskgraph.taskId+'; task revision: '+taskgraph.taskRevision+'; repository revision: '+taskgraph.repositoryRevision+'. Read the native task and its governing context before working. Do not mutate task lifecycle.':'',
  continuation?'Continue the same assignment using the existing thread context. Address the remaining work and verify the outcome; preserve earlier evidence.':'',
  'For engineering work, distinguish test assertions from runner/environment failures. Inspect actual errors; use available native alternatives, including direct execution of a Node test module when the wrapper obscures diagnostics. Accept independently supplied verification with attribution rather than repeating it unnecessarily. Do not weaken tests or claim unrun checks passed. A completed turn is not acceptance. Report exact evidence, unresolved work and genuine blockers without exposing private credentials or unrelated data.',
  'Assignment from the commissioner:',brief
 ].filter(Boolean).join('\n\n');
}
