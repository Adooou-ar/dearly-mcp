import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { present, boxCover } from '../src/present.js';
import { appearancePresets } from '../src/appearance.js';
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

test('all six preset packages are usable without custom permission and survive collection',t=>{
  const variants={open:new Set(),cover:new Set(),paper:new Set(),bundle:new Set()};
  for(const preset of appearancePresets) {
    const {box}=setup(t);
    box.run('gift_appearance_save',{...key,appearance:{preset}});
    box.run('gift_save',{...gift,kind:'text',content:'private contents'});
    const envelope=present(box);
    assert.deepEqual(envelope.content[1],boxCover({preset}));
    const skin=envelope._meta['surprise/packaging'];
    assert.equal(skin.preset,preset);
    assert.equal(Boolean(skin.steps),preset==='cream');
    assert.equal(skin.motion,preset==='cream'?undefined:'hinge');
    for(const [slot,items] of Object.entries(variants)){
      assert.equal(Buffer.from(skin[slot],'base64').toString('ascii',8,12),'WEBP');
      items.add(skin[slot]);
    }
    assert(!JSON.stringify(envelope).includes('private contents'));
    assert(!JSON.stringify(envelope).includes(gift.card));
    const {gift:claimed,token}=box.run('delivery_claim',{giftId:envelope.structuredContent.giftId});
    box.run('delivery_ack',{giftId:claimed.id,token});
    const restored=present(box,{collectionId:claimed.id});
    assert.deepEqual(restored._meta,envelope._meta);
    assert.deepEqual(restored.content[1],envelope.content[1]);
  }
  assert.deepEqual(Object.values(variants).map(items=>items.size),[6,6,6,1]);
});
// Exercise the real preview -> claim -> animation clock without a browser.
// Record the actual poses requested by the shared timeline. A hinge-only
// transition should fail even if the canvas still paints plenty of frames.
test('all five themed boxes untie both loops before lifting, even after a stalled frame',async t=>{
  const html=readFileSync(new URL('../src/gift.html',import.meta.url),'utf8');
  const script=html.split('<script>')[1].split('const parcel=parcelView(')[0];
  const elements=new Map();
  const ctx={setTransform(){},clearRect(){},save(){},restore(){},transform(){},
    translate(){},clip(){},beginPath(){},moveTo(){},lineTo(){},rect(){},drawImage(){},fillRect(){}};
  const root={
    querySelector(selector){
      if(!elements.has(selector))elements.set(selector,{
        style:{setProperty(){},removeProperty(){}},dataset:{},
        classList:{toggle(){},contains(){return false}},
        decode:async()=>{},focus(){},remove(){},setAttribute(){},getContext:()=>ctx
      });
      return elements.get(selector);
    },
    addEventListener(){},querySelectorAll:()=>[],style:{setProperty(){}}
  };
  let now=0;
  const frames=[],poses=[];
  const view=runInNewContext(script+`
    const animate=playWrap;
    playWrap=(...args)=>{frames.push(args[2]);animate(...args)};
    ribbonPoses=(_,binding)=>pose=>{if(binding)poses.push(pose)};
    parcelView;`,{
    frames,poses,setTimeout,clearTimeout,Path2D:class{lineTo(){} closePath(){}},document:{getElementById:()=>root},matchMedia:()=>({matches:false}),
    ResizeObserver:class{observe(){}},requestAnimationFrame:callback=>callback(now+=810)
  });
  for(const preset of appearancePresets.filter(id=>id!=='cream')){
    const {box}=setup(t);
    box.run('gift_appearance_save',{...key,appearance:{preset}});
    box.run('gift_save',{...gift,kind:'text',content:'A poem inside the box'});
    const envelope=present(box);
    const parcel=view(async()=>box.run('delivery_claim',{giftId:envelope.structuredContent.giftId}).gift);
    frames.length=poses.length=0;
    parcel.preview(envelope);
    await parcel.unpack();
    assert.equal(frames[0],0,preset);
    assert.deepEqual([...new Set(poses)],[0,1,2,3,4],preset);
    assert.ok(new Set(frames.filter(ms=>ms>=434 && ms<598)).size>=5,preset);
    assert.ok(frames.at(-1)>=790 && frames.at(-1)<824,preset);
    assert.equal(root.querySelector('.opened-box').hidden,false,preset);
  }
});

test('custom box may replace its preset without disclosing the rest of the customized set',t=>{
  const {box}=setup(t);
  box.run('settings_set',{allowCustomAppearance:true});
  box.run('gift_appearance_save',{...key,appearance:custom});
  box.run('gift_save',gift);
  const wrapped=present(box);
  assert.equal(wrapped.content[1].data,png.split(',')[1]);
  assert.equal(wrapped._meta['surprise/packaging'].steps,undefined);
  assert(!JSON.stringify(wrapped._meta).includes('boxOpen'));
  box.run('settings_set',{allowCustomAppearance:false});
  const standard=present(box);
  assert.deepEqual(standard.content[1],boxCover({preset:'cream'}));
  assert(standard._meta['surprise/packaging'].steps);
});

test('custom wrapping uses the two submitted poses, card-only changes keep the built-in hinge',t=>{
  for(const preset of appearancePresets.filter(id=>id!=='cream')){
    const {box}=setup(t);
    box.run('settings_set',{allowCustomAppearance:true});
    box.run('gift_appearance_save',{...key,appearance:{...custom,preset}});
    box.run('gift_save',gift);
    const wrapped=present(box);
    assert.equal(wrapped.content[1].data,png.split(',')[1]);
    assert.equal(wrapped._meta['surprise/packaging'].motion,undefined);
    assert.equal(wrapped._meta['surprise/packaging'].steps,undefined);
    const {gift:claimed,token}=box.run('delivery_claim',{giftId:wrapped.structuredContent.giftId});
    box.run('delivery_ack',{giftId:claimed.id,token});
    box.run('settings_set',{allowCustomAppearance:false});
    const saved=present(box,{collectionId:claimed.id});
    assert.deepEqual(saved._meta,wrapped._meta);
    assert.deepEqual(saved.content[1],wrapped.content[1]);
  }
  const portrait='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUAAAAHCAIAAABPxRC5AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWN4e3M9MmKgMR8A2cBWAPk/wKoAAAAASUVORK5CYII=';
  const {box}=setup(t);
  box.run('settings_set',{allowCustomAppearance:true});
  box.run('gift_appearance_save',{...key,appearance:{preset:'starry-blue',custom:{cover:{dataUrl:portrait}}}});
  box.run('gift_save',gift);
  assert.equal(present(box)._meta['surprise/packaging'].motion,'hinge');
});
