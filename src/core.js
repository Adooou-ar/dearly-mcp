import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import lunar from 'lunar-javascript';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const text = z.string().trim().min(1).max(20000);
const mode = z.enum(['celebrate', 'disabled', 'auto']);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v;
}, 'Invalid calendar date');
export const schemas = {
  settings_get: z.object({}),
  settings_set: z.object({
    timezone: z.string().refine(v => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }).optional(),
    notifications: z.boolean().optional(), paused: z.boolean().optional(),
    preparationDays: z.number().int().min(1).max(60).optional(),
    autoPerMonth: z.number().int().min(0).max(10).optional()
  }).strict(),
  events_list: z.object({}),
  event_set: z.object({ id, name: z.string().trim().min(1).max(100), mode,
    calendar: z.enum(['solar', 'lunar']), month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31), leapMonth: z.boolean().default(false),
    tendency: z.string().max(500).default('按相处经历自由发挥') }).strict().superRefine((v, ctx) => {
      if (v.calendar === 'lunar' && v.day > 30) ctx.addIssue({ code: 'custom', message: 'Lunar day must be <= 30' });
      if (v.calendar === 'solar' && (v.leapMonth || new Date(Date.UTC(2000,v.month-1,v.day)).getUTCMonth() !== v.month-1)) ctx.addIssue({ code: 'custom', message: 'Invalid solar month/day' });
    }),
  event_mode: z.object({ id, mode }),
  preparation_list: z.object({}),
  plan_save: z.object({ eventId: id, date, idea: text }),
  gift_save: z.object({ eventId: id, date, card: text, kind: z.enum(['card', 'text', 'html']), content: z.string().max(1000000).default('') }).superRefine((v, ctx) => {
    if (v.kind !== 'card' && !v.content.trim()) ctx.addIssue({ code: 'custom', message: 'Gift content required' });
  }),
  delivery_claim: z.object({}),
  delivery_ack: z.object({ giftId: id, token: z.string().uuid() }),
  collection_list: z.object({}),
  collection_get: z.object({ giftId: id }),
  notification_list: z.object({}),
  notification_ack: z.object({ giftId: id })
};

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

