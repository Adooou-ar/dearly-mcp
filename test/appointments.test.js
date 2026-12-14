import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Box } from '../src/core.js';
import { Appointments } from '../src/appointments.js';
import { watchAppointments } from '../src/watch.js';
import { Workshop } from '../src/workshop.js';

const christmas = {eventId:'christmas',date:'2026-12-25'};
const event = {id:'anniversary',name:'纪念日',month:12,day:25,calendar:'solar',mode:'celebrate'};

function fixture(t, start='2026-12-21T15:59:59.999Z', file=':memory:') {
  let now = new Date(start);
  const box = new Box(file, () => now);
  for (const e of box.events()) box.run('event_mode',{id:e.id,mode:'disabled'});
  const book = new Appointments(box);
  t.after(() => box.close());
  return {box,book,setNow(value){ now = new Date(value); }};
}

test('the actual alarm fires at local midnight three days early, never at the gift handoff',t=>{
  const {box,book,setNow} = fixture(t);
  box.run('event_mode',{id:'christmas',mode:'celebrate'});
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const changes = [];
  const alarm = watchAppointments(book,()=>changes.push(book.snapshot()),assert.fail);
  t.after(()=>alarm.close());
  assert.equal(book.snapshot().nextAt,'2026-12-21T16:00:00.000Z');
  assert.equal(book.claim().job,null);
  setNow('2026-12-21T16:00:00Z');
  t.mock.timers.tick(1);
  assert.equal(changes.length,1);
  const {job} = book.claim();
  assert.equal(job.date,'2026-12-25');
  assert.equal(job.prepareOn,'2026-12-22');
  assert.equal(job.required,true);
  assert.equal(job.allowCustomAppearance,false);
  assert.equal(job.name,'圣诞节');
  assert.equal(book.claim().job,null);
  box.run('gift_save',{...christmas,card:'雪落在树梢上。',kind:'card'});
  assert.equal(book.finish(job.attemptId,'done').state,'ready');
  assert.equal(box.run('delivery_claim').gift,null);
  assert.equal(book.snapshot().nextAt,'2027-12-21T16:00:00.000Z');
  setNow('2026-12-24T16:00:00Z');
  assert.equal(book.claim().job,null);
  const delivery = box.run('delivery_claim');
  assert.equal(delivery.gift.card,'雪落在树梢上。');
  box.run('delivery_ack',{giftId:delivery.gift.id,token:delivery.token});
  assert.equal(box.run('delivery_claim').gift,null);
  assert.throws(()=>book.rearm(job.attemptId),/Completed/);
});

test('rescheduling, pause, disable and changing lead time invalidate an old alarm before claim',t=>{
  const {box,book,setNow} = fixture(t,'2026-12-19T08:00:00Z');
  box.run('event_set',event);
  box.run('event_set',{...event,day:27});
  assert.equal(book.snapshot().nextAt,'2026-12-23T16:00:00.000Z');
  setNow('2026-12-22T09:00:00Z');
  assert.equal(book.claim().job,null);
  box.run('settings_set',{preparationDays:5});
  assert.equal(book.snapshot().due.length,1);
  box.run('settings_set',{paused:true});
  assert.equal(book.snapshot().nextAt,null);
  assert.equal(book.claim().job,null);
  box.run('settings_set',{paused:false,allowCustomAppearance:true});
  box.run('event_mode',{id:event.id,mode:'disabled'});
  assert.equal(book.claim().job,null);
  box.run('event_mode',{id:event.id,mode:'celebrate'});
  const {job} = book.claim();
  assert.equal(job.date,'2026-12-27');
  assert.equal(job.allowCustomAppearance,true);
});

test('calendar dates survive DST, time zone edits and a new year',t=>{
  const {box,book,setNow}=fixture(t,'2026-03-06T16:00:00Z');
  box.run('settings_set',{timezone:'America/New_York'});
  box.run('event_set',{...event,month:3,day:11});
  assert.equal(book.snapshot().nextAt,'2026-03-08T05:00:00.000Z');
  setNow('2026-03-08T04:59:59Z');
  assert.equal(book.claim().job,null);
  box.run('settings_set',{timezone:'Asia/Shanghai'});
  assert.equal(book.claim().job.prepareOn,'2026-03-08');
  setNow('2026-12-28T00:00:00Z');
  box.run('event_mode',{id:'new-year',mode:'celebrate'});
  assert.equal(book.snapshot().nextAt,'2026-12-28T16:00:00.000Z');
  setNow('2026-12-28T16:00:00Z');
  assert.equal(book.claim().job.date,'2027-01-01');
});

