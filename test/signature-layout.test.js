import test from 'node:test';
import assert from 'node:assert/strict';
import {Box} from '../src/core.js';
import {Workshop} from '../src/workshop.js';
import {Appointments} from '../src/appointments.js';
import {giftDocument,observeGiftLayout} from '../src/layout.js';

const key={eventId:'christmas',date:'2026-12-25'};
const names={recipientName:'阿宁',senderName:'小满'};
const card='给阿宁\n\n小曼送来的那颗星星还亮着。\n\n小满';
const typo=card.slice(0,-1)+'曼';
const html='<main data-surprise-layout="adaptive">✧</main>';
function setup(t){
  const box=new Box(':memory:',()=>new Date('2026-12-25T00:00:00+08:00'));
  t.after(()=>box.close());
  box.run('event_mode',{id:key.eventId,mode:'celebrate'});
  box.run('settings_set',names);
  return box;
}
test('names travel as data to preparation and guide',t=>{
  const box=setup(t),guide=new Workshop(box).run('workshop_guide',{});
  assert.deepEqual(guide.names,names);
  assert.deepEqual(guide.layouts,['adaptive','immersive','reading']);
  const pending=box.run('preparation_list').find(p=>p.event.id===key.eventId);
  const {job}=new Appointments(box).claim();
  for(const entry of [pending,job]){
    assert.equal(entry.senderName,names.senderName);
    assert.equal(entry.recipientName,names.recipientName);
  }
  for(const v of ['  ','a\nb','x\u2028y','a'.repeat(81)])assert.throws(()=>box.run('settings_set',{senderName:v}));
});
test('direct save validates the last line without changing the body or old gifts',t=>{
  const box=setup(t);
  const save=value=>box.run('gift_save',{...key,kind:'html',content:html,card:value});
  for(const bad of [typo,'正文里有小满','小满','小满\n\n小曼'])assert.throws(()=>save(bad),/小满/);
  assert.equal(box.db.prepare('SELECT count(*) n FROM gifts').get().n,0);
  save(card);
  assert.throws(()=>save(typo),/小满/);
  const {gift,token}=box.run('delivery_claim');
  assert.equal(gift.card,card);
  assert.equal(gift.content,html);
  box.run('delivery_ack',{giftId:gift.id,token});
  box.run('settings_set',{senderName:'另一位'});
  assert.equal(box.run('collection_get',{giftId:gift.id}).card,card);
});
test('plan, revised card and publication enforce current signature without losing the draft',t=>{
  const box=setup(t),studio=new Workshop(box);
  const plan={...key,title:'夜色',brief:'星星',card};
  assert.throws(()=>studio.run('workshop_plan_save',{...plan,card:typo}),/小满/);
  studio.run('workshop_plan_save',plan);
  studio.run('workshop_draft_save',{...key,html});
  assert.throws(()=>studio.run('workshop_draft_save',{...key,html:'bad',card:typo}),/小满/);
  box.run('settings_set',{senderName:'A.B'});
  assert.throws(()=>studio.run('workshop_publish',key),/A\.B/);
  const state=studio.run('workshop_get',{...key,includeDraft:true});
  assert.equal(state.draft.html,html);
  assert.equal(state.card,card);
  studio.run('workshop_draft_save',{...key,html,card:'星星\r\nA.B'});
  studio.run('workshop_publish',key);
  assert.equal(box.run('delivery_claim').gift.content,html);
});
test('clearing the name allows unsigned cards',t=>{
  const box=setup(t);
  box.run('settings_set',{senderName:null});
  assert.equal(box.names().recipientName,names.recipientName);
  box.run('gift_save',{...key,kind:'card',card:'无落款正文'});
});
test('only the matching opaque frame may report bounded layout dimensions',()=>{
  assert.doesNotMatch(giftDocument('<main>original</main>'),/postMessage/);
  assert.match(giftDocument(html),/ResizeObserver/);
  assert.match(giftDocument(html),/connect-src 'none'/);
  let receive,pending;
  const events=[];
  const win={addEventListener(_,fn){receive=fn},removeEventListener(){receive=null},
    requestAnimationFrame(fn){pending=fn;return 1},cancelAnimationFrame(){pending=null}};
  const source={},frame={contentWindow:source,ownerDocument:{defaultView:win}};
  const close=observeGiftLayout(frame,x=>events.push(x));
  const data={type:'surprise-box:layout:1',mode:'adaptive',height:250};
  const msg={origin:'null',source,data};
  for(const e of [{source:{}},{origin:'https://other.invalid'},{data:{...data,height:Infinity}},
    {data:{...data,height:-1}},{data:{...data,mode:'unknown'}}])receive({...msg,...e});
  assert.equal(pending,undefined);
  receive(msg);
  receive({...msg,data:{...data,height:1e12}});
  pending();
  assert.deepEqual(events,[{mode:'adaptive',height:4096}]);
  receive({...msg,data:{...data,mode:'reading'}});pending();
  assert.deepEqual(events.at(-1),{mode:'reading',height:null});
  receive(msg);close();
  assert.equal(receive,null);
  assert.equal(pending,null);
});
