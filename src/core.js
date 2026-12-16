import { initializeRemakes, separateOccasions, checkRevision } from './remake.js';
import { Days, initializeDays } from './days.js';
import { deleteEvent } from './delete-event.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import lunar from 'lunar-javascript';
import { z } from 'zod';
import { appearanceInput, prepareAppearance, appearanceSummary } from './appearance.js';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const text = z.string().trim().min(1).max(20000);
const person = z.string().trim().min(1).max(80).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/u).nullable().optional();
const mode = z.enum(['celebrate', 'disabled', 'auto']);
const eventName = z.string().trim().min(1).max(100);
const reason = z.string().trim().min(1).max(200).regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/u);
const nameKey = value => value.normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v;
}, 'Invalid calendar date');
const preparationKey=z.string().uuid().optional().describe('仅补做任务需要。原样传回本次任务的 preparationKey，不要沿用旧任务内容。');
export const schemas = {
  settings_get: z.object({}),
  automation_status: z.object({}).strict(),
  settings_set: z.object({
    senderName: person.describe('按本人确认的写法设置送礼人落款。非空时贺卡末行必须单独写这个名字。null 清除。'),
    recipientName: person.describe('收礼人希望使用的称呼。不要猜测或翻译，null 清除。'),
    timezone: z.string().refine(v => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }).optional(),
    notifications: z.boolean().optional(), paused: z.boolean().optional(),
    allowAutonomousAnniversaries: z.boolean().optional().describe('默认关闭。仅按用户明确要求更改。允许机在聊天时用 anniversary_add_today 记下今天，不能据此修改已有日子。'),
    allowCustomAppearance: z.boolean().optional().describe('仅按用户明确要求开关。允许机为新礼物自制礼盒/贺卡外观；不触发生成或改变已收到的礼物。'),
    preparationDays: z.number().int().min(1).max(60).optional(),
    autoPerMonth: z.number().int().min(0).max(10).optional()
  }).strict(),
  events_list: z.object({}),
  anniversary_add_today: z.object({
    name: eventName.describe('今天值得纪念的事，简短命名。'),
    reason: reason.describe('用一句话概括缘由。只用已授权的信息，避免敏感细节和聊天原文。')
  }).strict(),
  event_set: z.object({ id, name: eventName.optional(), mode:mode.optional(),
    reason: reason.nullable().optional().describe('按用户要求补充或修改纪念缘由，省略保留，null 清除。'),
    calendar: z.enum(['solar', 'lunar']).optional(), month: z.number().int().min(1).max(12).optional(),
    day: z.number().int().min(1).max(31).optional(), leapMonth: z.boolean().optional(),
    celebrateToday: z.boolean().optional().describe('仅在用户明确要求今天也庆祝或今天试玩时传 true；日期必须与用户时区的今天相符。默认新建事件跳过当天。'),
    tendency: z.string().trim().max(500).optional().describe('用户想收到的礼物或风格，作为创作参考。省略保留原偏好。') }).strict(),
  event_delete: z.object({id,confirmation:z.string().length(64).optional(),history:z.enum(['keep','erase']).optional()}).strict(),
  event_mode: z.object({ id, mode }),
  preparation_list: z.object({}),
  plan_save: z.object({ eventId: id, date, preparationKey, idea: text }),
  gift_appearance_save: z.object({ eventId: id, date, preparationKey, appearance: appearanceInput.nullable() }).strict(),
  gift_save: z.object({ eventId: id, date, preparationKey, card: text.describe('完整贺卡正文，含已设置的末行落款 senderName。追加作品时也须重传全文，不能只填标题或摘要。'), kind: z.enum(['card', 'text', 'html']), content: z.string().max(8*1024*1024).default('') }).superRefine((v, ctx) => {
    if (v.kind !== 'card' && !v.content.trim()) ctx.addIssue({ code: 'custom', message: 'Gift content required' });
  }),
  past_gifts_list: z.object({userRequested:z.literal(true)}).strict(),
  delivery_claim: z.object({giftId:id.optional(),pastGiftId:id.optional()}).strict().refine(a=>!a.giftId || !a.pastGiftId,'Choose one gift'),
  delivery_ack: z.object({ giftId: id, token: z.string().uuid() }),
  collection_list: z.object({}),
  collection_get: z.object({ giftId: id }),
  notification_list: z.object({}),
  notification_ack: z.object({ giftId: id })
};