test('lunar events, leap days and the same-day opt-in use the first real eligible occurrence',t=>{
  const {box,book,setNow}=fixture(t,'2026-12-25T04:00:00Z');
  box.run('event_set',event);
  assert.equal(book.claim().job,null);
  assert.equal(book.snapshot().nextAt,'2027-12-21T16:00:00.000Z');
  box.run('event_set',{...event,celebrateToday:true});
  assert.equal(book.claim().job.date,'2026-12-25');
  box.run('event_mode',{id:'spring-festival',mode:'celebrate'});
  assert.equal(book.snapshot().nextAt,'2027-02-02T16:00:00.000Z');
  setNow('2027-02-05T00:00:00Z');
  assert.equal(book.claim().job.date,'2027-02-06');
  setNow('2028-02-29T04:00:00Z');
  for (const e of box.events()) box.run('event_mode',{id:e.id,mode:'disabled'});
  box.run('event_set',{...event,id:'leap',month:2,day:29});
  assert.equal(book.snapshot().nextAt,'2032-02-25T16:00:00.000Z');
});

test('optional choices respect the monthly budget, a decline releases the slot, required dates remain eligible',t=>{
  const {box,book}=fixture(t,'2026-12-22T00:00:00Z');
  box.run('event_mode',{id:'christmas',mode:'auto'});
  box.run('event_set',{...event,day:24,mode:'auto'});
  box.run('settings_set',{autoPerMonth:0});
  assert.equal(book.claim().job,null);
  box.run('settings_set',{autoPerMonth:1});
  const first=book.claim().job;
  assert.equal(first.required,false);
  assert.equal(book.claim().job,null);
  assert.equal(book.finish(first.attemptId,'skip').state,'skipped');
  const second=book.claim().job;
  assert.notEqual(second.eventId,first.eventId);
  box.run('gift_save',{eventId:second.eventId,date:second.date,kind:'card',card:'祝福'});
  assert.equal(book.claim().job,null);
  box.run('event_mode',{id:first.eventId,mode:'celebrate'});
  const required=book.claim().job;
  assert.equal(required.eventId,first.eventId);
  assert.equal(required.required,true);
  assert.equal(book.finish(required.attemptId,'skip').state,'incomplete');
  assert.throws(()=>book.finish(first.attemptId,'done'),/superseded/);
});

test('cross-process edits re-arm a sleeping watcher and duplicate readers cannot open a second job',t=>{
  const dir=mkdtempSync(join(tmpdir(),'box-schedule-'));
  const file=join(dir,'box.sqlite');
  const {box,book,setNow}=fixture(t,'2026-12-22T05:00:00Z',file);
  const other=new Box(file,box.clock);
  const second=new Appointments(other);
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const updates=[];
  const watcher=watchAppointments(book,()=>updates.push(book.snapshot()),assert.fail);
  t.after(()=>{watcher.close();other.close();rmSync(dir,{recursive:true,force:true});});
  assert.equal(book.snapshot().nextAt,null);
  other.run('event_set',event);
  t.mock.timers.tick(5000);
  assert.equal(updates.length,1);
  assert.equal(updates[0].due.length,1);
  other.run('settings_set',{paused:true});
  t.mock.timers.tick(5000);
  assert.equal(updates.at(-1).paused,true);
  other.run('settings_set',{paused:false});
  t.mock.timers.tick(5000);
  const {job}=book.claim();
  assert.equal(second.claim().job,null);
  setNow('2026-12-24T05:00:00Z');
  const third=new Box(file,box.clock);
  try {
    const restored=new Appointments(third);
    assert.equal(restored.claim().job,null);
    assert.equal(restored.snapshot().unresolved[0].attemptId,job.attemptId);
    restored.rearm(job.attemptId);
    const retry=second.claim().job;
    assert.notEqual(retry.attemptId,job.attemptId);
    assert.throws(()=>book.rearm(job.attemptId),/superseded/);
  } finally { third.close(); }
});

test('a workshop draft survives a failure, but cannot be mistaken for a finished gift or trigger an automatic retry',t=>{
  const {box,book}=fixture(t,'2026-12-23T04:00:00Z');
  box.run('event_mode',{id:'christmas',mode:'celebrate'});
  const {job}=book.claim();
  const studio=new Workshop(box);
  studio.run('workshop_plan_save',{...christmas,title:'A',brief:'private plan',card:'private greeting'});
  studio.run('workshop_draft_save',{...christmas,html:'<p>private draft</p>'});
  assert.equal(book.finish(job.attemptId,'done').state,'incomplete');
  assert.equal(book.claim().job,null);
  assert.doesNotMatch(JSON.stringify(book.snapshot()),/private/);
  book.rearm(job.attemptId);
  const retry=book.claim().job;
  assert.equal(retry.hasPlan,true);
  assert.doesNotMatch(JSON.stringify(retry),/private/);
  studio.run('workshop_publish',christmas);
  assert.equal(book.finish(retry.attemptId,'failed').state,'ready');
  assert.equal(book.snapshot().unresolved.length,0);
});

test('a late start can still prepare on the holiday, never after it, and saved gifts stay sealed',t=>{
  const {box,book,setNow}=fixture(t,'2026-12-25T01:00:00Z');
  box.run('event_mode',{id:'christmas',mode:'celebrate'});
  assert.equal(book.snapshot().due.length,1);
  setNow('2026-12-25T16:00:00Z');
  assert.equal(book.claim().job,null);
  assert.equal(book.snapshot().nextAt,'2027-12-21T16:00:00.000Z');
});
