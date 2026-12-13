import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Box } from '../src/core.js';

const anniversary = {id:'anniversary',name:'纪念日',calendar:'solar',month:12,day:6,mode:'celebrate'};
const card = {eventId:'anniversary',date:'2026-12-06',card:'测试贺卡',kind:'card'};
function fixture(t, initial='2026-12-06T04:00:00Z') {
  let now = new Date(initial);
  const box = new Box(':memory:',()=>now);
  t.after(()=>box.close());
  return {box,setNow:value=>now=new Date(value)};
}

test('a new same-day anniversary skips today through preparation, saving and delivery', t=>{
  const {box,setNow} = fixture(t);
  const event = box.run('event_set',anniversary);
  assert.equal(event.firstCelebrationDate,'2027-12-06');
  assert.equal(event.celebrateToday,undefined);
  assert.ok(!box.run('preparation_list').some(item=>item.event.id===event.id));
  assert.throws(()=>box.run('plan_save',{eventId:event.id,date:card.date,idea:'Too early'}),/First celebration is 2027-12-06/);
  assert.throws(()=>box.run('gift_save',card),/First celebration/);
  box.run('settings_set',{notifications:true});
  assert.deepEqual(box.run('notification_list'),[]);
  assert.equal(box.run('delivery_claim').gift,null);
  setNow('2027-12-02T04:00:00Z');
  assert.ok(!box.run('preparation_list').some(item=>item.event.id===event.id));
  setNow('2027-12-03T04:00:00Z');
  assert.equal(box.run('preparation_list').find(item=>item.event.id===event.id).date,'2027-12-06');
  box.run('gift_save',{...card,date:'2027-12-06'});
  assert.equal(box.run('delivery_claim').gift,null);
  setNow('2027-12-06T04:00:00Z');
  assert.equal(box.run('notification_list').length,1);
  const delivery = box.run('delivery_claim');
  assert.equal(delivery.gift.date,'2027-12-06');
  box.run('delivery_ack',{giftId:delivery.gift.id,token:delivery.token});
});

test('future dates use the nearest occurrence, past dates roll over, and tomorrow needs no minimum lead time', t=>{
  const {box} = fixture(t);
  assert.equal(box.run('event_set',{...anniversary,id:'past',day:5}).firstCelebrationDate,'2027-12-05');
  const tomorrow = box.run('event_set',{...anniversary,day:7});
  assert.equal(tomorrow.firstCelebrationDate,'2026-12-07');
  assert.ok(box.run('preparation_list').some(item=>item.event.id===tomorrow.id && item.required));
  box.run('gift_save',{...card,date:'2026-12-07'});
  assert.equal(box.run('delivery_claim').gift,null);
  assert.equal(box.run('event_set',{...anniversary,id:'new-year-eve',month:1,day:1}).firstCelebrationDate,'2027-01-01');
});

test('first dates use the configured timezone and do not reset when timezone changes', t=>{
  const {box} = fixture(t,'2026-12-24T16:01:00Z');
  const input = {...anniversary,day:25};
  assert.equal(box.run('event_set',input).firstCelebrationDate,'2027-12-25');
  box.run('settings_set',{timezone:'America/Los_Angeles'});
  assert.equal(box.run('event_set',{...input,id:'los-angeles'}).firstCelebrationDate,'2026-12-25');
  assert.equal(box.run('event_set',{...input,name:'改名字'}).firstCelebrationDate,'2027-12-25');
});

test('explicit today opt-in permits a card and survives ordinary updates; a mismatched date is rejected', t=>{
  const {box,setNow} = fixture(t);
  box.run('event_set',anniversary);
  const optedIn = box.run('event_set',{...anniversary,celebrateToday:true});
  assert.equal(optedIn.firstCelebrationDate,'2026-12-06');
  assert.equal(optedIn.celebrateToday,undefined);
  assert.equal(box.run('event_set',anniversary).firstCelebrationDate,'2026-12-06');
  assert.ok(box.run('preparation_list').some(item=>item.event.id===anniversary.id));
  assert.throws(()=>box.run('gift_save',{...card,card:' '}));
  box.run('gift_save',card);
  setNow('2026-12-07T04:00:00Z');
  assert.equal(box.run('event_set',{...anniversary,name:'新名字'}).firstCelebrationDate,'2026-12-06');
  assert.equal(box.run('delivery_claim').gift.card,card.card);
  assert.throws(()=>box.run('event_set',{...anniversary,id:'wrong-day',day:8,celebrateToday:true}),/requires an event matching today/);
  assert.ok(!box.events().some(event=>event.id==='wrong-day'));
  const fresh = box.run('event_set',{...anniversary,id:'today-fresh',day:7,celebrateToday:true});
  assert.equal(fresh.firstCelebrationDate,'2026-12-07');
});

