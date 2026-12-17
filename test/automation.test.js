import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Box } from '../src/core.js';
import { startAutomation } from '../src/host.js';
import { deliverySnapshot } from '../src/delivery.js';

const target={companionId:'author-1',conversationId:'chat-1'};
const result={card:'一片雪。',kind:'html',content:'<b>雪花</b>',greeting:'圣诞快乐！'};
const card={eventId:'christmas',date:'2026-12-25',kind:'card',card:'一片雪。'};
function setup(t,options={}) {
  const root=mkdtempSync(join(tmpdir(),'box-background-'));
  const databasePath=join(root,'test.sqlite');
  let now=new Date('2026-12-21T23:59:59+08:00');
  const clock=()=>new Date(now);
  const box=new Box(databasePath,clock);
  const call=(...args)=>box.run(...args);
  for(const {id} of box.events()) call('event_mode',{id,mode:id==='christmas'?'celebrate':'disabled'});
  const messages=new Map(),jobs=[],pushes=[],errors=[],workers=[];
  const config={target,databasePath,clock,checkMs:50,
    onPrepare:async job=>{jobs.push(job);return result;},
    saveOnce:async row=>{messages.set(row.id,row);return true;},
    notify:async notice=>{pushes.push(notice);return true;},
    onError:(error,context)=>errors.push({error,context}),...options};
  const start=(overrides={})=>{
    const worker=startAutomation({...config,...overrides});
    workers.push(worker);
    return worker;
  };
  t.after(async()=>{
    await Promise.all(workers.map(w=>w.close()));
    box.close();
    rmSync(root,{recursive:true,force:true,maxRetries:3});
  });
  return {box,call,start,clock,messages,jobs,pushes,errors,at:time=>{now=new Date(time);}};
}
async function until(check) {
  for(let i=0;i<100;i++) { if(check()) return; await sleep(30); }
  assert.fail('No automatic wake');
}

test('holiday with closed chat: prepare once, deliver at Shanghai midnight, remind at 08:00 after restart',async t=>{
  const {box,call,start,jobs,pushes,errors,at,messages}=setup(t);
  call('settings_set',{notifications:true});
  const a=start();
  await a.checkNow();
  assert.equal(jobs.length,0);
  assert.equal(call('automation_status').preparation,true);
  at('2026-12-22T00:00:00+08:00');
  await a.checkNow();
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].required,true);
  assert.equal(deliverySnapshot(box).nextAt,'2026-12-24T16:00:00.000Z');
  at('2026-12-24T23:59:59.999+08:00');
  await a.checkNow();
  assert.equal(messages.size,0);
  assert.deepEqual(call('collection_list'),[]);
  const id=box.db.prepare('SELECT id FROM gifts WHERE day=?').get(card.date).id;
  assert.throws(()=>a.giftPreview(id),/Delivered gift not found/);
  assert.throws(()=>a.giftPreview(),/ID is required/);
  at('2026-12-25T00:00:00+08:00');
  await a.checkNow();
  const [row]=messages.values();
  assert.deepEqual(row,{id:row.id,time:Date.parse('2026-12-24T16:00:00Z'),target,role:'assistant',greeting:result.greeting});
  const preview=a.giftPreview(row.id);
  assert.deepEqual(preview.structuredContent,{giftId:id,collected:true,solo:false});
  assert.ok(!JSON.stringify(preview).includes('雪'));
  assert.equal(a.readGift(row.id).content,result.content);
  assert.equal(pushes.length,0);
  await a.close();
  assert.equal(call('automation_status').online,false);
  at('2026-12-25T08:00:00+08:00');
  const b=start();
  await b.checkNow(); await b.checkNow();
  assert.equal(messages.size,1);
  assert.equal(jobs.length,1);
  assert.deepEqual(pushes,[{target,giftId:row.id,message:'有个小惊喜等你拆。'}]);
  assert.equal(b.markOpened(row.id),true);
  assert.deepEqual(errors,[]);
});