export class Box {
  constructor(path, clock = () => new Date()) {
    this.clock = clock;
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, event_id TEXT NOT NULL, day TEXT NOT NULL,
        idea TEXT NOT NULL DEFAULT '', card TEXT, kind TEXT, content TEXT,
        delivered TEXT, token TEXT, lease INTEGER, notified TEXT, UNIQUE(event_id, day));`);
    this.db.prepare('INSERT OR IGNORE INTO kv VALUES (?,?)').run('settings', JSON.stringify({ timezone:'Asia/Shanghai', notifications:false, paused:false, preparationDays:14, autoPerMonth:2 }));
    for (const [id,name,calendar,month,day,tendency] of initialEvents) this.db.prepare('INSERT OR IGNORE INTO events VALUES (?,?)').run(id,JSON.stringify({id,name,calendar,month,day,tendency,mode:'auto',leapMonth:false}));
  }
  close() { this.db.close(); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  settings() { return JSON.parse(this.db.prepare('SELECT value FROM kv WHERE key=?').get('settings').value); }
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
    if (this.settings().paused) throw new Error('Surprises are paused');
    return event;
  }
  reserve(eventId, day) {
    const event = this.allowed(eventId,day);
    let row = this.db.prepare('SELECT * FROM gifts WHERE event_id=? AND day=?').get(eventId,day);
    if (row) return row;
    if (day < this.today()) throw new Error('Cannot create a new surprise for a past date');
    if (event.mode === 'auto') {
      const count = this.db.prepare('SELECT event_id FROM gifts WHERE substr(day,1,7)=?').all(day.slice(0,7)).filter(r=>this.events().some(e=>e.id===r.event_id && e.mode==='auto')).length;
      if (count >= this.settings().autoPerMonth) throw new Error('Optional surprise monthly limit reached');
    }
    const giftId = randomUUID();
    this.db.prepare('INSERT INTO gifts (id,event_id,day) VALUES (?,?,?)').run(giftId,eventId,day);
    return this.db.prepare('SELECT * FROM gifts WHERE id=?').get(giftId);
  }
  due() {
    if (this.settings().paused) return [];
    const enabled = new Set(this.events().filter(e=>e.mode!=='disabled').map(e=>e.id));
    return this.db.prepare('SELECT * FROM gifts WHERE card IS NOT NULL AND delivered IS NULL AND day<=? ORDER BY day,id').all(this.today()).filter(g=>enabled.has(g.event_id));
  }
  run(name, input = {}) {
    if (!schemas[name]) throw new Error('Unknown tool');
    const a = schemas[name].parse(input);
    return this.transaction(()=>this.execute(name,a));
  }
  execute(name,a) {
    switch(name) {
      case 'settings_get': return this.settings();
      case 'settings_set': {
        const settings = {...this.settings(),...a};
        this.db.prepare('UPDATE kv SET value=? WHERE key=?').run(JSON.stringify(settings),'settings');
        return settings;
      }
      case 'events_list': return this.events();
      case 'event_set': {
        const exists = this.events().find(e=>e.id===a.id);
        if (exists && ['calendar','month','day','leapMonth'].some(k=>exists[k]!==a[k]) && this.db.prepare('SELECT 1 FROM gifts WHERE event_id=?').get(a.id)) throw new Error('Event already has plans; use a new ID for a changed date and disable the old event');
        this.db.prepare('INSERT INTO events VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(a.id,JSON.stringify(a)); return a;
      }
      case 'event_mode': {
        const event = this.events().find(e=>e.id===a.id);
        if (!event) throw new Error('Unknown event');
        event.mode = a.mode;
        this.db.prepare('UPDATE events SET value=? WHERE id=?').run(JSON.stringify(event),a.id); return event;
      }
      case 'preparation_list': {
        if (this.settings().paused) return [];
        const result = [];
        for (let offset=0; offset<=this.settings().preparationDays; offset++) {
          const day = new Date(Date.parse(`${this.today()}T00:00:00Z`)+offset*86400000).toISOString().slice(0,10);
          for (const event of this.events().filter(e=>e.mode!=='disabled')) if (this.matches(event,day)) {
            const gift=this.db.prepare('SELECT * FROM gifts WHERE event_id=? AND day=?').get(event.id,day);
            if (!gift?.card) result.push({event,date:day,plan:gift?.idea || null,required:event.mode==='celebrate'});
          }
        }
        return result;
      }
      case 'plan_save': {
        const row=this.reserve(a.eventId,a.date);
        if (row.delivered) throw new Error('Already delivered');
        this.db.prepare('UPDATE gifts SET idea=? WHERE id=?').run(a.idea,row.id); return {giftId:row.id};
      }
      case 'gift_save': {
        const row=this.reserve(a.eventId,a.date);
        if (row.delivered || (row.lease && row.lease > +this.clock())) throw new Error('Gift delivered or currently being delivered');
        this.db.prepare('UPDATE gifts SET card=?,kind=?,content=? WHERE id=?').run(a.card,a.kind,a.content,row.id);
        return {giftId:row.id,ready:true,date:a.date};
      }
      case 'delivery_claim': {
        const gift=this.due().find(g=>!g.lease || g.lease<=+this.clock());
        if (!gift) return {gift:null};
        const token=randomUUID(), lease=+this.clock()+300000;
        this.db.prepare('UPDATE gifts SET token=?,lease=? WHERE id=?').run(token,lease,gift.id);
        return {gift:{id:gift.id,eventId:gift.event_id,date:gift.day,card:gift.card,kind:gift.kind,content:gift.content},token,leaseUntil:new Date(lease).toISOString()};
      }
      case 'delivery_ack': {
        const row=this.db.prepare('SELECT * FROM gifts WHERE id=? AND token=?').get(a.giftId,a.token);
        if (!row) throw new Error('Invalid delivery token');
        if (row.delivered) return {delivered:true};
        if (row.lease<=+this.clock()) throw new Error('Lease expired; claim again');
        this.allowed(row.event_id,row.day);
        this.db.prepare('UPDATE gifts SET delivered=? WHERE id=?').run(this.clock().toISOString(),row.id); return {delivered:true};
      }
      case 'collection_list': return this.db.prepare('SELECT id,event_id AS eventId,day AS date,kind,delivered FROM gifts WHERE delivered IS NOT NULL ORDER BY day DESC').all();
      case 'collection_get': {
        const row=this.db.prepare('SELECT id,card,kind,content FROM gifts WHERE id=? AND delivered IS NOT NULL').get(a.giftId);
        if (!row) throw new Error('Delivered gift not found'); return row;
      }
      case 'notification_list': return this.settings().notifications ? this.due().filter(g=>!g.notified && (!g.lease || g.lease<=+this.clock())).map(g=>({giftId:g.id,date:g.day,message:'有个小惊喜等你拆。'})) : [];
      case 'notification_ack': {
        if (!this.settings().notifications || !this.due().some(g=>g.id===a.giftId)) throw new Error('Notification no longer eligible');
        this.db.prepare('UPDATE gifts SET notified=? WHERE id=?').run(this.clock().toISOString(),a.giftId); return {notified:true};
      }
    }
  }
}
