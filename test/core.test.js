import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Box } from '../src/core.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

function fixture(t,initial='2026-12-24T16:01:00Z') {
  let now=new Date(initial);
  const box=new Box(':memory:',()=>now);
  t.after(()=>box.close());
  return {box,setNow:v=>now=new Date(v)};
}
const gift={eventId:'christmas',date:'2026-12-25',card:'愿你今晚暖暖的。',kind:'html',content:'<!doctype html><title>Tree</title><button>Light</button>'};
test('timezone boundaries and preparation window',t=>{
  const {box}=fixture(t,'2026-12-24T16:01:00Z');
  assert.equal(box.today(),'2026-12-25');
  box.run('settings_set',{timezone:'America/Los_Angeles'});
  assert.equal(box.today(),'2026-12-24');
  assert.ok(box.run('preparation_list').some(x=>x.event.id==='christmas'));
  assert.throws(()=>box.run('settings_set',{timezone:'wrong'}));
});
test('gift required card, date validation, and disabled events',t=>{
  const {box}=fixture(t);
  assert.throws(()=>box.run('gift_save',{...gift,card:' '}));
  assert.throws(()=>box.run('gift_save',{...gift,date:'2026-02-30'}));
  assert.throws(()=>box.run('gift_save',{...gift,date:'2026-12-26'}));
  box.run('gift_save',gift);
  box.run('event_mode',{id:'christmas',mode:'disabled'});
  assert.equal(box.run('delivery_claim').gift,null);
  assert.throws(()=>box.run('gift_save',gift));
});
test('lease recovery, stale token, ack idempotence and collection',t=>{
  const {box,setNow}=fixture(t);
  box.run('gift_save',gift);
  assert.deepEqual(box.run('collection_list'),[]);
  const first=box.run('delivery_claim');
  assert.equal(box.run('delivery_claim').gift,null);
  setNow('2026-12-24T16:07:00Z');
  const retry=box.run('delivery_claim');
  assert.equal(retry.gift.id,first.gift.id);
  assert.notEqual(retry.token,first.token);
  assert.throws(()=>box.run('delivery_ack',{giftId:first.gift.id,token:first.token}));
  const receipt={giftId:retry.gift.id,token:retry.token};
  box.run('delivery_ack',receipt);
  box.run('delivery_ack',receipt);
  assert.equal(box.run('delivery_claim').gift,null);
  assert.equal(box.run('collection_get',{giftId:retry.gift.id}).content,gift.content);
});
test('future gifts stay sealed; missed day survives; pause suppresses delivery',t=>{
  const {box,setNow}=fixture(t,'2026-12-20T00:00:00Z');
  box.run('gift_save',gift);
  assert.equal(box.run('delivery_claim').gift,null);
  setNow('2026-12-30T00:00:00Z');
  box.run('settings_set',{paused:true});
  assert.equal(box.run('delivery_claim').gift,null);
  box.run('settings_set',{paused:false});
  assert.ok(box.run('delivery_claim').gift);
});
test('notification opt-in, opaque payload and acknowledgement',t=>{
  const {box}=fixture(t);
  box.run('gift_save',gift);
  assert.deepEqual(box.run('notification_list'),[]);
  box.run('settings_set',{notifications:true});
  const [notice]=box.run('notification_list');
  assert.equal(notice.card,undefined);
  box.run('notification_ack',{giftId:notice.giftId});
  assert.deepEqual(box.run('notification_list'),[]);
  assert.ok(box.run('delivery_claim').gift);
});
test('optional budget does not suppress explicitly selected events',t=>{
  const {box}=fixture(t);
  box.run('settings_set',{autoPerMonth:0});
  assert.throws(()=>box.run('gift_save',gift));
  box.run('event_mode',{id:'christmas',mode:'celebrate'});
  box.run('gift_save',gift);
});
test('Chinese lunar festival and leap-year birthday policy',t=>{
  const {box}=fixture(t,'2027-02-01T00:00:00Z');
  assert.ok(box.run('preparation_list').some(x=>x.event.id==='spring-festival' && x.date==='2027-02-06'));
  box.run('event_set',{id:'birthday',name:'生日',mode:'celebrate',calendar:'solar',month:2,day:29});
  assert.equal(box.matches(box.events().find(e=>e.id==='birthday'),'2028-02-29'),true);
  assert.throws(()=>box.run('event_set',{id:'bad',name:'bad',mode:'auto',calendar:'solar',month:2,day:30}));
});
test('state persists across processes/connections; writes preserve existing settings',t=>{
  const dir=mkdtempSync(join(tmpdir(),'surprise-box-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,'box.sqlite');
  const a=new Box(file),b=new Box(file);
  a.run('settings_set',{notifications:true});
  b.run('settings_set',{autoPerMonth:4});
  a.close();b.close();
  const c=new Box(file);
  assert.equal(c.run('settings_get').notifications,true);
  assert.equal(c.run('settings_get').autoPerMonth,4);
  c.close();
});
test('real stdio MCP handshake, tool schemas, settings and errors',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'surprise-mcp-'));
  const client=new Client({name:'test',version:'1.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:['src/server.js'],env:{...process.env,SURPRISE_BOX_DB:join(dir,'box.sqlite')},stderr:'pipe'});
  t.after(async()=>{await client.close();rmSync(dir,{recursive:true,force:true});});
  await client.connect(transport);
  const tools=await client.listTools();
  assert.equal(tools.tools.length,14);
  const set=await client.callTool({name:'settings_set',arguments:{notifications:true}});
  assert.equal(set.isError,undefined);
  assert.equal(JSON.parse(set.content[0].text).notifications,true);
  const invalid=await client.callTool({name:'event_mode',arguments:{id:'missing',mode:'disabled'}});
  assert.equal(invalid.isError,true);
});