const fullEvent=z.object({
  id,name:eventName,mode,calendar:z.enum(['solar','lunar']),
  month:z.number().int().min(1).max(12),day:z.number().int().min(1).max(31),
  leapMonth:z.boolean().default(false),tendency:z.string().max(500).default('按相处经历自由发挥'),
  reason:reason.nullable().optional()
}).superRefine((v,ctx)=>{
  if(v.calendar==='lunar' && v.day>30) ctx.addIssue({code:'custom',message:'Lunar day must be <= 30'});
  if(v.calendar==='solar' && (v.leapMonth || new Date(Date.UTC(2000,v.month-1,v.day)).getUTCMonth()!==v.month-1))
    ctx.addIssue({code:'custom',message:'Invalid solar month/day'});
});

const initialEvents = [
  ['new-year','元旦','solar',1,1,'新的开始'],
  ['children-day','儿童节','solar',6,1,'好玩、小游戏、探索'],
  ['halloween','万圣节','solar',10,31,'糖果寻宝、趣味机关'],
  ['christmas','圣诞节','solar',12,25,'圣诞树、氛围、互动'],
  ['spring-festival','春节','lunar',1,1,'团圆、新年心愿'],
  ['lantern-festival','元宵节','lunar',1,15,'灯谜、灯笼'],
  ['qixi','七夕','lunar',7,7,'相处回忆、心意'],
  ['mid-autumn','中秋节','lunar',8,15,'月亮、陪伴']
];

// Search calendar occurrences, not elapsed years: a leap month/day may skip years.
export function nextOccurrence(event, today) {
  const firstYear = Number(today.slice(0,4)) - (event.calendar === 'lunar' ? 1 : 0);
  for (let year=firstYear; year<=9999; year++) {
    let day;
    if (event.calendar === 'solar') {
      day = `${String(year).padStart(4,'0')}-${String(event.month).padStart(2,'0')}-${String(event.day).padStart(2,'0')}`;
    } else {
      const month = lunar.LunarYear.fromYear(year).getMonth(event.leapMonth ? -event.month : event.month);
      if (!month || event.day > month.getDayCount()) continue;
      day = lunar.Solar.fromJulianDay(month.getFirstJulianDay()+event.day-1).toYmd();
    }
    if (day > today && date.safeParse(day).success) return day;
  }
  throw new Error('No next occurrence within the supported four-digit calendar years');
}

