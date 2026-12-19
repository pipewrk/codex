// Facts from the executing member and native effective workspace, not the
// commissioner's chat environment. No additional permission is conferred.
import {hostname,userInfo,platform} from 'node:os';
import {access} from 'node:fs/promises';
import {readNativeContext} from './native-context-reader.mjs';

export async function workerContext({mode,roots,taskgraph,continuation,brief},{
 identity=()=>({host:hostname(),user:userInfo().username,platform:platform()}),
 context=readNativeContext,exists=p=>access(p).then(()=>true,()=>false)
}={}){
 const actual=identity(),root=roots[0];
 const project=await context({root,authority:'atlas-codex-project'}).catch(()=>({contextOutcome:'context_unavailable',instructions:[]}));
 const estate=await exists('/srv/atlas-estate/ATLAS-RUNTIME-OPERATIONS.md');
 const skill=taskgraph&&await exists('/opt/taskgraph/current/worker-skill/SKILL.md');
 const sourcePaths=project.instructions?.map(x=>x.path).filter(x=>typeof x==='string')??[];
 return [
  mode==='implement'?'Own the assigned engineering outcome. Investigate, implement, test, repair and report actual evidence. Do not stop at recommendations when implementation is feasible.':'Read-only investigation: inspect and report evidence; do not modify files.',
  'Native execution context: '+JSON.stringify({host:actual.host,user:actual.user,platform:actual.platform,cwd:root,workspaceRoots:roots,mode}),
  'Your native shell executes on the host in this workspace, not in the commissioning chat sandbox. Use native shell and editing tools within the effective profile. Confirm pwd, hostname, current user and repository status as relevant. Ordinary work within existing authority needs no extra permission; honour native denials and do not request additional elevation.',
  'Read applicable project instructions and the relevant code before changing it. Project instruction discovery: '+project.contextOutcome+(sourcePaths.length?'; sources: '+sourcePaths.join(', '):'')+'.',
  estate?'Read /srv/atlas-estate/ATLAS-RUNTIME-OPERATIONS.md for the actual estate execution and coordination procedures.':'',
  skill?'Use the installed TaskGraph worker skill /opt/taskgraph/current/worker-skill/SKILL.md and native tg CLI for the task.':'',
  taskgraph?'TaskGraph task: '+taskgraph.taskId+'; task revision: '+taskgraph.taskRevision+'; repository revision: '+taskgraph.repositoryRevision+'. Read the native task and its governing context before working. Do not mutate task lifecycle.':'',
  continuation?'Continue the same assignment using the existing thread context. Address the remaining work and verify the outcome; preserve earlier evidence.':'',
  mode==='implement'?'Establish the failing case or current behaviour, make the smallest appropriate actual change, run relevant checks and repair failures. Distinguish delivered work, blocked work and checks not run. A completed turn is not acceptance. If blocked, report the exact error and what you need rather than stop at a proposal.':'',
  'Assignment from the commissioner:',brief
 ].filter(Boolean).join('\n\n');
}
