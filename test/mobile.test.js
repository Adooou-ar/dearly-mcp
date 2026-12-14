import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Box } from '../src/core.js';
import { simulateMobile } from '../examples/mobile.js';

const gift = {eventId:'christmas',date:'2026-12-25',kind:'text',card:'私密贺卡',content:'私密作品'};
const moment = '2026-12-25T00:00:00+08:00';
function fixture(t,start=moment) {
  let now=new Date(start);
  const box=new Box(':memory:',()=>now);
  t.after(()=>box.close());
  const call=(name,args)=>box.run(name,args);
  call('settings_set',{notifications:true});
  const {giftId}=call('gift_save',gift);
  return {phone:simulateMobile(call),call,giftId,advance:iso=>now=new Date(iso)};
}

test('local midnight, opaque lock screen and two taps lead to one saved gift',async t=>{
  const {call,phone,giftId,advance}=fixture(t,'2026-12-24T23:59:59+08:00');
  await phone.check();
  assert.deepEqual(phone.alerts,[]);
  assert.equal(call('delivery_claim').gift,null);
  advance(moment);
  assert.deepEqual(call('notification_list'),[{giftId,date:gift.date,message:'有个小惊喜等你拆。'}]);
  await phone.check();
  await phone.check();
  assert.equal(JSON.stringify(phone.alerts),'[{"message":"有个小惊喜等你拆。"}]');
  assert.deepEqual(call('notification_list'),[]);
  assert.equal(call('collection_list').length,0);
  await Promise.all([phone.alerts[0].open(),phone.alerts[0].open()]);
  assert.equal(phone.messages.size,1);
  assert.equal(phone.messages.get(giftId).content,gift.content);
  assert.equal(call('collection_list').length,1);
});

for (const setting of ['muted','denied','quiet','online']) {
  test('no alert when '+setting+' and direct chat still receives the gift',async t=>{
    const {call,phone,giftId}=fixture(t);
    if (setting==='muted') call('settings_set',{notifications:false});
    if (setting==='denied') phone.permitted=false;
    if (setting==='quiet') phone.quiet=true;
    if (setting==='online') phone.inChat=true;
    await phone.check();
    assert.equal(phone.alerts.length,0);
    assert.equal(phone.messages.size,setting==='online'?1:0);
    assert.equal(call('notification_list').length,['denied','quiet'].includes(setting)?1:0);
    await phone.openChat();
    assert.equal(phone.messages.get(giftId).card,gift.card);
    assert.equal(call('collection_list').length,1);
    assert.equal(call('notification_list').length,0);
  });
}

test('quiet period ends after midnight and a missed gift is still available',async t=>{
  const {phone,advance}=fixture(t);
  phone.quiet=true;
  await phone.check();
  assert.equal(phone.alerts.length,0);
  advance('2026-12-26T09:00:00+08:00');
  phone.quiet=false;
  await phone.check();
  assert.equal(phone.alerts.length,1);
  await phone.alerts[0].open();
  assert.equal(phone.messages.size,1);
});

test('a rejected push stays pending and a provider with idempotency suppresses retry duplicates',async t=>{
  const {call,phone}=fixture(t);
  await assert.rejects(phone.check({reject:true}),/unavailable/);
  assert.equal(phone.alerts.length,0);
  assert.equal(call('notification_list').length,1);
  await assert.rejects(phone.check({loseReceipt:true}),/receipt lost/);
  assert.equal(call('notification_list').length,1);
  await phone.check();
  assert.equal(phone.alerts.length,1);
  assert.equal(call('notification_list').length,0);
  assert.equal(call('collection_list').length,0);
  await phone.openChat();
  await phone.alerts[0].open();
  assert.equal(phone.messages.size,1);
});

test('a stale notification cannot deliver a paused or disabled occasion',async t=>{
  const {call,phone}=fixture(t);
  await phone.check();
  const [alert]=phone.alerts;
  call('settings_set',{paused:true});
  await alert.open();
  assert.equal(phone.messages.size,0);
  call('event_mode',{id:gift.eventId,mode:'disabled'});
  call('settings_set',{paused:false});
  await alert.open();
  assert.equal(phone.messages.size,0);
  assert.equal(call('collection_list').length,0);
});

test('failed save and missing receipt recover after lease expiry without duplicate chat entries',async t=>{
  const {call,phone,advance,giftId}=fixture(t);
  await assert.rejects(phone.openChat({failSave:true}),/save failed/);
  assert.equal(phone.messages.size,0);
  assert.equal(call('collection_list').length,0);
  assert.equal(call('notification_list').length,0);
  advance('2026-12-25T00:05:01+08:00');
  await assert.rejects(phone.openChat({loseReceipt:true}),/receipt lost/);
  const first=phone.messages.get(giftId);
  assert.equal(first.card,gift.card);
  assert.equal(call('collection_list').length,0);
  advance('2026-12-25T00:10:02+08:00');
  await phone.openChat();
  assert.equal(phone.messages.size,1);
  assert.equal(phone.messages.get(giftId),first);
  assert.equal(call('collection_list').length,1);
});

test('real stdio: same-day events share one reminder and collectible across reconnect',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'mobile-box-'));
  const server=fileURLToPath(new URL('../src/server.js',import.meta.url));
  const clients=new Set();
  t.after(async()=>{
    for (const client of clients) await client.close();
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  });
  async function connect() {
    const client=new Client({name:'mobile-test',version:'1.0.0'});
    clients.add(client);
    await client.connect(new StdioClientTransport({command:process.execPath,args:[server],
      env:{SURPRISE_BOX_DB:join(dir,'mobile.sqlite')},stderr:'pipe'}));
    return client;
  }
  let client=await connect();
  const call=async(name,args={})=>{
    const result=await client.callTool({name,arguments:args});
    assert.ok(!result.isError,result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const phone=simulateMobile(call);
  const [year,month,day]=new Date().toISOString().slice(0,10).split('-');
  await call('settings_set',{timezone:'UTC',notifications:true});
  for (const id of ['one','two']) {
    await call('event_set',{id,name:id,calendar:'solar',month:+month,day:+day,mode:'celebrate',celebrateToday:true});
  }
  const pending=await call('preparation_list');
  const group=pending.find(x=>x.date===[year,month,day].join('-'));
  assert.ok(['one','two'].every(id=>group.occasions.some(e=>e.id===id)));
  await call('gift_save',{...gift,date:group.date,eventId:group.event.id,card:'one shared card'});
  await phone.check();
  assert.equal(phone.alerts.length,1);
  await client.close();
  clients.delete(client);
  client=await connect();
  await phone.check();
  assert.equal(phone.alerts.length,1);
  assert.equal((await call('collection_list')).length,0);
  await phone.alerts[0].open();
  await phone.alerts[0].open();
  assert.deepEqual([...phone.messages.values()].map(g=>g.card).sort(),['one shared card']);
  assert.equal((await call('collection_list')).length,1);
  assert.equal((await call('notification_list')).length,0);
});
