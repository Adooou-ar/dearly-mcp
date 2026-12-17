import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { watchPreparations, deliverOnChat } from '../src/host.js';

const author = fileURLToPath(new URL('../src/server.js',import.meta.url));
async function setup(t) {
  const directory=await mkdtemp(join(tmpdir(),'box-schedule-mcp-'));
  const databasePath=join(directory,'box.sqlite');
  const client=new Client({name:'test-author',version:'1.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:[author],
    env:{SURPRISE_BOX_DB:databasePath},stderr:'pipe'});
  const watches=new Set();
  t.after(async()=>{
    for (const watch of watches) await watch.close();
    await client.close();
    await rm(directory,{recursive:true,force:true,maxRetries:3});
  });
  await client.connect(transport);
  const tool=async(name,args={})=>{
    const result=await client.callTool({name,arguments:args});
    assert.ok(!result.isError,result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  for (const e of await tool('events_list')) await tool('event_mode',{id:e.id,mode:'disabled'});
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const event={id:'occasion',name:'纪念日',calendar:'solar',month:Number(today.slice(5,7)),day:Number(today.slice(8)),mode:'celebrate',celebrateToday:true};
  const watch=async(onPrepare,onError)=>{
    const connection=await watchPreparations({databasePath,onPrepare,onError});
    watches.add(connection);
    return connection;
  };
  return {client,tool,event,today,watch};
}

async function until(check) {
  const expires=Date.now()+12000;
  while (Date.now()<expires) {
    if (await check()) return;
    await delay(75);
  }
  throw new Error('Timed out waiting for the expected scheduling condition');
}

test('separate real MCP connections receive a post-subscription edit, prepare once and deliver via normal chat',async t=>{
  const {client,tool,event,today,watch}=await setup(t);
  const {tools}=await client.listTools();
  assert.ok(!tools.some(t=>['preparation_claim','preparation_rearm','preparation_finish'].includes(t.name)));
  const calls=[],errors=[];
  async function authorTask(job) {
    calls.push(job);
    const guide=await tool('workshop_guide');
    assert.ok(guide.guide.length>0);
    await tool('gift_save',{eventId:job.eventId,date:job.date,kind:'card',card:'已写好的测试贺卡'});
  }
  const first=await watch(authorTask,e=>errors.push(e));
  const second=await watch(authorTask,e=>errors.push(e));
  assert.equal((await first.status()).nextAt,null);
  assert.equal((await second.status()).due.length,0);
  await tool('event_set',event);
  await until(async()=>calls.length && (await tool('preparation_list')).length===0);
  assert.equal(calls.length,1);
  assert.equal(calls[0].date,today);
  assert.equal(calls[0].name,event.name);
  assert.match(calls[0].instructions,/workshop_guide/);
  const claim=await tool('delivery_claim');
  assert.equal(claim.gift.card,'已写好的测试贺卡');
  await tool('delivery_ack',{giftId:claim.gift.id,token:claim.token});
  assert.equal((await tool('delivery_claim')).gift,null);
  await first.close();
  await second.close();
  assert.deepEqual(errors,[]);
});

test('on startup, interrupted authorship is held for explicit recovery and shared across restarts',async t=>{
  const {tool,event,watch}=await setup(t);
  await tool('event_set',event);
  let calls=0;
  const errors=[];
  const first=await watch(async job=>{
    calls++;
    await tool('plan_save',{eventId:job.eventId,date:job.date,idea:'private idea'});
    throw new Error('Simulated disconnect');
  },(error,info)=>errors.push({error,info}));
  await until(()=>errors.length>0);
  const attempt=errors[0].info;
  assert.equal(attempt.state,'incomplete');
  await first.close();
  const next=await watch(async job=>{
    calls++;
    assert.equal(job.hasPlan,true);
    await tool('gift_save',{eventId:job.eventId,date:job.date,kind:'card',card:'recovered'});
  },e=>errors.push({error:e}));
  const status=await next.status();
  assert.equal(status.unresolved[0].attemptId,attempt.attemptId);
  assert.equal(calls,1);
  assert.doesNotMatch(JSON.stringify(status),/private idea/);
  await assert.rejects(next.rearm(attempt.attemptId));
  await next.rearm(attempt.attemptId,{confirmedStopped:true});
  await until(async()=>calls===2 && (await next.status()).unresolved.length===0);
  assert.equal((await tool('delivery_claim')).gift.card,'recovered');
  await next.close();
  assert.equal(errors.length,1);
});

test('real stdio: same date, partial edits, archived queries and two-step deletion',async t=>{
  const {client,tool,today,event,watch}=await setup(t);
  const {tools}=await client.listTools();
  assert.equal(tools.find(x=>x.name==='event_delete').annotations.destructiveHint,true);
  await tool('event_set',{...event,tendency:'一首诗'});
  const rename=await tool('event_set',{id:event.id,name:'相识'});
  assert.equal(rename.tendency,'一首诗');
  await tool('event_set',{...event,id:'shared',name:'生日'});
  const pending=await tool('preparation_list');
  assert.equal(pending.length,1);
  assert.equal(pending[0].occasions.length,2);
  const jobs=[],errors=[];
  const host=await watch(async job=>{
    jobs.push(job);
    const key={eventId:job.eventId,date:job.date};
    await tool('workshop_plan_save',{...key,title:'小屋',brief:'进门',card:'生日快乐，幸好遇见你。'});
    await tool('workshop_draft_save',{...key,html:'<main>纪念日小屋</main>'});
    await tool('workshop_publish',key);
  },err=>errors.push(err));
  await until(async()=>jobs.length && !(await host.status()).unresolved.length);
  await host.close();
  assert.deepEqual(errors,[]);
  assert.equal(jobs.length,1);
  assert.deepEqual(jobs[0].occasions.map(e=>e.name).sort(),['生日','相识']);
  const attempt=await client.callTool({name:'gift_save',arguments:{eventId:jobs[0].eventId,date:today,card:'另一版',kind:'card'}});
  assert.equal(attempt.isError,true);
  assert.deepEqual(await tool('past_gifts_list',{userRequested:true}),[]);
  const {gift,token}=await tool('delivery_claim');
  assert.equal(gift.kind,'html');
  await tool('delivery_ack',{giftId:gift.id,token});
  const {confirmation,sharedDates}=await tool('event_delete',{id:'shared'});
  assert.deepEqual(sharedDates,[today]);
  assert.equal((await tool('event_delete',{id:'shared',confirmation,history:'keep'})).deleted,true);
  assert.equal((await tool('collection_get',{giftId:gift.id})).content,gift.content);
});

test('real stdio can show an unspoiled box, replace it, and open only the requested id',async t=>{
  const {client,tool,today,event}=await setup(t);
  const all=await client.listTools();
  const show=all.tools.find(t=>t.name==='gift_present');
  const uri=show._meta.ui.resourceUri;
  const view=(await client.readResource({uri})).contents[0];
  assert.equal(view.mimeType,'text/html;profile=mcp-app');
  assert.match(view.text,/ui\/notifications\/tool-result/);
  assert.match(view.text,/sandbox="allow-scripts"/);
  assert.doesNotMatch(view.text,/allow-same-origin|allow-popups|allow-top-navigation|inline-layout/);
  assert.match(view.text,/function giftDocument\(/);
  assert.equal(view.text.match(/<\/script>/gi).length,1);
  await tool('event_set',event);
  await tool('event_set',{...event,id:'z',name:'旧事'});
  const slot={eventId:event.id,date:today};
  const first=await tool('gift_save',{...slot,kind:'card',card:'secret card'});
  const cover=async(args={})=>client.callTool({name:'gift_present',arguments:args});
  const result=await cover();
  assert.equal(result.structuredContent.giftId,first.giftId);
  assert.equal(result.structuredContent.solo,true);
  assert.equal(result.content[1].mimeType,'image/png');
  assert(!JSON.stringify(result).includes('secret card'));
  await tool('event_mode',{id:'z',mode:'disabled'});
  const [next]=await tool('preparation_list');
  const fresh=await tool('gift_save',{...slot,preparationKey:next.preparationKey,kind:'card',card:'new card'});
  assert.equal((await tool('delivery_claim',{giftId:first.giftId})).gift,null);
  const sealed=await cover();
  assert.equal(sealed.structuredContent.giftId,fresh.giftId);
  const opened=await tool('delivery_claim',{giftId:fresh.giftId});
  assert.equal(opened.gift.card,'new card');
  await tool('delivery_ack',{giftId:fresh.giftId,token:opened.token});
  assert.equal((await cover()).content.length,1);
  assert((await cover({collectionId:fresh.giftId})).structuredContent.collected);
});

test('subscribed host remakes once after disabling, then sends and collects the new box on chat entry',async t=>{
  const {client,tool,event,today,watch}=await setup(t);
  await tool('event_set',event);
  await tool('event_set',{...event,id:'z',name:'不再庆祝的日子'});
  await tool('gift_save',{eventId:event.id,date:today,kind:'card',card:'old secret'});
  const jobs=[],errors=[];
  const host=await watch(async job=>{
    jobs.push(job);
    await tool('gift_save',{eventId:job.eventId,date:job.date,preparationKey:job.preparationKey,kind:'card',card:'只为你过生日'});
  },e=>errors.push(e));
  assert.equal((await host.status()).due.length,0);
  await tool('event_mode',{id:'z',mode:'disabled'});
  await until(async()=>jobs.length>0 && !(await host.status()).unresolved.length);
  await host.close();
  assert.equal(jobs.length,1);
  assert.deepEqual(jobs[0].occasions.map(e=>e.id),[event.id]);
  assert.deepEqual(errors,[]);
  const saved=[];
  const send=()=>deliverOnChat({call:tool,saveOnce:message=>{saved.push(message);return true}});
  assert.equal((await send()).delivered,true);
  assert.equal((await send()).delivered,false);
  assert.equal(saved.length,1);
  assert.equal(saved[0].gift.card,'只为你过生日');
  const art=await client.callTool({name:'gift_present',arguments:{collectionId:saved[0].id}});
  assert.equal(art.structuredContent.collected,true);
  assert.equal(art.content[1].data,saved[0].cover.data);
});
