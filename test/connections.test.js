import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Box } from '../src/core.js';
import { startAutomation,createRemoteHandler,createApiAdapter } from '../src/host.js';

async function listen(t,handler) {
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  return 'http://127.0.0.1:'+server.address().port;
}

test('remote MCP requires host authentication, isolates users, excludes private host and file tools',async t=>{
  const root=mkdtempSync(join(tmpdir(),'box-remote-'));
  const clients=[];
  t.after(async()=>{
    for(const c of clients) await c.close();
    rmSync(root,{recursive:true,force:true,maxRetries:3});
  });
  assert.throws(()=>createRemoteHandler(),/authentication/);
  const url=await listen(t,createRemoteHandler({authorize:req=>{
    if(req.headers.authorization==='Bearer alice') return {databasePath:join(root,'alice.sqlite')};
    if(req.headers.authorization==='Bearer bob') return {databasePath:join(root,'bob.sqlite')};
  }}));
  assert.equal((await fetch(url,{method:'POST'})).status,401);
  assert.equal((await fetch(url,{method:'POST',headers:{Origin:'https://other.example',Authorization:'Bearer alice'}})).status,403);
  async function connect(name) {
    const client=new Client({name:'test',version:'1'});
    clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(new URL(url),{
      requestInit:{headers:{Authorization:'Bearer '+name}}
    }));
    return client;
  }
  const a=await connect('alice'),b=await connect('bob');
  const tools=(await a.listTools()).tools.map(tool=>tool.name);
  assert.ok(tools.includes('gift_present'));
  for(const name of ['delivery_ack','workshop_export','delivery_timing','preparation_claim','notification_ack']) assert.ok(!tools.includes(name));
  const call=async(c,name,args={})=>{
    const result=await c.callTool({name,arguments:args});
    assert.ok(!result.isError,result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  await call(a,'settings_set',{senderName:'测试',preparationDays:5});
  assert.equal((await call(a,'settings_get')).senderName,'测试');
  assert.equal((await call(b,'settings_get')).senderName,undefined);
  assert.equal((await call(b,'automation_status')).online,false);
  const christmas=(await call(a,'events_list')).find(e=>e.id==='christmas');
  assert.equal(christmas.prepareOn.slice(5),'12-20');
  assert.equal((await call(a,'workshop_guide')).fileWorkspace,null);
});

test('API host: private preparation, defer a sensitive moment, store only a reference, opt-in push',async t=>{
  const root=mkdtempSync(join(tmpdir(),'box-api-')),databasePath=join(root,'box.sqlite');
  let now=new Date('2026-12-22T00:00:00+08:00');
  const clock=()=>new Date(now);
  const box=new Box(databasePath,clock);
  const target={companionId:'A',conversationId:'B'};
  const log=[],errors=[];
  const baseUrl=await listen(t,async(req,res)=>{
    let json='';
    for await(const part of req) json+=part;
    log.push({path:req.url,body:JSON.parse(json),id:req.headers['idempotency-key'],auth:req.headers.authorization});
    const replies=[{card:'机写的贺卡',greeting:'给你。'},{persisted:false,deferMinutes:15},{persisted:true},{accepted:true}];
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify(replies[log.length-1]));
  });
  assert.throws(()=>createApiAdapter({baseUrl:'http://invalid.example',serviceToken:'demo'}),/HTTPS/);
  assert.throws(()=>createApiAdapter({baseUrl}),/authorization/);
  box.run('settings_set',{notifications:true,autoPerMonth:0});
  box.run('event_mode',{id:'christmas',mode:'celebrate'});
  const worker=startAutomation({target,databasePath,clock,onError:e=>errors.push(e),
    ...createApiAdapter({baseUrl:baseUrl+'/private',serviceToken:'demo',includePush:true})});
  t.after(async()=>{await worker.close();box.close();rmSync(root,{recursive:true,force:true,maxRetries:3});});
  await worker.checkNow();
  assert.equal(log.length,1);
  now=new Date('2026-12-25T10:00:00+08:00');
  await worker.checkNow();await worker.checkNow();
  assert.equal(log.length,2);
  assert.equal(box.run('collection_list').length,0);
  now=new Date('2026-12-25T10:15:00+08:00');
  await worker.checkNow();
  assert.deepEqual(errors,[]);
  assert.deepEqual(log.map(r=>r.path),['/private/prepare','/private/deliver','/private/deliver','/private/notify']);
  for(const row of log) {
    assert.deepEqual(row.body.target,target);assert.equal(row.auth,'Bearer demo');
  }
  assert.equal(log[0].id,log[0].body.job.attemptId);
  assert.equal(log[1].id,log[2].id);
  assert.equal(log[2].body.time,+now);
  assert.equal(log[2].body.role,'assistant');
  assert.doesNotMatch(JSON.stringify(log.slice(1)),/机写的贺卡/);
  assert.equal(worker.readGift(log[2].id).card,'机写的贺卡');
});

test('standalone worker starts from private config and posts to a loopback website with no chat tab',async t=>{
  const root=mkdtempSync(join(tmpdir(),'box-worker-')),databasePath=join(root,'box.sqlite');
  const box=new Box(databasePath),sent=[];
  box.run('settings_set',{autoPerMonth:0});
  const date=box.today(),[,month,day]=date.split('-').map(Number);
  box.run('event_set',{id:'now',name:'试运行',calendar:'solar',month,day,mode:'celebrate',celebrateToday:true});
  const host=await listen(t,async(req,res)=>{
    let text='';
    for await(const part of req) text+=part;
    sent.push({url:req.url,body:JSON.parse(text)});
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify(req.url==='/prepare'?{card:'只留在测试库。',greeting:'节日快乐。'}:{persisted:true}));
  });
  const child=spawn(process.execPath,[fileURLToPath(new URL('../src/worker.js',import.meta.url))],{
    windowsHide:true,stdio:'ignore',env:{SystemRoot:process.env.SystemRoot,SURPRISE_BOX_DB:databasePath,
      SURPRISE_BOX_HOST:host,SURPRISE_BOX_COMPANION:'demo',SURPRISE_BOX_CHAT:'sample',SURPRISE_BOX_HOST_TOKEN:'test-only'}
  });
  t.after(async()=>{
    if(child.exitCode===null && child.signalCode===null) {
      const stopped=once(child,'exit');child.kill();await stopped;
    }
    box.close();
    rmSync(root,{recursive:true,force:true,maxRetries:3});
  });
  for(let n=0;n<120 && !box.run('collection_list').length;n++) await sleep(50);
  assert.deepEqual(sent.map(x=>x.url),['/prepare','/deliver']);
  assert.equal(sent[1].body.greeting,'节日快乐。');
  assert.equal(box.run('collection_list')[0].id,sent[1].body.id);
  assert.equal(box.run('automation_status').online,true);
});