test('mode and preference edits preserve the first date, disabled still suppresses, auto remains optional', t=>{
  const {box,setNow} = fixture(t);
  box.run('event_set',anniversary);
  assert.equal(box.run('event_mode',{id:anniversary.id,mode:'disabled'}).firstCelebrationDate,'2027-12-06');
  setNow('2027-12-05T04:00:00Z');
  assert.ok(!box.run('preparation_list').some(item=>item.event.id===anniversary.id));
  assert.throws(()=>box.run('gift_save',{...card,date:'2027-12-06'}),/disabled/);
  const updated = box.run('event_set',{...anniversary,mode:'auto',tendency:'回忆空间'});
  assert.equal(updated.firstCelebrationDate,'2027-12-06');
  assert.equal(box.run('preparation_list').find(item=>item.event.id===anniversary.id).required,false);
  setNow('2027-12-06T04:00:00Z');
  assert.equal(box.run('event_set',{...anniversary,name:'周年',celebrateToday:false}).firstCelebrationDate,'2027-12-06');
  assert.ok(box.run('preparation_list').some(item=>item.event.id===anniversary.id));
});

test('changing an unplanned date recalculates its start; existing plans prevent changing the date', t=>{
  const {box} = fixture(t);
  box.run('event_set',anniversary);
  const tomorrow = {...anniversary,day:7};
  assert.equal(box.run('event_set',tomorrow).firstCelebrationDate,'2026-12-07');
  box.run('plan_save',{eventId:anniversary.id,date:'2026-12-07',idea:'A card'});
  assert.throws(()=>box.run('event_set',anniversary),/already has plans/);
  assert.equal(box.events().find(event=>event.id===anniversary.id).firstCelebrationDate,'2026-12-07');
});

test('leap days, lunar short months and leap months find an actual next occurrence', t=>{
  const {box,setNow} = fixture(t,'2028-02-29T04:00:00Z');
  assert.equal(box.run('event_set',{...anniversary,id:'leap-day',month:2,day:29}).firstCelebrationDate,'2032-02-29');
  setNow('2026-02-17T04:00:00Z');
  assert.equal(box.run('event_set',{...anniversary,id:'lunar-today',calendar:'lunar',month:1,day:1}).firstCelebrationDate,'2027-02-06');
  assert.equal(box.run('event_set',{...anniversary,id:'lunar-short',calendar:'lunar',month:2,day:30}).firstCelebrationDate,'2027-04-06');
  setNow('2026-01-01T04:00:00Z');
  assert.equal(box.run('event_set',{...anniversary,id:'lunar-year-end',calendar:'lunar',month:12,day:1}).firstCelebrationDate,'2026-01-19');
  setNow('2025-07-25T04:00:00Z');
  assert.equal(box.run('event_set',{...anniversary,id:'lunar-leap',calendar:'lunar',month:6,day:1,leapMonth:true}).firstCelebrationDate,'2036-07-23');
  assert.equal(box.run('event_set',{...anniversary,id:'lunar-leap-today',calendar:'lunar',month:6,day:1,leapMonth:true,celebrateToday:true}).firstCelebrationDate,'2025-07-25');
  assert.throws(()=>box.run('event_set',{...anniversary,id:'regular-month',calendar:'lunar',month:6,day:1,celebrateToday:true}),/requires an event matching today/);
});

test('legacy events, builtin dates and saved gifts keep their previous eligibility', t=>{
  const {box} = fixture(t);
  box.db.prepare('INSERT INTO events VALUES (?,?)').run(anniversary.id,JSON.stringify({...anniversary,leapMonth:false,tendency:'旧设置'}));
  box.run('gift_save',card);
  assert.equal(box.run('event_set',{...anniversary,name:'更新旧名字'}).firstCelebrationDate,undefined);
  const builtin = box.events().find(event=>event.id==='christmas');
  assert.equal(box.run('event_set',{...builtin,mode:'celebrate'}).firstCelebrationDate,undefined);
  const gift = box.run('delivery_claim');
  assert.equal(gift.gift.card,card.card);
  box.run('delivery_ack',{giftId:gift.gift.id,token:gift.token});
});

test('an out-of-schedule stored gift cannot bypass the cutoff through notification or delivery', t=>{
  const {box} = fixture(t);
  box.run('event_set',anniversary);
  box.db.prepare('INSERT INTO gifts (id,event_id,day,card,kind) VALUES (?,?,?,?,?)').run('imported-too-early',anniversary.id,card.date,card.card,'card');
  box.run('settings_set',{notifications:true});
  assert.deepEqual(box.run('notification_list'),[]);
  assert.throws(()=>box.run('notification_ack',{giftId:'imported-too-early'}),/no longer eligible/);
  assert.equal(box.run('delivery_claim').gift,null);
});

test('the first date persists across connections and a restart on the anniversary', t=>{
  const dir = mkdtempSync(join(tmpdir(),'surprise-first-date-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file = join(dir,'box.sqlite');
  let now = new Date('2026-12-06T04:00:00Z');
  const a = new Box(file,()=>now);
  const b = new Box(file,()=>now);
  try {
    a.run('event_set',anniversary);
    assert.equal(b.run('event_set',{...anniversary,name:'另一连接改名'}).firstCelebrationDate,'2027-12-06');
  } finally { a.close(); b.close(); }
  now = new Date('2027-12-06T04:00:00Z');
  const reopened = new Box(file,()=>now);
  try {
    assert.equal(reopened.run('event_set',anniversary).firstCelebrationDate,'2027-12-06');
    assert.equal(reopened.run('preparation_list').find(item=>item.event.id===anniversary.id).date,'2027-12-06');
  } finally { reopened.close(); }
});