test('calendar edits and both deadlines wake automatically, no chat callback or daily AI check',async t=>{
  const {call,at,start,jobs,messages,pushes,errors}=setup(t);
  call('event_mode',{id:'christmas',mode:'disabled'});
  start();
  call('settings_set',{preparationDays:5});
  call('event_mode',{id:'christmas',mode:'celebrate'});
  await until(()=>jobs.length===1);
  assert.equal(jobs[0].prepareOn,'2026-12-20');
  at('2026-12-25T00:00:00+08:00');
  await until(()=>messages.size>0);
  assert.equal(pushes.length,0);
  assert.deepEqual(errors,[]);
});

test('lost write receipt, concurrent workers, same frozen message, no reroute to a different chat',async t=>{
  const {at,start,call,messages,errors,clock}=setup(t);
  call('gift_save',card);
  at('2026-12-25T01:00:00+08:00');
  let first;
  const a=start({saveOnce:async row=>{first=row;messages.set(row.id,row);throw Error('response lost');}});
  await a.checkNow();
  assert.equal(errors.length,1);
  assert.equal(call('collection_list').length,0);
  await a.close();
  assert.throws(()=>start({target:{...target,conversationId:'wrong'}}),/bound/);
  let replays=0;
  const saveOnce=async row=>{replays++; assert.deepEqual(row,first); return true;};
  const b=start({saveOnce}),c=start({saveOnce});
  await b.checkNow(); assert.equal(replays,0);
  at(+clock()+300000);
  await Promise.all([b.checkNow(),c.checkNow()]);
  assert.equal(replays,1);
  assert.equal(call('collection_list').length,1);
  assert.equal(messages.size,1);
});

test('pause, disable, recovery, explicit opening, switching off reminders and previous years',async t=>{
  const {at,start,call,pushes,messages,errors}=setup(t);
  call('gift_save',card);
  call('settings_set',{paused:true,notifications:true});
  at('2026-12-25T01:00:00+08:00');
  const w=start();
  await w.checkNow();
  call('event_mode',{id:'christmas',mode:'disabled'});
  call('settings_set',{paused:false});
  await w.checkNow();
  assert.equal(messages.size,0);
  call('event_mode',{id:'christmas',mode:'celebrate'});
  await w.checkNow();
  assert.equal(messages.size,1);
  w.markOpened([...messages.keys()][0]);
  at('2026-12-25T09:00:00+08:00');
  await w.checkNow();
  assert.equal(pushes.length,0);
  call('event_set',{id:'second',name:'生日',month:12,day:26,calendar:'solar',mode:'celebrate'});
  call('gift_save',{...card,eventId:'second',date:'2026-12-26'});
  at('2026-12-26T01:00:00+08:00');
  await w.checkNow();
  call('settings_set',{notifications:false});
  call('settings_set',{notifications:true});
  at('2026-12-26T10:00:00+08:00');
  await w.checkNow();
  assert.equal(messages.size,2);
  assert.deepEqual(pushes,[]);
  call('event_set',{id:'last',name:'年末',month:12,day:31,calendar:'solar',mode:'celebrate'});
  call('gift_save',{...card,eventId:'last',date:'2026-12-31'});
  at('2027-01-01T00:00:00+08:00');
  await w.checkNow();
  assert.equal(messages.size,2);
  assert.equal(call('past_gifts_list',{userRequested:true}).length,1);
  assert.deepEqual(errors,[]);
});

test('model error or skip never buys an automatic second run, even after restart',async t=>{
  const {at,call,start,errors,messages}=setup(t);
  at('2026-12-23T15:00:00+08:00');
  let count=0;
  const onPrepare=async()=>{count++;throw Error('unknown charge');};
  const a=start({onPrepare});await a.checkNow();await a.close();
  const b=start({onPrepare});await b.checkNow();
  assert.equal(count,1);assert.equal(errors.length,1);
  assert.equal(errors[0].context.state,'incomplete');
  call('event_set',{id:'other',name:'普通',calendar:'solar',month:12,day:24,mode:'auto'});
  await b.close();
  const c=start({onPrepare:async()=>{count++;return 'skip';}});
  await c.checkNow();await c.checkNow();
  assert.equal(count,2);assert.equal(messages.size,0);
});

