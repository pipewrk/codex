// Facts from the executing member and native effective workspace, not the
// commissioner's chat environment. No additional permission is conferred.
import {hostname,userInfo,platform} from 'node:os';
import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {delimiter,isAbsolute,join} from 'node:path';
import {readNativeContext} from './native-context-reader.mjs';

// A bounded host inventory, not a claim that each command is available
// inside every native sandbox. Never include the environment or credentials.
async function hostTools(){
 const paths=(process.env.PATH??'').split(delimiter).filter(isAbsolute).slice(0,64);
 const names=['bash','git','rg','node','npm','bun','python3','cargo','rustc','make','tg','flock','termix'];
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
  mode==='implement'?'Own the assigned engineering outcome. Investigate, implement, test, repair and report actual evidence. Do not stop at recommendations when implementation is feasible.':'Review the assigned subject, inspect and report evidence. Follow the actual assignment instructions: honour an explicit read-only request; remediate findings when the assignment or subsequent authorised instructions call for it. Review is an intent, not a restriction on native tools.',
  'Native execution context: '+JSON.stringify({host:actual.host,user:actual.user,platform:actual.platform,cwd:root,workspaceRoots:roots,mode,nativePermissionProfile}),
  nativePermissionProfile===':danger-full-access'?'Your native shell runs directly as the enrolled host Unix user in the canonical checkout using the explicitly configured native host-access profile. Use the actual Git, network, build, service and deployment tooling when authorised by the assignment. The OS identity and estate instructions still govern every action; no additional privilege or authority is granted by this profile. Do not touch unrelated services, data or credentials. Do not use sudo unless the assignment explicitly authorises the relevant privileged operation. Continue implementation, test, repair, commit/push and operational verification as assigned before ending the turn.':'Your native shell executes on the host in this workspace, not in the commissioning chat sandbox. The selected native sandbox still applies. Use native shell and editing tools within the effective profile. Confirm pwd, hostname, current user and repository status as relevant. Ordinary work within existing authority needs no extra permission; honour native denials and do not request additional elevation.',
  available.length?'Tools observed in the executing broker PATH: '+available.map(t=>t.name+' ('+t.path+')').join(', ')+'. Check availability and version in your native shell when relevant; broker visibility is not a guarantee of sandbox behaviour.':'',
  'Read applicable project instructions and the relevant code before changing it. Project instruction discovery: '+project.contextOutcome+(sourcePaths.length?'; sources: '+sourcePaths.join(', '):'')+'.',
  estate?'Read /srv/atlas-estate/ATLAS-RUNTIME-OPERATIONS.md for the actual estate execution and coordination procedures.':'',
  skill?'Use the installed TaskGraph worker skill /opt/taskgraph/current/worker-skill/SKILL.md and native tg CLI for the task.':'',
  taskgraph?'TaskGraph task: '+taskgraph.taskId+'; task revision: '+taskgraph.taskRevision+'; repository revision: '+taskgraph.repositoryRevision+'. Read the native task and its governing context before working. Do not mutate task lifecycle.':'',
  continuation?'Continue the same assignment using the existing thread context. Address the remaining work and verify the outcome; preserve earlier evidence.':'',
  'When implementation or remediation is requested, establish the failing case or current behaviour, make the smallest appropriate actual change, run relevant checks and repair failures. Distinguish delivered work, blocked work and checks not run. A completed turn is not acceptance. Diagnose apparent blockers: inspect actual errors, distinguish test assertions from runner/environment failures, and use available native alternatives within the same authority. For Node test-runner child-process output failures, running the test module directly may expose the actual assertions. Do not weaken tests or describe unrun checks as passed. Continue independent deliverable work while a check or external dependency is unavailable. Report the precise blocker, what you tried, actual remaining work and what the coordinator can supply. Accept coordinator evidence with attribution rather than rerunning expensive work unnecessarily. Keep progress messages suitable for the participants in the assignment: do not echo credentials, secrets or unnecessary private output. Do not stop at a proposal when the remaining implementation is feasible.',
  'Assignment from the commissioner:',brief
 ].filter(Boolean).join('\n\n');
}
