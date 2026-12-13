import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { Box } from '../src/core.js';
import { Workshop } from '../src/workshop.js';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=','base64');
function directory(t, close=()=>{}) {
  const base=realpathSync(tmpdir()),folder=mkdtempSync(join(base,'surprise-autonomous-'));
  t.after(async()=>{await close();assert.equal(dirname(folder),base);rmSync(folder,{recursive:true,force:true});});
  return folder;
}
test('file workspace rejects traversal, linked outside files, wrong types and oversize assets',t=>{
  const box=new Box(':memory:',()=>new Date('2026-12-06T04:00:00Z'));
  const root=directory(t,()=>box.close()),files=join(root,'files'),outside=join(root,'outside');mkdirSync(files);mkdirSync(outside);
  writeFileSync(join(outside,'scene.png'),png);writeFileSync(join(files,'secret.txt'),'not an image');
  writeFileSync(join(files,'large.png'),Buffer.alloc(4*1024*1024+1));
  symlinkSync(outside,join(files,'escape'),process.platform==='win32'?'junction':'dir');
  const key={eventId:'file-test',date:'2026-12-06'};
  box.run('event_set',{id:key.eventId,name:'文件测试',calendar:'solar',month:12,day:6,mode:'celebrate',celebrateToday:true});
  const studio=new Workshop(box,{filesDir:files});
  studio.run('workshop_plan_save',{...key,title:'作品',brief:'只用现有工具',card:'完整贺卡'});
  const add=filePath=>studio.run('workshop_asset_add',{...key,id:'scene',alt:'场景',filePath});
  assert.throws(()=>add('../outside/scene.png'),/inside/);
  assert.throws(()=>add(join(outside,'scene.png')),/inside/);
  assert.throws(()=>add('escape/scene.png'),/inside/);
  assert.throws(()=>add('secret.txt'),/extension/);
  assert.throws(()=>add('large.png'),/size/);
  assert.throws(()=>studio.run('workshop_asset_add',{...key,id:'scene',alt:'场景'}),/exactly one/);
  assert.throws(()=>studio.run('workshop_draft_save',key),/exactly one/);
  assert.equal(studio.run('workshop_get',key).assets.length,0);
});
test('real stdio client can import own tool files, export, reconnect and publish without host approval',{timeout:20000},async t=>{
  let client;
  const root=directory(t,async()=>{await client?.close();}),files=join(root,'files');mkdirSync(files);
  const card='COMPLETE CARD: preserved across the companion’s own revisions.';
  writeFileSync(join(files,'scene.png'),png);
  writeFileSync(join(files,'draft.html'),'<!doctype html><img src="surprise-asset://scene" alt="Winter"><button>Light</button>');
  const connect=async()=>{
    const client=new Client({name:'autonomous-flow-test',version:'1'});
    const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../src/server.js',import.meta.url))],env:{...process.env,SURPRISE_BOX_DB:join(root,'box.sqlite'),SURPRISE_BOX_FILES_DIR:files},stderr:'pipe'});
    transport.stderr?.on('data',()=>{});
    try { await client.connect(transport);return client; }
    catch(error) { await client.close();throw error; }
  };
  client=await connect();
  const call=async(name,args={})=>{const result=await client.callTool({name,arguments:args});assert.ok(!result.isError,result.content[0].text);return JSON.parse(result.content[0].text);};
  const date=new Date().toISOString().slice(0,10),key={eventId:'stdio-autonomous',date};
  await call('settings_set',{timezone:'UTC'});
  await call('event_set',{id:key.eventId,name:'自主制作',calendar:'solar',month:+date.slice(5,7),day:+date.slice(8),mode:'celebrate',celebrateToday:true});
  assert.equal((await call('workshop_guide')).fileWorkspace,files);
  await call('workshop_plan_save',{...key,title:'Test',brief:'Use tools from the existing client',card});
  const assets=await call('workshop_asset_add',{...key,id:'scene',alt:'Winter',filePath:'scene.png'});
  assert.equal(assets.assets[0].uri,'surprise-asset://scene');
  await call('workshop_draft_save',{...key,filePath:'draft.html'});
  assert.equal((await call('delivery_claim')).gift,null);
  const exported=await call('workshop_export',key);
  assert.ok(exported.path.startsWith(files));assert.equal(exported.executed,false);assert.equal(exported.requiresSandbox,true);
  const html=readFileSync(exported.path,'utf8');assert.ok(html.includes(png.toString('base64')));assert.ok(!html.includes('surprise-asset:'));
  assert.equal(exported.html,undefined);
  await client.close();client=await connect();
  assert.equal((await call('workshop_get',key)).card,card);
  await call('workshop_draft_save',{...key,html:'<!doctype html><img src="surprise-asset://scene" alt="Winter"><button>Revised</button>'});
  const saved=await call('workshop_publish',key);
  const claimed=await call('delivery_claim');assert.equal(claimed.gift.id,saved.giftId);assert.equal(claimed.gift.card,card);assert.match(claimed.gift.content,/Revised/);
});