test('today: saving a card during a tool call does not beat the final greeting',async t=>{
  const {at,call,start,messages,errors}=setup(t);
  at('2026-12-25T00:01:00+08:00');
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  const a=start({onPrepare:async()=>{call('gift_save',card);await wait;return {greeting:'雪来了。'};}});
  try {
    await a.deliver();
    assert.equal(call('delivery_claim').gift,null);
    assert.equal(messages.size,0);
  } finally { release(); }
  await a.checkNow();
  assert.equal([...messages.values()][0].greeting,'雪来了。');
  assert.deepEqual(errors,[]);
});

test('midnight during chat: never interrupt, defer across restart, next suitable reply chooses its own greeting',async t=>{
  const {at,start,call,messages,pushes,errors}=setup(t);
  call('settings_set',{notifications:true});
  call('gift_save',card);
  at('2026-12-24T23:59:55+08:00');
  const worker=start();
  const turn=worker.beginTurn();
  assert.equal(turn.pending,false);
  at('2026-12-25T00:00:00+08:00');
  await worker.checkNow();
  worker.endTurn(turn.turnId);
  assert.equal(messages.size,0);
  const serious=worker.beginTurn();
  assert.equal(serious.pending,true);
  assert.equal(worker.endTurn(turn.turnId,{decision:'send'}),false);
  worker.endTurn(serious.turnId,{decision:'wait'});
  await worker.close();
  at('2026-12-25T00:19:00+08:00');
  const next=start();
  await next.checkNow();
  assert.equal(messages.size,0);
  const ready=next.beginTurn();
  next.endTurn(ready.turnId,{decision:'send',greeting:'那就一起看看雪吧。'});
  await next.checkNow();
  assert.equal(messages.size,0);
  at('2026-12-25T00:19:03+08:00');
  await next.checkNow();
  assert.equal([...messages.values()][0].greeting,'那就一起看看雪吧。');
  assert.deepEqual(pushes,[]);
  assert.deepEqual(errors,[]);
});

test('unknown mood waits through a quiet spell; cancel keeps the saved card private; today defaults to next year',async t=>{
  const {at,start,call,messages,box,errors}=setup(t);
  call('gift_save',card);
  at('2026-12-25T10:00:00+08:00');
  const today=call('event_set',{id:'today',name:'第一次',calendar:'solar',month:12,day:25,mode:'celebrate'});
  assert.equal(today.firstCelebrationDate,'2027-12-25');
  const worker=start();
  const turn=worker.beginTurn();
  worker.endTurn(turn.turnId);
  at('2026-12-25T10:09:59+08:00');
  await worker.checkNow();assert.equal(messages.size,0);
  call('event_mode',{id:'christmas',mode:'disabled'});
  at('2026-12-25T10:10:10+08:00');
  await worker.checkNow();assert.equal(messages.size,0);
  assert.equal(box.db.prepare('SELECT card FROM gifts').get().card,card.card);
  assert.deepEqual(call('collection_list'),[]);
  call('event_mode',{id:'christmas',mode:'celebrate'});
  await worker.checkNow();assert.equal(messages.size,1);
  assert.deepEqual(errors,[]);
});

test('timezone changes rearm midnight, eligible same-day occasions merge into one automatic work',async t=>{
  const {at,start,call,box,messages,jobs,errors}=setup(t);
  call('event_set',{id:'other',name:'纪念日',calendar:'solar',month:12,day:25,mode:'celebrate'});
  at('2026-12-22T09:00:00+08:00');
  const worker=start();
  await worker.checkNow();
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].occasions.length,2);
  call('settings_set',{timezone:'America/New_York'});
  assert.equal(deliverySnapshot(box).nextAt,'2026-12-25T05:00:00.000Z');
  at('2026-12-25T04:59:59.999Z');
  await worker.checkNow();assert.equal(messages.size,0);
  at('2026-12-25T05:00:00Z');
  await worker.checkNow();assert.equal(messages.size,1);
  assert.deepEqual(errors,[]);
});
