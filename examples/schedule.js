// A deterministic, offline rehearsal. No access to the user's DB, no model,
// no long-running process and no actual notification channel.
import assert from 'node:assert/strict';
import { Box } from '../src/core.js';
import { Appointments } from '../src/appointments.js';

let now = new Date('2026-12-21T15:59:59Z');
const box = new Box(':memory:', () => now);
try {
  const schedule = new Appointments(box);
  for (const event of box.events()) {
    box.run('event_mode',{id:event.id,mode:event.id === 'christmas' ? 'celebrate' : 'disabled'});
  }
  const say = message => console.log(box.today() + '  ' + message);
  const agenda = schedule.snapshot();
  assert.equal(agenda.nextAt,'2026-12-21T16:00:00.000Z');
  assert.equal(schedule.claim().job,null);
  say('还没到准备时间。');
  now = new Date(agenda.nextAt);
  const {job} = schedule.claim();
  assert.equal(job.date,'2026-12-25');
  say('后台收到一份' + job.name + '制作任务。');
  assert.equal(schedule.claim().job,null);
  box.run('gift_save',{eventId:job.eventId,date:job.date,kind:'card',card:'演示贺卡'});
  assert.equal(schedule.finish(job.attemptId,'done').state,'ready');
  now = new Date('2026-12-24T15:59:59Z');
  assert.equal(schedule.claim().job,null);
  assert.equal(box.run('delivery_claim').gift,null);
  say('贺卡已经封好。不会重复开工，也不会提前送出。');
  now = new Date('2026-12-24T16:00:00Z');
  const {gift,token} = box.run('delivery_claim');
  assert.equal(gift.card,'演示贺卡');
  box.run('delivery_ack',{giftId:gift.id,token});
  assert.equal(box.run('delivery_claim').gift,null);
  say('进入模拟聊天，收到一次贺卡。');
} finally {
  box.close();
}
