import {createHash} from 'node:crypto';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const valid = v => typeof v === 'string' && v.trim().length > 0;

// All inputs come from trusted host adapters. No raw model output is forwarded.
// A binding is a snapshot of an explicitly enrolled route, never an access grant.
export function eventFor(binding, receipt, result, summary) {
  const b = binding;
  if (![b.issuer,b.subject,b.owner,b.project,b.request,b.thread,b.anchor,b.from,b.to,
        b.conversation,b.host,b.epoch].every(valid) || b.from === b.to ||
      receipt.status !== 'accepted' || receipt.nextRequestId ||
      receipt.issuer !== b.issuer || receipt.subject !== b.subject ||
      receipt.binding?.id !== 'member-own' || receipt.binding.revision !== '1' ||
      receipt.workerEvidence?.ownerFingerprint !== b.owner ||
      receipt.projectId !== b.project || receipt.requestId !== b.request ||
      receipt.threadId !== b.thread || receipt.turnId !== b.anchor ||
      result.readback !== 'native_history_verified' || result.turnId !== b.anchor ||
      result.threadId !== b.thread || result.requestId !== b.request ||
      result.origin !== 'worker' || result.trigger === 'communications-inbox') return null;
  let turn = b.anchor;
  if (receipt.nativeGoal) {
    turn = result.completionTurnId;
    if (result.assignmentStatus !== 'complete' || !valid(turn) ||
        result.goalStatus !== 'complete' || result.turnStatus !== 'completed') return null;
  } else if (!['completed','failed','interrupted','cancelled'].includes(result.turnStatus)) return null;
  if (!summary || ![summary.criterion,summary.evidence,summary.gap,summary.decision].every(valid)) return null;
  const key = digest([b.issuer,b.subject,b.host,b.project,b.request,b.thread,b.anchor]);
  const text = [summary.criterion, 'Worker result '+result.turnStatus+' at '+turn,
    'Evidence '+summary.evidence, 'Remaining '+summary.gap, 'Decision '+summary.decision].join('\n');
  return {key, route:digest([b.owner,b.from,b.to,b.conversation,b.epoch]), message:{
    message_id:'progress-'+key,conversation_id:b.conversation,from_inbox:b.from,to_inbox:b.to,text
  }};
}

// Use the owner's private SQLite connection. A committed reservation precedes
// external I/O. After an ambiguous exit, only receipt reconciliation is allowed.
export function outbox(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS worker_progress (
    id TEXT PRIMARY KEY, route TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL,
    reply TEXT)`);
  const get = db.prepare('SELECT * FROM worker_progress WHERE id=?');
  const insert = db.prepare("INSERT OR IGNORE INTO worker_progress VALUES (?,?,?,'queued',NULL)");
  const move = db.prepare('UPDATE worker_progress SET state=?, reply=? WHERE id=? AND state=?');
  const matches = (row,event) => row && row.route === event.route && row.payload === JSON.stringify(event.message);
  return {
    async enqueue(event, current) {
      if (!event || !await current(event)) return 'ignored';
      insert.run(event.key,event.route,JSON.stringify(event.message));
      const row = get.get(event.key);
      return matches(row,event) ? row.state : 'conflict';
    },
    async dispatch(event, current, assistantSend) {
      const row = get.get(event.key);
      if (!matches(row,event)) return 'conflict';
      if (row.state !== 'queued') return row.state;
      if (!await current(event)) {
        move.run('revoked',null,event.key,'queued');
        return get.get(event.key).state;
      }
      if (db.isTransaction) throw Error('dispatch requires autocommit');
      if (move.run('reserved',null,event.key,'queued').changes) {
        await assistantSend(JSON.parse(row.payload));
      }
      return get.get(event.key).state;
    },
    async reconcile(event, current, history) {
      const row = get.get(event.key);
      if (!matches(row,event)) return 'conflict';
      if (!['reserved','delivered'].includes(row.state) || !await current(event)) return row.state;
      const m = JSON.parse(row.payload);
      const {messages} = await history({conversation_id:m.conversation_id});
      const original = messages.find(x=>x.id===m.message_id && x.conversation_id===m.conversation_id &&
        x.sender===m.from_inbox && x.recipient===m.to_inbox && x.text===m.text && x.delivery?.state==='delivered');
      if (!original) return row.state;
      const reply = messages.find(x=>x.parent===m.message_id && x.conversation_id===m.conversation_id &&
        x.sender===m.to_inbox && x.recipient===m.from_inbox && x.final===true &&
        x.delivery?.state==='delivered' && x.state==='completed' && valid(x.id));
      if (reply && original.state==='replied') move.run('acknowledged',reply.id,event.key,row.state);
      else move.run('delivered',null,event.key,'reserved');
      return get.get(event.key).state;
    }
  };
}

// Call on an observation, restart recovery or a correlated receipt change.
// Dependencies are supplied by the enrolled owner's host, never by a worker.
export async function onObservation(box, binding, source, communications) {
  const inspect = async () => {
    const snapshot = await source.readCurrent(binding);
    if (!snapshot) return null;
    const {receipt,observation,summary,trigger} = snapshot;
    if (!trigger || trigger === 'communications-inbox') return null;
    return eventFor(binding,receipt,{...observation,origin:'worker',trigger},summary);
  };
  const event = await inspect();
  if (!event) return 'ignored';
  const current = async candidate => {
    const fresh = await inspect();
    return !!fresh && JSON.stringify(fresh) === JSON.stringify(candidate) &&
      await source.authorized(binding) === true;
  };
  const status = await box.enqueue(event,current);
  if (status === 'queued') {
    await box.dispatch(event,current,args=>communications.assistant_send(args));
  } else if (!['reserved','delivered'].includes(status)) return status;
  return box.reconcile(event,current,args=>communications.assistant_history(args));
}
