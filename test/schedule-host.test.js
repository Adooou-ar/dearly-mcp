import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { watchPreparations } from '../src/host.js';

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
