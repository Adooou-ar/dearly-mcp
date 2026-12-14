import { randomUUID } from 'node:crypto';

export function initializeRemakes(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS day_revisions (
      day TEXT PRIMARY KEY, preparation_key TEXT NOT NULL, wait_for TEXT);
    CREATE TABLE IF NOT EXISTS withdrawn_gifts (
      id TEXT PRIMARY KEY, day TEXT NOT NULL, members TEXT NOT NULL, original TEXT NOT NULL);
  `);
}

// Run inside the same write transaction as the mode change. Keep the old
// work privately, outside every claim, notification, collection and draft query.
export function separateOccasions(box,id) {
  const {db}=box;
  const batches=db.prepare(`SELECT * FROM day_batches WHERE day>=?
    AND json_array_length(members)>1 AND EXISTS (SELECT 1 FROM json_each(members) WHERE value=?)`).all(box.today(),id);
  for(const batch of batches) {
    const {owner,day,members}=batch;
    const pair=[owner,day];
    const gift=db.prepare('SELECT * FROM gifts WHERE event_id=? AND day=?').get(...pair);
    // A claim can already be visible even if the receipt has not arrived.
    if(gift?.token || gift?.delivered) continue;
    const attempt=db.prepare('SELECT * FROM preparation_attempts WHERE event_id=? AND day=?').get(...pair);
    if(attempt?.state==='skipped' || (!attempt && !gift)) continue;
    const studio=db.prepare('SELECT value FROM workshop WHERE event_id=? AND day=?').get(...pair);
    const appearance=gift && db.prepare('SELECT value FROM gift_appearances WHERE gift_id=?').get(gift.id);
    const key=randomUUID();
    db.prepare('INSERT INTO withdrawn_gifts VALUES(?,?,?,?)')
      .run(key,day,members,JSON.stringify({attemptId:attempt?.attempt_id,gift,studio,appearance}));
    if(gift) {
      db.prepare('DELETE FROM gift_appearances WHERE gift_id=?').run(gift.id);
      db.prepare('DELETE FROM gifts WHERE id=?').run(gift.id);
    }
    db.prepare('DELETE FROM workshop WHERE event_id=? AND day=?').run(...pair);
    db.prepare('DELETE FROM day_batches WHERE day=?').run(day);
    db.prepare('DELETE FROM preparation_attempts WHERE event_id=? AND day=?').run(...pair);
    // An old worker can have the very same event ID and day. Its writes must
    // fail even when they race a restart, another host, or a second remake.
    const waitFor=attempt?.state==='started' && !gift?.card ? attempt.attempt_id : null;
    db.prepare('INSERT OR REPLACE INTO day_revisions VALUES(?,?,?)').run(day,key,waitFor);
  }
}

export function revision(db,day) {
  return db.prepare('SELECT preparation_key,wait_for FROM day_revisions WHERE day=?').get(day);
}

export function checkRevision(db,day,key) {
  if(revision(db,day)?.preparation_key!==key)
    throw new Error('Superseded preparation. Discard previous context. Use the new preparationKey from a fresh task.');
}
