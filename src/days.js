import { revision } from './remake.js';

// A day is a local Gregorian date. Manual preparation and the scheduler both
// take this view inside the same SQLite write transaction as their reservation.
export function initializeDays(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS preparation_attempts (
      event_id TEXT NOT NULL, day TEXT NOT NULL, attempt_id TEXT NOT NULL UNIQUE,
      state TEXT NOT NULL, started_at TEXT NOT NULL, PRIMARY KEY(event_id,day));
    CREATE TABLE IF NOT EXISTS day_batches (
      day TEXT PRIMARY KEY, owner TEXT NOT NULL, members TEXT NOT NULL, optional INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS workshop (
      event_id TEXT NOT NULL, day TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(event_id,day));
    CREATE INDEX IF NOT EXISTS gifts_by_day ON gifts(day);
    CREATE INDEX IF NOT EXISTS attempts_by_day ON preparation_attempts(day);
    CREATE TABLE IF NOT EXISTS removed_defaults (id TEXT PRIMARY KEY);
  `);
  // Older installations can already have multiple finished gifts on a day.
  // Keep every payload, and count the day once without rewriting the originals.
  db.exec(`INSERT OR IGNORE INTO day_batches(day,owner,members,optional)
    SELECT g.day,MIN(g.event_id),json_array(MIN(g.event_id)),
           MIN(CASE WHEN json_extract(e.value,'$.mode')='auto' THEN 1 ELSE 0 END)
    FROM gifts g JOIN events e ON e.id=g.event_id
    WHERE g.card IS NOT NULL AND NOT EXISTS(SELECT 1 FROM day_batches b WHERE b.day=g.day)
    GROUP BY g.day`);
}

function byDay(rows) {
  const map=new Map();
  for(const row of rows) {
    if(!map.has(row.day)) map.set(row.day,[]);
    map.get(row.day).push(row);
  }
  return map;
}

export class Days {
  constructor(box) {
    this.box=box;
    this.today=box.today();
    this.settings=box.settings();
    this.events=box.events().filter(e=>e.mode!=='disabled');
    const monthStart=this.today.slice(0,7)+'-01';
    const rows=sql=>box.db.prepare(sql).all(monthStart);
    // Early versions could leave an empty row after clearing the wrapping.
    this.gifts=byDay(rows(`SELECT id,event_id,day,card IS NOT NULL AS ready FROM gifts
      WHERE day>=? AND (card IS NOT NULL OR idea!='' OR EXISTS(
        SELECT 1 FROM gift_appearances WHERE gift_id=gifts.id))`));
    this.attempts=byDay(rows('SELECT * FROM preparation_attempts WHERE day>=?'));
    this.batches=new Map(rows('SELECT * FROM day_batches WHERE day>=?').map(b=>[b.day,b]));
    this.used=new Map();
    this.busy=new Set();
    // When the user reduces the cap, honor completed gifts first. Among
    // pending plans, save the earliest celebration dates within the new cap.
    const dates=[...new Set([...this.gifts.keys(),...this.attempts.keys()])];
    dates.sort((a,b)=>Number(this.ready(b))-Number(this.ready(a)) || a.localeCompare(b));
    for(const day of dates) {
      const ready=this.ready(day);
      if(!ready && day<this.today) continue;
      const active=this.active(day);
      const live=this.liveAttempt(day);
      const draft=this.draft(day);
      if(!ready && !live && !draft) continue;
      const optional=ready ? this.batches.get(day)?.optional===1 :
        active.length>0 && active.every(e=>e.mode==='auto');
      if(optional) {
        const month=day.slice(0,7);
        const count=(this.used.get(month)||0)+1;
        if(count<=this.settings.autoPerMonth) this.busy.add(day);
        this.used.set(month,count);
      }
    }
  }
  active(day) {
    return this.events.filter(e=>(!e.firstCelebrationDate || day>=e.firstCelebrationDate) && this.box.matches(e,day));
  }
  ready(day) { return this.gifts.get(day)?.some(g=>g.ready)??false; }
  draft(day) {
    return this.gifts.get(day)?.find(g=>!g.ready && this.events.some(e=>e.id===g.event_id));
  }
  liveAttempt(day) {
    return this.attempts.get(day)?.find(a=>a.state!=='skipped' && this.events.some(e=>e.id===a.event_id));
  }
  // A mandatory celebration does not consume a second slot for a coincident date.
  select(day,preferred) {
    if(this.settings.paused || day<this.today || this.ready(day)) return {blocked:'Day already closed'};
    const all=this.active(day);
    const required=all.some(e=>e.mode==='celebrate');
    if(!all.length) return {blocked:'No eligible occasion'};
    const {autoPerMonth}=this.settings;
    const free=(this.used.get(day.slice(0,7))||0)<autoPerMonth;
    if(!required && (!autoPerMonth || (!free && !this.busy.has(day)))) {
      return {blocked:'Optional surprise monthly limit reached'};
    }
    if(!required && this.attempts.get(day)?.some(a=>a.state==='skipped')) {
      return {blocked:'This optional day was skipped'};
    }
    const occasions=all.filter(e=>e.mode==='celebrate' || autoPerMonth>0)
      .sort((a,b)=>Number(b.mode==='celebrate')-Number(a.mode==='celebrate')||a.id.localeCompare(b.id));
    // A running job or draft may already include private details of a
    // newly disabled occasion. Never silently relabel it as a different one.
    const batch=this.batches.get(day);
    if(batch && (this.gifts.has(day) || this.attempts.get(day)?.some(a=>a.state!=='skipped')) &&
       JSON.parse(batch.members).some(id=>!occasions.some(e=>e.id===id))) {
      return {blocked:'A merged occasion is disabled or no longer eligible'};
    }
    const locked=this.liveAttempt(day)?.event_id || this.draft(day)?.event_id;
    const event=occasions.find(e=>e.id===(locked||preferred)) || occasions[0];
    if(locked && locked!==event.id) return {blocked:'Day reserved by another occasion'};
    const version=revision(this.box.db,day);
    return {event,occasions,required,...(version?{preparationKey:version.preparation_key}:{})};
  }
  remember(day,group) {
    this.box.db.prepare(`INSERT INTO day_batches(day,owner,members,optional) VALUES(?,?,?,?)
      ON CONFLICT(day) DO UPDATE SET owner=excluded.owner,members=excluded.members,optional=excluded.optional`)
      .run(day,group.event.id,JSON.stringify(group.occasions.map(e=>e.id)),Number(!group.required));
  }
  // Resolve an actual write, including direct calls that skipped the read-only list.
  require(day,eventId) {
    const group=this.select(day,eventId);
    if(group.blocked) throw new Error(group.blocked);
    if(group.event.id!==eventId) throw new Error('One gift per date. Use the eventId from preparation_list or the current job.');
    return group;
  }
}
