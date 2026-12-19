// Explicit Atlas remote projects already configured in Project Pulse.
// Do not infer publication authority from arbitrary native project names.
export const pulseProjects=new Set(['atlas-estate','codex']);
export const pulseBinding=b=>pulseProjects.has(b?.projectId)&&typeof b.taskId==='string'&&b.taskId.startsWith(b.projectId+'/');
