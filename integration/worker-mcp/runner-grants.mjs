// Renewable account credentials and existing session receipts share the
// runner's private database. Session acceptance remains in workforce authority.
import {DatabaseSync} from 'node:sqlite';
export function createRunnerStore(path){
 const db=new DatabaseSync(path);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS grants(session_id TEXT PRIMARY KEY, subject TEXT NOT NULL, access_token TEXT NOT NULL, refresh_token TEXT NOT NULL, expires_at INTEGER NOT NULL, next_at INTEGER NOT NULL, status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS account_grants(subject TEXT PRIMARY KEY, access_token TEXT NOT NULL, refresh_token TEXT NOT NULL, expires_at INTEGER NOT NULL, verified INTEGER NOT NULL);
`);
 const columns=db.prepare('PRAGMA table_info(grants)').all().map(c=>c.name);
 if(!columns.includes('activation_id'))db.exec('ALTER TABLE grants ADD COLUMN activation_id TEXT');
 if(!columns.includes('recovery_reported'))db.exec('ALTER TABLE grants ADD COLUMN recovery_reported INTEGER NOT NULL DEFAULT 0');
 const account=subject=>{
  const r=db.prepare('SELECT * FROM account_grants WHERE subject=?').get(subject);
  return r?{subject:r.subject,accessToken:r.access_token,refreshToken:r.refresh_token,expiresAt:r.expires_at,verified:Boolean(r.verified)}:null;
 };
 const saveAccount=g=>{
  db.prepare('INSERT INTO account_grants VALUES(?,?,?,?,?) ON CONFLICT(subject) DO UPDATE SET access_token=excluded.access_token,refresh_token=excluded.refresh_token,expires_at=excluded.expires_at,verified=excluded.verified')
   .run(g.subject,g.accessToken,g.refreshToken,g.expiresAt,g.verified===false?0:1);
  if(g.verified!==false)db.prepare("UPDATE grants SET status='active',next_at=0 WHERE subject=? AND status='reauthorisation_required'").run(g.subject);
 };
 const map=r=>{
  if(!r)return null;
  // Legacy session-bound credentials remain usable until native renewal.
  const credential=r.status==='active'?account(r.subject):null;
  return {sessionId:r.session_id,subject:r.subject,
   accessToken:credential?.accessToken??r.access_token,refreshToken:credential?.refreshToken??r.refresh_token,
   expiresAt:credential?.expiresAt??r.expires_at,verified:credential?.verified??true,
   nextAt:r.next_at,status:r.status,activationId:r.activation_id};
 };
 const forgetAccount=(subject,status)=>{
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare('DELETE FROM account_grants WHERE subject=?').run(subject);
   db.prepare("UPDATE grants SET status=?,access_token='',refresh_token='',expires_at=0,recovery_reported=0 WHERE subject=? AND status='active'").run(status,subject);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e}
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
 };
 return {
  account,saveAccount,forgetAccount,
  activate(id,subject,activationId){db.prepare("UPDATE grants SET activation_id=? WHERE session_id=? AND subject=? AND status='active'").run(activationId,id,subject)},
  save(g){
   db.exec('BEGIN IMMEDIATE');
   try{
    saveAccount(g);
    db.prepare("INSERT INTO grants(session_id,subject,access_token,refresh_token,expires_at,next_at,status,activation_id,recovery_reported) VALUES(?,?,'','',0,?,'active',?,0) ON CONFLICT(session_id) DO UPDATE SET subject=excluded.subject,access_token='',refresh_token='',expires_at=0,next_at=excluded.next_at,status='active',activation_id=excluded.activation_id,recovery_reported=0")
     .run(g.sessionId,g.subject,g.nextAt,g.activationId??null);
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e}
  },
  get:id=>map(db.prepare('SELECT * FROM grants WHERE session_id=?').get(id)),
  due:now=>map(db.prepare("SELECT * FROM grants WHERE status='active' AND next_at<=? ORDER BY next_at,session_id LIMIT 1").get(now)),
  pendingRecovery:now=>map(db.prepare("SELECT * FROM grants WHERE status='reauthorisation_required' AND recovery_reported=0 AND activation_id IS NOT NULL AND next_at<=? ORDER BY next_at LIMIT 1").get(now)),
  recoveryAck(id,activationId){db.prepare('UPDATE grants SET recovery_reported=1 WHERE session_id=? AND activation_id=?').run(id,activationId)},
  recoveryDelay(id,activationId,at){db.prepare("UPDATE grants SET next_at=? WHERE session_id=? AND activation_id=? AND status='reauthorisation_required'").run(at,id,activationId)},
  delay(id,at){db.prepare("UPDATE grants SET next_at=? WHERE session_id=? AND status='active'").run(at,id)},
  retire(id,status){
   const row=db.prepare('SELECT subject FROM grants WHERE session_id=?').get(id);
   if(status==='reauthorisation_required'&&row){forgetAccount(row.subject,status);return}
   db.prepare("UPDATE grants SET status=?,access_token='',refresh_token='',expires_at=0 WHERE session_id=?").run(status,id);
   db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  },
  close(){db.close()}
 };
}
