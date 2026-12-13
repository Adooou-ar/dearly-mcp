import test from 'node:test';
import assert from 'node:assert/strict';
import { Box } from '../src/core.js';
import { Workshop } from '../src/workshop.js';
const key={eventId:'workshop-test',date:'2026-12-06'};
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=';
const card='这是完整的独立贺卡，更新作品时仍应保留。';
function fixture(t) {
  const box=new Box(':memory:',()=>new Date('2026-12-06T04:00:00Z'));t.after(()=>box.close());
  box.run('event_set',{id:key.eventId,name:'制作测试',calendar:'solar',month:12,day:6,mode:'celebrate',celebrateToday:true});
  const studio=new Workshop(box);
  const plan=()=>studio.run('workshop_plan_save',{...key,title:'作品',brief:'可互动的圣诞场景',card,images:[{id:'scene',prompt:'A winter illustration',alt:'冬夜'}]});
  const draft=()=>studio.run('workshop_draft_save',{...key,html:'<!doctype html><img src="surprise-asset://scene" alt="冬夜"><button>点亮</button>'});
  const review=passed=>studio.recordReview(key.eventId,key.date,{fingerprint:studio.fingerprint(studio.load(key.eventId,key.date)),passed,notes:passed?'真实浏览器验证通过':'窄屏溢出，需要修正',screenshots:[]});
  return {box,studio,plan,draft,review};
}
test('planning and drafting never make an unfinished gift deliverable',t=>{
  const {box,studio,plan,draft}=fixture(t);plan();draft();
  assert.equal(box.run('delivery_claim').gift,null);
  assert.throws(()=>studio.run('workshop_publish',key),/Unknown image/);
  assert.equal(studio.run('workshop_get',key).card,card);
});
test('draft changes preserve the full card and discard stale optional feedback',t=>{
  const {studio,plan,draft,review}=fixture(t);plan();studio.attachAsset(key.eventId,key.date,{id:'scene',dataUrl:png});draft();review(true);
  studio.run('workshop_review_read',key);draft();
  assert.equal(studio.run('workshop_get',key).card,card);
  assert.equal(studio.run('workshop_get',key).review,null);
  assert.ok(studio.run('workshop_publish',key).giftId);
});
test('companion imports assets and publishes without a host review',t=>{
  const {box,studio,plan,draft,review}=fixture(t);plan();draft();
  assert.throws(()=>review(true),/Unknown image/);
  studio.run('workshop_asset_add',{...key,id:'scene',dataUrl:png});
  assert.equal(studio.run('workshop_review_read',key).ready,false);
  const saved=studio.run('workshop_publish',key);
  const delivered=box.run('delivery_claim');
  assert.equal(delivered.gift.id,saved.giftId);assert.equal(delivered.gift.card,card);
  assert.ok(delivered.gift.content.includes(png));assert.ok(!delivered.gift.content.includes('surprise-asset:'));
  assert.throws(()=>draft(),/already published/);
});
test('companion can revise after old feedback and publish without another reviewer',t=>{
  const {studio,plan,draft,review}=fixture(t);plan();studio.attachAsset(key.eventId,key.date,{id:'scene',dataUrl:png});draft();
  const fingerprint=studio.fingerprint(studio.load(key.eventId,key.date));review(false);studio.run('workshop_review_read',key);
  studio.run('workshop_draft_save',{...key,html:'<img src="surprise-asset://scene" alt="冬夜"><p>修改版</p>'});
  assert.throws(()=>studio.recordReview(key.eventId,key.date,{fingerprint,passed:true,notes:'过时检查'}),/stale/);
  assert.equal(studio.run('workshop_review_read',key).nextAction,'self_check_then_publish');
  assert.ok(studio.run('workshop_publish',key).giftId);
});
test('host assets reject external URLs, unknown IDs and fake image bytes',t=>{
  const {studio,plan}=fixture(t);plan();
  assert.throws(()=>studio.attachAsset(key.eventId,key.date,{id:'scene',dataUrl:'https://example.com/picture.png'}),/embedded/);
  assert.throws(()=>studio.attachAsset(key.eventId,key.date,{id:'missing',dataUrl:png}),/alt text/);
  assert.throws(()=>studio.attachAsset(key.eventId,key.date,{id:'scene',dataUrl:'data:image/png;base64,aGVsbG8='}),/MIME/);
});
test('disabled events block authoring and publishing while retaining draft data',t=>{
  const {box,studio,plan,draft}=fixture(t);plan();draft();box.run('event_mode',{id:key.eventId,mode:'disabled'});
  assert.throws(()=>draft(),/disabled/);assert.ok(studio.run('workshop_get',key).draft);
  assert.throws(()=>studio.run('workshop_publish',key),/disabled/);
});
test('no-image tools and unused image plans never require outside assistance',t=>{
  const {box,studio,plan}=fixture(t);plan();
  studio.run('workshop_draft_save',{...key,html:'<!doctype html><button>用现有能力完成的小游戏</button>'});
  const saved=studio.run('workshop_publish',key);
  assert.equal(box.run('delivery_claim').gift.id,saved.giftId);
});
test('new images can be added during revision without rewriting the plan or card',t=>{
  const {studio}=fixture(t);
  studio.run('workshop_plan_save',{...key,title:'作品',brief:'先用代码做',card});
  studio.run('workshop_draft_save',{...key,html:'<p>初稿</p>'});
  studio.run('workshop_asset_add',{...key,id:'new-scene',alt:'后来自己做的插画',dataUrl:png});
  studio.run('workshop_draft_save',{...key,html:'<img src="surprise-asset://new-scene" alt="冬夜">'});
  assert.equal(studio.run('workshop_get',key).card,card);
  assert.ok(studio.run('workshop_publish',key).giftId);
});
test('reopening the workshop retains plan, assets, draft and review',t=>{
  const {box,studio,plan,draft,review}=fixture(t);plan();studio.attachAsset(key.eventId,key.date,{id:'scene',dataUrl:png});draft();review(true);
  const reopened=new Workshop(box);
  assert.equal(reopened.run('workshop_get',key).assets.length,1);
  assert.equal(reopened.run('workshop_get',key).review.passed,true);
  assert.equal(reopened.run('workshop_review_read',key).ready,true);
});