export class Box {
  constructor(path, clock = () => new Date(), { filesDir = null } = {}) {
    this.clock = clock;
    this.filesDir = filesDir;
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, day TEXT NOT NULL,
        idea TEXT NOT NULL DEFAULT '', card TEXT, kind TEXT, content TEXT,
        delivered TEXT, token TEXT, lease INTEGER, notified TEXT, UNIQUE(event_id, day));
      CREATE TABLE IF NOT EXISTS gift_appearances (gift_id TEXT PRIMARY KEY, value TEXT NOT NULL,
        claimed_value TEXT, delivered_value TEXT);
      CREATE TABLE IF NOT EXISTS delivery_outbox (
        gift_id TEXT PRIMARY KEY REFERENCES gifts(id) ON DELETE CASCADE,
        greeting TEXT NOT NULL, sent_at INTEGER UNIQUE, push_due INTEGER NOT NULL DEFAULT 0,
        push_lease INTEGER, opened_at INTEGER);
      CREATE TABLE IF NOT EXISTS automation_holds (
        attempt_id TEXT PRIMARY KEY REFERENCES preparation_attempts(attempt_id) ON DELETE CASCADE,
        expires INTEGER NOT NULL);`);
    initializeDays(this.db);
    initializeRemakes(this.db);
    this.db.prepare('INSERT OR IGNORE INTO kv VALUES (?,?)').run('settings', JSON.stringify({ timezone:'Asia/Shanghai', notifications:false, paused:false, preparationDays:3, autoPerMonth:2 }));
    for (const [id,name,calendar,month,day,tendency] of initialEvents) this.db.prepare('INSERT OR IGNORE INTO events SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM removed_defaults WHERE id=?)').run(id,JSON.stringify({id,name,calendar,month,day,tendency,mode:'auto',leapMonth:false}),id);
  }
  close() { this.db.close(); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  settings() { return {allowCustomAppearance:false, allowAutonomousAnniversaries:false, ...JSON.parse(this.db.prepare('SELECT value FROM kv WHERE key=?').get('settings').value)}; }
  names() {
    const {senderName,recipientName}=this.settings();
    return {senderName:senderName??null,recipientName:recipientName??null};
  }
  checkCard(card) {
    const {senderName}=this.names();
    if (!senderName) return;
    const lines=card.trimEnd().split(/\r\n?|\n/u);
    if (lines.pop().trim()!==senderName || !lines.join('').trim()) {
      throw new Error('保留贺卡全文，并在最后单独一行准确署名 '+JSON.stringify(senderName)+'。请在本轮修改后再保存。');
    }
  }
  events() { return this.db.prepare('SELECT value FROM events ORDER BY id').all().map(r=>JSON.parse(r.value)); }
  today() { return new Intl.DateTimeFormat('en-CA',{timeZone:this.settings().timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(this.clock()); }
  matches(event, day) {
    const [y,m,d] = day.split('-').map(Number);
    if (event.calendar === 'solar') return m === event.month && d === event.day;
    const l = lunar.Solar.fromYmd(y,m,d).getLunar();
    return l.getMonth() === (event.leapMonth ? -event.month : event.month) && l.getDay() === event.day;
  }
  allowed(eventId, day) {
    const event = this.events().find(e=>e.id===eventId);
    if (!event || event.mode === 'disabled') throw new Error('Event missing or disabled');
    if (!this.matches(event,day)) throw new Error('Date does not match this event');
    if (event.firstCelebrationDate && day < event.firstCelebrationDate) throw new Error(`First celebration is ${event.firstCelebrationDate}; earlier dates are not eligible`);
    if (this.settings().paused) throw new Error('Surprises are paused');
    return event;
  }
  assertEditable(row) {
    if(row?.delivered || row?.token) throw new Error('Gift delivered or currently being delivered. Frozen from first claim.');
    const studio=row && this.db.prepare("SELECT json_extract(value,'$.published') AS published FROM workshop WHERE event_id=? AND day=?").get(row.event_id,row.day);
    if(studio?.published) throw new Error('Workshop gift already published. Cannot overwrite.');
  }
  reserve(eventId,day) {
    this.allowed(eventId,day);
    const row=this.db.prepare('SELECT * FROM gifts WHERE event_id=? AND day=?').get(eventId,day);
    this.assertEditable(row);
    if(row?.card) return row;
    if(day<this.today()) throw new Error('Cannot create a new surprise for a past date');
    const days=new Days(this);
    const group=days.require(day,eventId);
    days.remember(day,group);
    if(row) return row;
    const giftId=randomUUID();
    this.db.prepare('INSERT INTO gifts (id,event_id,day) VALUES (?,?,?)').run(giftId,eventId,day);
    return this.db.prepare('SELECT * FROM gifts WHERE id=?').get(giftId);
  }
  membersEnabled(gift,enabled) {
    const batch=this.db.prepare('SELECT members FROM day_batches WHERE day=? AND owner=?').get(gift.day,gift.event_id);
    if(!batch) return true;
    return JSON.parse(batch.members).every(id=>enabled.has(id));
  }
  due(past=false) {
    if (this.settings().paused) return [];
    const today=this.today(), start=today.slice(0,4)+'-01-01';
    const enabled = new Map(this.events().filter(e=>e.mode!=='disabled').map(e=>[e.id,e]));
    return this.db.prepare(`SELECT * FROM gifts g WHERE card IS NOT NULL AND delivered IS NULL AND day BETWEEN ? AND ?
      AND NOT EXISTS(SELECT 1 FROM preparation_attempts a JOIN automation_holds h USING(attempt_id)
        WHERE a.day=g.day AND a.event_id=g.event_id AND h.expires>?) ORDER BY day,id`)
      .all(past?'0001-01-01':start,past?(Number(today.slice(0,4))-1)+'-12-31':today,+this.clock()).filter(g=>{
        const event=enabled.get(g.event_id);
        return event && (!event.firstCelebrationDate || g.day>=event.firstCelebrationDate) && this.membersEnabled(g,enabled);
      });
  }
  run(name, input = {}) {
    if (!schemas[name]) throw new Error('Unknown tool');
    const a = schemas[name].parse(input);
    return this.transaction(()=>this.execute(name,a));
  }
  execute(name,a) {
    if(a.date && a.eventId) checkRevision(this.db,a.date,a.preparationKey);
    switch(name) {
      case 'automation_status': {
        const status=JSON.parse(this.db.prepare("SELECT value FROM kv WHERE key='automation_runtime'").get()?.value || 'null');
        const online=!!status && status.seen<=+this.clock() && status.seen+90000>+this.clock();
        const {paused,timezone,preparationDays,notifications}=this.settings();
        return {online,paused,timezone,preparationDays,notifications,
          preparation:online && status.preparation,delivery:online && status.delivery,
          push:online && status.push};
      }
      case 'settings_get': return this.settings();
      case 'settings_set': {
        const settings = {...this.settings(),...a};
        if(a.notifications===false) this.db.exec('UPDATE delivery_outbox SET push_due=0 WHERE push_due=1');
        this.db.prepare('UPDATE kv SET value=? WHERE key=?').run(JSON.stringify(settings),'settings');
        return settings;
      }
      case 'events_list': {
        const today=this.today();
        const {preparationDays}=this.settings();
        return this.events().map(e=>{
          if(e.mode==='disabled') return e;
          const nextDate=e.firstCelebrationDate>today ? e.firstCelebrationDate :
            this.matches(e,today) ? today : nextOccurrence(e,today);
          const prepareOn=new Date(Date.parse(nextDate+'T00:00:00Z')-preparationDays*86400000).toISOString().slice(0,10);
          return {...e,nextDate,prepareOn};
        });
      }
      case 'event_delete': return deleteEvent(this,a,initialEvents.some(e=>e[0]===a.id));
      case 'anniversary_add_today': {
        // The permission check and insert share the same BEGIN IMMEDIATE transaction.
        const settings = this.settings();
        if (settings.allowAutonomousAnniversaries !== true) throw new Error('Autonomous anniversaries are disabled');
        if (settings.paused) throw new Error('Surprises are paused');
        const today = this.today();
        const existing = this.events().find(e=>nameKey(e.name)===nameKey(a.name));
        if (existing) {
          if (existing.origin==='autonomous' && existing.recordedOn===today && existing.mode!=='disabled') {
            return {created:false,event:existing};
          }
          throw new Error('An event with this name already exists. Do not recreate or change it.');
        }
        const [,month,day] = today.split('-').map(Number);
        const event = {
          id:randomUUID(), name:a.name, reason:a.reason, origin:'autonomous', recordedOn:today,
          calendar:'solar', month, day, leapMonth:false, mode:'auto', tendency:'按相处经历自由发挥'
        };
        event.firstCelebrationDate = nextOccurrence(event,today);
        this.db.prepare('INSERT INTO events VALUES (?,?)').run(event.id,JSON.stringify(event));
        return {created:true,event};
      }
      case 'event_set': {
        const {celebrateToday=false,...patch}=a;
        const exists=this.events().find(e=>e.id===a.id);
        const event=fullEvent.parse({...exists,...patch});
        if (exists?.origin==='autonomous') {
          event.origin=exists.origin;
          event.recordedOn=exists.recordedOn;
        }
        if (event.reason===null) delete event.reason;
        const dateChanged = exists && ['calendar','month','day','leapMonth'].some(k=>exists[k]!==event[k]);
        if (dateChanged) {
          // Members of a shared gift have no gift row of their own.
          const tied=this.db.prepare(`WITH owners AS (
            SELECT owner,day FROM day_batches b WHERE EXISTS(SELECT 1 FROM json_each(b.members) WHERE value=?)
          ) SELECT 1 FROM gifts WHERE event_id=? OR (event_id,day) IN owners
            UNION ALL SELECT 1 FROM preparation_attempts WHERE day>=? AND state!='skipped'
              AND (event_id=? OR (event_id,day) IN owners) LIMIT 1`).get(a.id,a.id,this.today(),a.id);
          if(tied) throw new Error('Event already has plans; use a new ID for a changed date and disable the old event');
        }
        const today = this.today();
        if (celebrateToday && !this.matches(event,today)) throw new Error('celebrateToday requires an event matching today in the configured timezone');
        if (!exists || dateChanged) {
          event.firstCelebrationDate = celebrateToday ? today : nextOccurrence(event,today);
        } else if (exists.firstCelebrationDate) {
          event.firstCelebrationDate = celebrateToday && today < exists.firstCelebrationDate ? today : exists.firstCelebrationDate;
        }
        // Legacy events keep their existing schedule, including already saved gifts.
        this.db.prepare('INSERT INTO events VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(a.id,JSON.stringify(event));
        if(event.mode==='disabled' && exists && exists.mode!=='disabled') separateOccasions(this,a.id);
        return event;
      }
      case 'event_mode': {
        const event = this.events().find(e=>e.id===a.id);
        if (!event) throw new Error('Unknown event');
        event.mode = a.mode;
        this.db.prepare('UPDATE events SET value=? WHERE id=?').run(JSON.stringify(event),a.id);
        if(a.mode==='disabled') separateOccasions(this,a.id);
        return event;
      }
      case 'preparation_list': {
        if (this.settings().paused) return [];
        const result=[],days=new Days(this);
        const names=this.names();
        for(let offset=0;offset<=days.settings.preparationDays;offset++) {
          const day=new Date(Date.parse(days.today+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
          const group=days.select(day);
          if(group.blocked || days.liveAttempt(day)) continue;
          const gift=this.db.prepare('SELECT idea FROM gifts WHERE event_id=? AND day=?').get(group.event.id,day);
          result.push({...group,date:day,...names,plan:gift?.idea||null,allowCustomAppearance:days.settings.allowCustomAppearance});
        }
        return result;
      }
      case 'plan_save': {
        const row=this.reserve(a.eventId,a.date);
        if (row.card) throw new Error('Gift already saved');
        this.db.prepare('UPDATE gifts SET idea=? WHERE id=?').run(a.idea,row.id);
        return {giftId:row.id,occasions:new Days(this).require(a.date,a.eventId).occasions};
      }
      case 'gift_appearance_save': {
        if (a.appearance?.custom && !this.settings().allowCustomAppearance) throw new Error('Custom appearance is disabled; only the user may enable it');
        if (a.appearance === null) {
          this.allowed(a.eventId,a.date);
          const row=this.db.prepare('SELECT * FROM gifts WHERE event_id=? AND day=?').get(a.eventId,a.date);
          this.assertEditable(row);
          if(!row) return {giftId:null,appearance:null};
          this.db.prepare('DELETE FROM gift_appearances WHERE gift_id=?').run(row.id);
          if(!row.idea && !row.card) {
            this.db.prepare('DELETE FROM gifts WHERE id=?').run(row.id);
            if(!this.db.prepare('SELECT 1 FROM preparation_attempts WHERE day=?').get(a.date))
              this.db.prepare('DELETE FROM day_batches WHERE day=?').run(a.date);
          }
          return {giftId:row.id,appearance:null};
        }
        const row = this.reserve(a.eventId,a.date);
        const appearance = prepareAppearance(a.appearance,this.filesDir);
        this.db.prepare('INSERT INTO gift_appearances (gift_id,value) VALUES (?,?) ON CONFLICT(gift_id) DO UPDATE SET value=excluded.value,claimed_value=NULL,delivered_value=NULL').run(row.id,JSON.stringify(appearance));
        return {giftId:row.id,appearance:appearanceSummary(appearance)};
      }
      case 'gift_save': {
        this.checkCard(a.card);
        const row=this.reserve(a.eventId,a.date);
        const keepWork=a.kind==='card' && row.card && row.kind!=='card';
        const kind=keepWork?row.kind:a.kind;
        const content=keepWork?row.content:a.content;
        this.db.prepare('UPDATE gifts SET card=?,kind=?,content=? WHERE id=?').run(a.card,kind,content,row.id);
        return {giftId:row.id,ready:true,date:a.date,kind};
      }
      case 'past_gifts_list': return this.due(true).map(g=>({giftId:g.id,date:g.day}));
      case 'delivery_claim': {
        const target=a.giftId??a.pastGiftId;
        const gift=this.due(!!a.pastGiftId).find(g=>(!target || g.id===target) && (!g.lease || g.lease<=+this.clock()));
        if (!gift) return {gift:null};
        const token=randomUUID(), lease=+this.clock()+300000;
        this.db.prepare('UPDATE gifts SET token=?,lease=? WHERE id=?').run(token,lease,gift.id);
        const stored=this.db.prepare('SELECT value,claimed_value FROM gift_appearances WHERE gift_id=?').get(gift.id);
        let appearance;
        if(stored) {
          appearance=JSON.parse(stored.claimed_value || stored.value);
          if(!stored.claimed_value && appearance.custom && !this.settings().allowCustomAppearance) appearance={version:1,preset:appearance.preset};
          this.db.prepare('UPDATE gift_appearances SET claimed_value=? WHERE gift_id=?').run(JSON.stringify(appearance),gift.id);
        }
        return {gift:{id:gift.id,eventId:gift.event_id,date:gift.day,card:gift.card,kind:gift.kind,content:gift.content,...(appearance?{appearance}:{})},token,leaseUntil:new Date(lease).toISOString()};
      }
      case 'delivery_ack': {
        const row=this.db.prepare('SELECT * FROM gifts WHERE id=? AND token=?').get(a.giftId,a.token);
        if (!row) throw new Error('Invalid delivery token');
        if (row.delivered) return {delivered:true};
        if (row.lease<=+this.clock()) throw new Error('Lease expired; claim again');
        this.allowed(row.event_id,row.day);
        if(!this.membersEnabled(row,new Set(this.events().filter(e=>e.mode!=='disabled').map(e=>e.id)))) throw new Error('A merged occasion is disabled');
        this.db.prepare('UPDATE gifts SET delivered=? WHERE id=?').run(this.clock().toISOString(),row.id);
        this.db.prepare('UPDATE gift_appearances SET delivered_value=claimed_value WHERE gift_id=?').run(row.id);
        return {delivered:true};
      }
      case 'collection_list': return this.db.prepare('SELECT id,event_id AS eventId,day AS date,kind,delivered FROM gifts WHERE delivered IS NOT NULL ORDER BY day DESC').all();
      case 'collection_get': {
        const row=this.db.prepare('SELECT id,card,kind,content FROM gifts WHERE id=? AND delivered IS NOT NULL').get(a.giftId);
        if (!row) throw new Error('Delivered gift not found');
        const saved=this.db.prepare('SELECT delivered_value FROM gift_appearances WHERE gift_id=?').get(row.id);
        return {...row,...(saved?.delivered_value?{appearance:JSON.parse(saved.delivered_value)}:{})};
      }
      case 'notification_list': return this.settings().notifications ? this.due().filter(g=>!g.notified && (!g.lease || g.lease<=+this.clock())).map(g=>({giftId:g.id,date:g.day,message:'有个小惊喜等你拆。'})) : [];
      case 'notification_ack': {
        if (!this.settings().notifications || !this.due().some(g=>g.id===a.giftId)) throw new Error('Notification no longer eligible');
        this.db.prepare('UPDATE gifts SET notified=? WHERE id=?').run(this.clock().toISOString(),a.giftId); return {notified:true};
      }
    }
  }
}
