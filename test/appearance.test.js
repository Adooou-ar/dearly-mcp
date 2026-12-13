import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Box } from '../src/core.js';
import { Workshop } from '../src/workshop.js';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBSkAAAAASUVORK5CYII=';
const key={eventId:'christmas',date:'2026-12-25'};
const gift={...key,card:'A full greeting card',kind:'card'};
const custom={preset:'cream',custom:{boxClosed:{dataUrl:png},boxOpen:{dataUrl:png}}};
function setup(t) {
  let now=new Date('2026-12-25T00:00:00Z');
  const box=new Box(':memory:',()=>now);
  t.after(()=>box.close());
  return {box,advance:()=>{now=new Date(+now+360000);}};
}

test('legacy settings default off and persisted updates preserve unrelated preferences',t=>{
  const dir=mkdtempSync(join(tmpdir(),'appearance-settings-'));
  let reopened;
  t.after(()=>{reopened?.close();rmSync(dir,{recursive:true,force:true});});
  const path=join(dir,'box.sqlite');
  const old=new Box(path);
  old.db.prepare('UPDATE kv SET value=? WHERE key=?').run(JSON.stringify({timezone:'UTC',notifications:true,paused:false,preparationDays:3,autoPerMonth:1}),'settings');
  assert.equal(old.run('settings_get').allowCustomAppearance,false);
  old.run('settings_set',{allowCustomAppearance:true});old.close();
  reopened=new Box(path);
  assert.equal(reopened.settings().allowCustomAppearance,true);
  assert.equal(reopened.settings().notifications,true);
  assert.equal(reopened.settings().timezone,'UTC');
});

test('off rejects custom artwork; presets do not mark gifts ready or leak to notifications',t=>{
  const {box}=setup(t);
  assert.throws(()=>box.run('gift_appearance_save',{...key,appearance:custom}),/disabled/);
  assert.equal(box.db.prepare('SELECT count(*) n FROM gifts').get().n,0);
  box.run('gift_appearance_save',{...key,appearance:{preset:'starry-blue'}});
  assert.equal(box.run('delivery_claim').gift,null);
  assert.deepEqual(box.run('notification_list'),[]);
  assert.equal(box.run('preparation_list').find(x=>x.event.id==='christmas').allowCustomAppearance,false);
});

test('custom appearance survives workshop publishing and remains frozen after delivery',t=>{
  const {box}=setup(t);
  box.run('settings_set',{allowCustomAppearance:true});
  const saved=box.run('gift_appearance_save',{...key,appearance:custom});
  assert.deepEqual(saved.appearance.assets,['boxClosed','boxOpen']);
  const workshop=new Workshop(box);
  workshop.run('workshop_plan_save',{...key,title:'Hello',brief:'Make something small',card:gift.card});
  workshop.run('workshop_draft_save',{...key,html:'<button>hello</button>'});
  workshop.run('workshop_publish',key);
  const claim=box.run('delivery_claim');
  assert.equal(claim.gift.appearance.custom.boxOpen.dataUrl,png);
  assert.throws(()=>box.run('gift_appearance_save',{...key,appearance:null}),/being delivered/);
  box.run('settings_set',{allowCustomAppearance:false});
  box.run('delivery_ack',{giftId:claim.gift.id,token:claim.token});
  assert.deepEqual(box.run('collection_get',{giftId:claim.gift.id}).appearance,claim.gift.appearance);
  assert.throws(()=>box.run('gift_appearance_save',{...key,appearance:{preset:'cream'}}),/delivered/);
});

test('switching off before first claim uses the preset and freezes that result',t=>{
  const {box}=setup(t);
  box.run('settings_set',{allowCustomAppearance:true});
  box.run('gift_appearance_save',{...key,appearance:custom});box.run('gift_save',gift);
  box.run('settings_set',{allowCustomAppearance:false});
  const retry=box.run('delivery_claim');
  assert.deepEqual(retry.gift.appearance,{version:1,preset:'cream'});
  box.run('delivery_ack',{giftId:retry.gift.id,token:retry.token});
  box.run('settings_set',{allowCustomAppearance:true});
  assert.equal(box.run('collection_get',{giftId:retry.gift.id}).appearance.custom,undefined);
});

test('lease retries keep their original appearance even if the permission changes mid-delivery',t=>{
  const {box,advance}=setup(t);
  box.run('settings_set',{allowCustomAppearance:true});
  box.run('gift_appearance_save',{...key,appearance:custom});box.run('gift_save',gift);
  const first=box.run('delivery_claim');
  box.run('settings_set',{allowCustomAppearance:false});advance();
  assert.throws(()=>box.run('gift_appearance_save',{...key,appearance:null}),/delivered/);
  const retry=box.run('delivery_claim');
  assert.deepEqual(retry.gift.appearance,first.gift.appearance);
});

test('file import is confined, validates PNG and preserves appearance after source file disappears',t=>{
  const dir=mkdtempSync(join(tmpdir(),'appearance-file-')),files=join(dir,'files');mkdirSync(files);
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bytes=Buffer.from(png.split(',')[1],'base64');
  writeFileSync(join(files,'box.png'),bytes);writeFileSync(join(dir,'outside.png'),bytes);
  const box=new Box(':memory:',()=>new Date('2026-12-25T00:00:00Z'),{filesDir:files});t.after(()=>box.close());
  box.run('settings_set',{allowCustomAppearance:true});
  const input=path=>({...key,appearance:{preset:'cream',custom:{boxClosed:{filePath:path},boxOpen:{dataUrl:png}}}});
  assert.throws(()=>box.run('gift_appearance_save',input('../outside.png')),/inside/);
  assert.throws(()=>box.run('gift_appearance_save',{...key,appearance:{preset:'cream',custom:{boxClosed:{dataUrl:'https://example.com/a.png'},boxOpen:{dataUrl:png}}}}),/PNG/);
  box.run('gift_appearance_save',input('box.png'));
  rmSync(join(files,'box.png'));box.run('gift_save',gift);
  assert.equal(box.run('delivery_claim').gift.appearance.custom.boxClosed.dataUrl,png);
});

test('invalid artwork, unpaired boxes, no reading space and disabled events cannot be saved',t=>{
  const {box}=setup(t);box.run('settings_set',{allowCustomAppearance:true});
  for(const appearance of [
    {preset:'cream',custom:{boxOpen:{dataUrl:png}}},
    {preset:'cream',custom:{boxClosed:{dataUrl:png}}},
    {preset:'cream',custom:{cover:{dataUrl:'data:image/svg+xml;base64,PHN2Zy8+'}}},
    {preset:'cream',custom:{paper:{dataUrl:png},paperInsets:{top:28,bottom:28,left:10,right:10}}},
    {preset:'unknown'},
  ]) assert.throws(()=>box.run('gift_appearance_save',{...key,appearance}));
  box.run('event_mode',{id:'christmas',mode:'disabled'});
  assert.throws(()=>box.run('gift_appearance_save',{...key,appearance:custom}),/disabled/);
});
