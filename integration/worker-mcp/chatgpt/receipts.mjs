import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {mkdirSync, existsSync, lstatSync, chmodSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {homedir} from 'node:os';
import {NativeChatError} from './rpc.mjs';

export const defaultReceiptPath = () => process.env.STATE_DIRECTORY
  ? join(process.env.STATE_DIRECTORY, 'native-chat.sqlite') : join(
  process.env.XDG_STATE_HOME || join(homedir(), '.local/state'),
  'codex-native-chat', 'native-chat.sqlite'
);

/** Delivery receipts only. No identities, inbox bindings, prompts or tokens. */
const messageFingerprint = ({threadId, prompt}) => createHash('sha256').update(JSON.stringify({threadId, prompt})).digest('hex');

export function openReceiptStore(path = defaultReceiptPath(), {fingerprintOf = messageFingerprint} = {}) {
  mkdirSync(dirname(path), {recursive: true, mode: 0o700});
  if (existsSync(path)) {
    const file = lstatSync(path);
    if (!file.isFile() || file.uid !== process.getuid()) {
      throw new NativeChatError('wrong_receipt_owner', 'Use the current Unix owner’s delivery receipt store.');
    }
  }
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS native_chat_receipts(operation_id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, thread_id TEXT NOT NULL, state TEXT NOT NULL, receipt TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
  const read = operationId => {
    const row = db.prepare('SELECT operation_id,thread_id,state,receipt,created_at,updated_at FROM native_chat_receipts WHERE operation_id=?').get(operationId);
    return row ? {
      operationId: row.operation_id, threadId: row.thread_id, state: row.state,
      receipt: row.receipt ? JSON.parse(row.receipt) : null,
      createdAt: row.created_at, updatedAt: row.updated_at
    } : null;
  };
  const lookup = input => {
    const row = db.prepare('SELECT fingerprint FROM native_chat_receipts WHERE operation_id=?').get(input.operationId);
    if (!row) return null;
    if (row.fingerprint !== fingerprintOf(input)) throw new NativeChatError('operation_conflict', 'This operationId already refers to a different message.');
    return read(input.operationId);
  };
  return {
    read, lookup,
    reserve(input) {
      const {operationId, threadId} = input;
      const fingerprint = fingerprintOf(input);
      db.exec('BEGIN IMMEDIATE');
      try {
        const existing = lookup(input);
        if (existing) {
          db.exec('COMMIT');
          return {existing};
        }
        const at = new Date().toISOString();
        db.prepare("INSERT INTO native_chat_receipts VALUES(?,?,?,'sending',NULL,?,?)").run(operationId, fingerprint, threadId, at, at);
        db.exec('COMMIT');
        return {reserved: true};
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    submitted(operationId, receipt) {
      db.prepare("UPDATE native_chat_receipts SET state='submitted',receipt=?,updated_at=? WHERE operation_id=? AND state='sending'")
        .run(JSON.stringify(receipt), new Date().toISOString(), operationId);
    },
    verified(operationId, receipt) {
      db.prepare("UPDATE native_chat_receipts SET state='submitted',receipt=?,updated_at=? WHERE operation_id=? AND state IN ('sending','uncertain')")
        .run(JSON.stringify(receipt), new Date().toISOString(), operationId);
    },
    uncertain(operationId) {
      db.prepare("UPDATE native_chat_receipts SET state='uncertain',updated_at=? WHERE operation_id=? AND state='sending'")
        .run(new Date().toISOString(), operationId);
    },
    close: () => db.close()
  };
}
