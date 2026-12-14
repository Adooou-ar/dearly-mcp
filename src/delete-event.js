import { createHash, randomUUID } from 'node:crypto';

// Preview and commit are separate calls. Recompute the scope inside the writer
// transaction so an old confirmation cannot remove a newly arrived gift.
export function deleteEvent(box,{id,confirmation,history},builtin) {
  const {db}=box;
  const event=box.events().find(e=>e.id===id);
  if(!event) throw new Error('Event not found');
  const batches=db.prepare(`SELECT * FROM day_batches WHERE owner=? OR
    EXISTS(SELECT 1 FROM json_each(members) WHERE value=?) ORDER BY day`).all(id,id);
  // Keep unrelated cards and image-heavy drafts out of the preview.
  const scope=` WHERE event_id=? OR (event_id,day) IN (
    SELECT owner,day FROM day_batches b WHERE EXISTS(SELECT 1 FROM json_each(b.members) WHERE value=?)
  ) ORDER BY day,event_id`;
  const gifts=db.prepare('SELECT * FROM gifts'+scope).all(id,id);
  const jobs=db.prepare('SELECT * FROM preparation_attempts'+scope).all(id,id);
  const studio=db.prepare('SELECT * FROM workshop'+scope).all(id,id);
  const withdrawn=db.prepare(`SELECT id, day FROM withdrawn_gifts WHERE
    EXISTS(SELECT 1 FROM json_each(members) WHERE value=?) ORDER BY id`).all(id);
  const digest=createHash('sha256');
  for(const row of [event,...batches,...gifts,...jobs,...studio,...withdrawn]) digest.update(JSON.stringify(row));
  const look=db.prepare('SELECT * FROM gift_appearances WHERE gift_id=?');
  for(const g of gifts) digest.update(JSON.stringify(look.get(g.id)??null));
  const code=digest.digest('hex');
  const summary={
    id,name:event.name,alreadyReceived:gifts.filter(g=>g.delivered).length,
    withdrawn:withdrawn.length,
    pendingOrDraft:gifts.filter(g=>!g.delivered).length,
    sharedDates:batches.filter(b=>JSON.parse(b.members).length>1).map(b=>b.day),
    activeJobs:jobs.filter(j=>j.state!=='skipped' && !gifts.some(g=>g.day===j.day && g.card)).length
  };
  if(!confirmation) return {deleted:false,...summary,confirmation:code,
    warning:'先向用户核对范围。已收起的合并原稿、未领取礼物（含整份合并礼物）、计划、草稿和预约将移除。已收礼物可保留或连同合并礼物一起删除。备份、外部文件和聊天记录不受影响。'};
  if(confirmation!==code || !history) throw new Error('Preview again and confirm the current scope and history choice');
  for(const row of withdrawn) db.prepare('DELETE FROM withdrawn_gifts WHERE id=?').run(row.id);
  for(const row of studio) db.prepare('DELETE FROM workshop WHERE event_id=? AND day=?').run(row.event_id,row.day);
  for(const job of jobs) db.prepare('DELETE FROM preparation_attempts WHERE attempt_id=?').run(job.attempt_id);
  for(const g of gifts) {
    if(history==='keep' && g.delivered) {
      // Detach the deleted occasion while preserving the original collectible.
      db.prepare("UPDATE gifts SET event_id=?,idea='' WHERE id=?").run(g.event_id===id ? randomUUID() : g.event_id,g.id);
      continue;
    }
    db.prepare('DELETE FROM gift_appearances WHERE gift_id=?').run(g.id);
    db.prepare('DELETE FROM gifts WHERE id=?').run(g.id);
  }
  for(const batch of batches) {
    const retained=db.prepare('SELECT event_id FROM gifts WHERE day=? AND delivered IS NOT NULL').get(batch.day);
    if(!retained) db.prepare('DELETE FROM day_batches WHERE day=?').run(batch.day);
    else db.prepare('UPDATE day_batches SET owner=?,members=? WHERE day=?').run(retained.event_id,
      JSON.stringify(JSON.parse(batch.members).filter(member=>member!==id)),batch.day);
  }
  if(builtin) db.prepare('INSERT OR IGNORE INTO removed_defaults(id) VALUES(?)').run(id);
  db.prepare('DELETE FROM events WHERE id=?').run(id);
  return {deleted:true,history,removedGifts:gifts.filter(g=>!g.delivered||history==='erase').length};
}
