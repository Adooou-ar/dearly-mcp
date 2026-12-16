import { startOfDay } from './appointments.js';
import { deferredUntil } from './timing.js';

// A model can still be finishing a same-day work after saving its card.
// The bounded hold releases a saved card even after a worker crash.
export function deliverySnapshot(box) {
  const {timezone,paused}=box.settings();
  const report={timezone,paused,nextAt:null,due:[]};
  if(paused) return report;
  const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});
  const today=calendar.format(box.clock());
  const enabled=new Map(box.events().filter(e=>e.mode!=='disabled').map(e=>[e.id,e]));
  const rows=box.db.prepare(`SELECT g.id,g.event_id,g.day,g.lease,h.expires
    FROM gifts g LEFT JOIN preparation_attempts a ON a.day=g.day AND a.event_id=g.event_id
    LEFT JOIN automation_holds h ON h.attempt_id=a.attempt_id
    WHERE g.delivered IS NULL AND g.card IS NOT NULL AND g.day>=? ORDER BY g.day,g.id`)
    .all(today.slice(0,4)+'-01-01');
  let next=Infinity;
  for(const row of rows) {
    const event=enabled.get(row.event_id);
    if(!event || event.firstCelebrationDate>row.day || !box.membersEnabled(row,enabled)) continue;
    if(row.day>today) {
      next=Math.min(next,Date.parse(startOfDay(row.day,calendar)));
      break;
    }
    const at=Math.max(row.lease||0,row.expires||0,deferredUntil(box,row.id));
    if(at>+box.clock()) next=Math.min(next,at);
    else report.due.push(row.id);
  }
  if(Number.isFinite(next)) report.nextAt=new Date(next).toISOString();
  return report;
}

export function rememberGreeting(box,job,text) {
  const words=typeof text==='string'?text.trim():'';
  if(!words || words.length>240 || /<!--|<html|https?:|eventId|attemptId|workshop_|gift_save|^SKIP$/i.test(words)) return;
  const row=box.db.prepare(`SELECT g.id,g.card,g.content FROM gifts g JOIN preparation_attempts a
    ON a.event_id=g.event_id AND a.day=g.day WHERE g.event_id=? AND g.day=? AND a.attempt_id=?
    AND g.card IS NOT NULL AND g.token IS NULL AND g.delivered IS NULL`).get(job.eventId,job.date,job.attemptId);
  if(row && !words.includes(row.card) && !(row.content && words.includes(row.content)))
    box.db.prepare('INSERT OR IGNORE INTO delivery_outbox(gift_id,greeting) VALUES(?,?)').run(row.id,words);
}

// Freeze the reference and timestamp before crossing the chat storage boundary.
// The host must use a unique (conversationId, id) and return true on a replay.
export async function deliverDue(box,{target,saveOnce,notify,isOnline},onError) {
  const results=[];
  for(const giftId of deliverySnapshot(box).due) {
    try {
      const item=box.transaction(()=>{
        if(deferredUntil(box,giftId)>+box.clock()) return;
        const {gift,token}=box.execute('delivery_claim',{giftId});
        if(!gift) return;
        const fallback=gift.kind==='card'?'写了一张贺卡给你。':'给你准备了一份礼物，拆开看看？';
        box.db.prepare('INSERT OR IGNORE INTO delivery_outbox(gift_id,greeting) VALUES(?,?)').run(giftId,fallback);
        box.db.prepare(`UPDATE delivery_outbox SET sent_at=max(?,coalesce(
          (SELECT max(sent_at)+1 FROM delivery_outbox),0)) WHERE gift_id=? AND sent_at IS NULL`)
          .run(+box.clock(),giftId);
        const message=box.db.prepare('SELECT gift_id AS id,greeting,sent_at AS time FROM delivery_outbox WHERE gift_id=?').get(giftId);
        return {token,message};
      });
      if(!item) continue;
      const receipt=await saveOnce({...item.message,target,role:'assistant'});
      // Only an explicit "definitely not written" response may move the
      // timestamp. An ambiguous timeout always retries the frozen message.
      const wait=receipt?.deferMinutes;
      if(Number.isSafeInteger(wait) && wait>=1 && wait<=60) {
        box.transaction(()=>{
          const updated=box.db.prepare('UPDATE gifts SET lease=? WHERE id=? AND token=? AND delivered IS NULL')
            .run(+box.clock()+wait*60000,giftId,item.token);
          if(updated.changes) box.db.prepare('UPDATE delivery_outbox SET sent_at=NULL WHERE gift_id=?').run(giftId);
        });
        continue;
      }
      if(receipt!==true)
        throw Error('Message not persisted. Receipt withheld.');
      box.transaction(()=>{
        box.execute('delivery_ack',{giftId,token:item.token});
        if(notify && box.settings().notifications && !isOnline())
          box.db.prepare('UPDATE delivery_outbox SET push_due=1 WHERE gift_id=? AND opened_at IS NULL').run(giftId);
      });
      results.push(giftId);
    } catch(error) { onError(error,{phase:'delivery',giftId}); }
  }
  return results;
}

// Push retries have their own reservation. A successful chat receipt must not
// erase a quiet-hours reminder. Recheck opt-in and date before every send.
export async function sendReminders(box,{notify,isOnline,target},onError) {
  if(!notify || isOnline()) return;
  const {db}=box;
  for(;;) {
    const giftId=box.transaction(()=>{
      const {notifications,paused,timezone}=box.settings();
      if(paused || !notifications || isOnline() || deferredUntil(box)>+box.clock()) return;
      const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',hourCycle:'h23'}).format(box.clock()));
      if(hour<8 || hour>=23) return;
      const now=+box.clock();
      const enabled=new Set(box.events().filter(e=>e.mode!=='disabled').map(e=>e.id));
      const today=box.today();
      const row=db.prepare(`SELECT g.id,g.event_id,g.day FROM delivery_outbox o JOIN gifts g ON g.id=o.gift_id
        WHERE o.push_due=1 AND g.delivered IS NOT NULL AND g.notified IS NULL AND o.opened_at IS NULL
        AND g.day BETWEEN ? AND ? AND coalesce(o.push_lease,0)<=? ORDER BY o.sent_at`)
        .all(today.slice(0,4)+'-01-01',today,now).find(g=>enabled.has(g.event_id) && box.membersEnabled(g,enabled));
      if(!row) return;
      db.prepare('UPDATE delivery_outbox SET push_lease=? WHERE gift_id=?').run(now+300000,row.id);
      return row.id;
    });
    if(!giftId) return;
    try {
      if(await notify({target,giftId,message:'有个小惊喜等你拆。'})===true) {
        box.transaction(()=>{
          db.prepare('UPDATE gifts SET notified=? WHERE id=?').run(box.clock().toISOString(),giftId);
          db.prepare('UPDATE delivery_outbox SET push_due=0 WHERE gift_id=?').run(giftId);
        });
      }
    } catch(error) { onError(error,{phase:'notification',giftId}); }
  }
}
