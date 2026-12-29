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
export async function hostTools(){
 const paths=(process.env.PATH??'').split(delimiter).filter(isAbsolute).slice(0,64);
 const names=['bash','git','gh','wrangler','rg','node','npm','bun','python3','cargo','rustc','make','tg','flock','termix','ssh','systemctl','curl'];
 return (await Promise.all(names.map(async name=>{
  for(const path of paths){
   const file=join(path,name);
   try{await access(file,constants.X_OK);return {name,path:file}}catch{}
  }
  return null;
 }))).filter(Boolean);
}

export async function workerContext({mode,roots,taskPath,nativePermissionProfile=':workspace',taskgraph,continuation,brief},{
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
  'Reuse supplied guidance. Read missing instructions once along affected paths. Avoid recursive AGENTS.md searches and sibling scans unless explicitly assigned. Start at the named source or failing check.',
  'Group related local reads in one bounded exec_command per scope. Label results and preserve errors. Keep writes separate. Prefer direct shell over MCP for local commands. Use required services normally. Never route around a denial.',
  nativePermissionProfile!==':read-only'?'Prefer authorised gh, project Wrangler and Termix CLI where available.':'',
  'Native execution context: '+JSON.stringify({host:actual.host,user:actual.user,platform:actual.platform,cwd:root,workspaceRoots:roots,mode,nativePermissionProfile}),
  nativePermissionProfile===':danger-full-access'?'Direct host shell in the canonical checkout. Use existing Unix grants. No routine sandbox escalation is necessary.':nativePermissionProfile===':workspace'?'For necessary host operations beyond the workspace use sandbox_permissions: require_escalated with a specific justification. Respect review. Unix elevation is separate.':'Stay within the native read-only profile.',
  available.length?'Broker PATH (broker visibility is not a guarantee of sandbox access): '+available.map(t=>t.name).join(', '):'',
  'Root instruction lookup: '+project.contextOutcome+(sourcePaths.length?' '+JSON.stringify(sourcePaths):'')+'.',
  estate?'Read /srv/atlas-estate/ATLAS-RUNTIME-OPERATIONS.md for the actual estate execution and coordination procedures.':'',
  skill?'Use the installed TaskGraph worker skill /opt/taskgraph/current/worker-skill/SKILL.md and native tg CLI for the task.':'',
  taskgraph?'TaskGraph task: '+taskgraph.taskId+(taskPath?' at '+JSON.stringify(taskPath):'')+'; task revision: '+taskgraph.taskRevision+'; repository revision: '+taskgraph.repositoryRevision+'. Read the task and governing context (tg context '+taskgraph.taskId+'). Do not mutate task lifecycle.':'',
  continuation?'Continue the same assignment using the existing thread context. Address the remaining work and verify the outcome; preserve earlier evidence.':'',
  'Verify each criterion. Distinguish a genuine problem from a runner/environment failure. Report attributed evidence, remaining gaps and blockers without secrets. Turn completion is not acceptance.',
  'Assignment from the commissioner:',brief
 ].filter(Boolean).join('\n\n');
}
