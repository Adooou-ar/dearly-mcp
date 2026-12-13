import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Box } from '../src/core.js';
import { Appointments } from '../src/appointments.js';

const entry = {name:'新家第一天',reason:'一起选好了客厅的第一盏灯。'};
const tool = 'anniversary_add_today';
const allow = {allowAutonomousAnniversaries:true};
function setup(t,at='2026-12-13T16:00:00Z') {
  let now=new Date(at);
  const box=new Box(':memory:',()=>now);
  t.after(()=>box.close());
  return {box,advance:iso=>now=new Date(iso)};
}

test('permission defaults off, independent of celebration choices and manual edits',t=>{
  const {box}=setup(t);
  const count=box.events().length;
  assert.equal(box.run('settings_get').allowAutonomousAnniversaries,false);
  assert.throws(()=>box.run(tool,entry),/disabled/);
  const manual={id:'mine',calendar:'solar',month:6,day:8,name:'相识纪念日',mode:'auto'};
  box.run('event_set',manual);
  box.run('settings_set',{...allow,paused:true});
  assert.throws(()=>box.run(tool,entry),/paused/);
  box.run('settings_set',{paused:false});
  for (const extra of [{mode:'celebrate'},{id:'mine'},{day:8},{celebrateToday:true},{reason:' '},{reason:'a'.repeat(201)}]) {
    assert.throws(()=>box.run(tool,{...entry,...extra}));
  }
  assert.throws(()=>box.run('event_set',{...manual,origin:'autonomous'}));
  assert.equal(box.events().length,count+1);
});

test('local midnight stores a short reason, resists retries and starts next year',t=>{
  const {box}=setup(t);
  box.run('settings_set',allow);
  const {event,created}=box.run(tool,entry);
  assert.equal(created,true);
  assert.equal(event.mode,'auto');
  assert.equal(event.origin,'autonomous');
  assert.equal(event.recordedOn,'2026-12-14');
  assert.equal(event.firstCelebrationDate,'2027-12-14');
  assert.equal(event.reason,entry.reason);
  assert.deepEqual(box.run(tool,{name:' 新家 第一天 ',reason:'不同的理由'}),{created:false,event});
  assert.ok(!box.run('preparation_list').some(x=>x.event.id===event.id));
  assert.throws(()=>box.run('gift_save',{eventId:event.id,date:event.recordedOn,kind:'card',card:'不可提前'}),/First celebration/);
  assert.equal(box.run('delivery_claim').gift,null);
  assert.equal(box.events().filter(e=>e.origin==='autonomous').length,1);
});

test('does not override existing or disabled events and keeps user edits after revocation',t=>{
  const {box}=setup(t);
  box.run('settings_set',allow);
  assert.throws(()=>box.run(tool,{...entry,name:'圣诞节'}),/already exists/);
  const {event}=box.run(tool,entry);
  box.run('event_mode',{id:event.id,mode:'disabled'});
  assert.throws(()=>box.run(tool,entry),/already exists/);
  box.run('settings_set',{allowAutonomousAnniversaries:false});
  assert.throws(()=>box.run(tool,{...entry,name:'新的一天'}),/disabled/);
  assert.equal(box.events().find(e=>e.id===event.id).mode,'disabled');
  const manual={id:event.id,name:'搬家日',month:12,day:14,mode:'celebrate',calendar:'solar'};
  const edited=box.run('event_set',manual);
  assert.equal(edited.origin,'autonomous');
  assert.equal(edited.reason,entry.reason);
  assert.equal(edited.recordedOn,event.recordedOn);
  assert.equal(edited.firstCelebrationDate,event.firstCelebrationDate);
  assert.equal(box.run('event_set',{...manual,reason:'搬进新家。'}).reason,'搬进新家。');
  assert.equal(box.run('event_set',{...manual,reason:null}).reason,undefined);
});

test('on leap day, scheduling respects opt-in, budget and eligibility without leaking the reason',t=>{
  const {box,advance}=setup(t,'2028-02-28T16:00:00Z');
  for(const e of box.events()) box.run('event_mode',{id:e.id,mode:'disabled'});
  box.run('settings_set',{...allow,autoPerMonth:0,notifications:true});
  const {event}=box.run(tool,entry);
  assert.equal(event.firstCelebrationDate,'2032-02-29');
  const book=new Appointments(box);
  advance('2032-02-26T00:00:00Z');
  assert.equal(book.claim().job,null);
  const gift={eventId:event.id,date:event.firstCelebrationDate,kind:'card',card:'晚安。'};
  assert.throws(()=>box.run('gift_save',gift),/monthly limit/);
  box.run('settings_set',{autoPerMonth:1,allowAutonomousAnniversaries:false});
  assert.equal(book.snapshot().due.length,1);
  assert.ok(!JSON.stringify(book.snapshot()).includes(entry.reason));
  const {job}=book.claim();
  assert.equal(job.required,false);
  assert.equal(job.reason,entry.reason);
  box.run('gift_save',gift);
  assert.equal(book.finish(job.attemptId,'done').state,'ready');
  assert.deepEqual(box.run('notification_list'),[]);
  advance('2032-02-28T16:00:00Z');
  const notices=box.run('notification_list');
  assert.equal(notices.length,1);
  assert.ok(!JSON.stringify(notices).includes(entry.reason));
  assert.equal(box.run('delivery_claim').gift.card,gift.card);
});

test('legacy databases, cross-connection retries, restart and immediate revocation',t=>{
  const dir=mkdtempSync(join(tmpdir(),'box-autonomous-'));
  const path=join(dir,'test.sqlite');
  const open=()=>new Box(path,()=>new Date('2026-12-14T01:00:00Z'));
  const a=open(),b=open();
  let c;
  t.after(()=>{c?.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});});
  try {
    a.db.prepare('UPDATE kv SET value=? WHERE key=?').run(JSON.stringify({timezone:'America/Los_Angeles',notifications:true,paused:false,preparationDays:4,autoPerMonth:2}),'settings');
    assert.equal(b.settings().allowAutonomousAnniversaries,false);
    a.run('settings_set',allow);
    const {event}=b.run(tool,entry);
    assert.equal(event.recordedOn,'2026-12-13');
    assert.deepEqual(a.run(tool,entry),{created:false,event});
    a.run('settings_set',{allowAutonomousAnniversaries:false});
    assert.throws(()=>b.run(tool,{...entry,name:'第二个纪念日'}),/disabled/);
  } finally {a.close();b.close();}
  c=open();
  assert.equal(c.settings().allowAutonomousAnniversaries,false);
  assert.equal(c.settings().notifications,true);
  assert.equal(c.events().filter(e=>e.origin==='autonomous').length,1);
  assert.equal(c.events().find(e=>e.origin==='autonomous').reason,entry.reason);
});
