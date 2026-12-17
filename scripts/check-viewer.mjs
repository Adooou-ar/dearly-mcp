// Optional, offline check. Use a development installation of playwright-core and Edge.
// Pass a built Sites directory to exercise the cloud widget with the same gestures.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {Box} from '../src/core.js';
import {createMcpServer} from '../src/mcp.js';
import {mountGift} from '../src/mount.js';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const game=`<main data-surprise-layout="adaptive" style="height:318px;display:grid;place-items:center;background:#173b38">
  <button style="min-height:48px">点亮 0</button></main>
  <script>
    let n=0;
    const button=document.querySelector('button');
    button.onclick=()=>{button.textContent='点亮 '+(++n);document.querySelector('main').style.height='378px'};
  </script>`;
const card='这是一张测试贺卡。<b>只作文字显示</b>';
const key={eventId:'christmas',date:'2026-12-25'};
async function universal(kind,collection){
  const box=new Box(':memory:',()=>new Date('2026-12-25T06:00Z'));
  const server=createMcpServer(box),client=new Client({name:'parcel-check',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);await client.connect(b);
  const call=(name,args={})=>client.callTool({name,arguments:args});
  const tool=async(...args)=>{
    const result=await call(...args);
    assert.ok(!result.isError,result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  await tool('gift_appearance_save',{...key,appearance:{preset:'christmas-holly'}});
  const {giftId}=await tool('gift_save',{...key,kind,card,content:kind==='html'?game:kind==='text'?'一首小诗':''});
  if(collection){
    const {token}=await tool('delivery_claim',{giftId});
    await tool('delivery_ack',{giftId,token});
  }
  const uri=(await client.listTools()).tools.find(t=>t.name==='gift_present')._meta.ui.resourceUri;
  const html=(await client.readResource({uri})).contents[0].text;
  const preview=await call('gift_present',collection?{collectionId:giftId}:{});
  assert.equal(preview.structuredContent.solo,kind==='card');
  assert.ok(!JSON.stringify(preview).includes('点亮'));
  return {html,preview,async open({name,arguments:args}){
    assert.equal(name,collection?'collection_get':'delivery_claim');
    assert.deepEqual(args,{giftId});
    return call(name,args);
  },async close(){await client.close();await server.close();box.close()}};
}
async function cloud(kind){
  const lib=f=>import(pathToFileURL(resolve(process.argv[2],'lib',f)));
  const {parcelTemplate}=await lib('chat-gift.mjs'),{media}=await lib('chat-media.mjs');
  const {baseURL}=await lib('site-base.mjs');
  const solo=kind==='card',preset='christmas-holly',slot='sample';
  return {html:parcelTemplate(media).text,preview:{
    structuredContent:{slot,solo,preset,link:baseURL+'/gift?id=sample'},
    _meta:{cover:media.art[preset+(solo?'-cover.webp':'.png')]}
  },async open({name,arguments:args}){
    assert.equal(name,'surprise_unwrap');assert.deepEqual(args,{slot});
    return {_meta:{parcel:{id:slot,kind,card,content:game},art:Object.fromEntries(
      Object.entries(media.art).filter(([k])=>k.endsWith('.webp')).map(([k,v])=>[k.slice(0,-5),v]))}};
  },async close(){}};
}
const browser=await chromium.launch({headless:true,channel:process.env.TEST_BROWSER||'msedge'});
async function run(width,kind,{site=false,collection=false,blocked=false,missing=false,custom=false}={}){
  const app=await (site?cloud(kind):universal(kind,collection));
  const page=await browser.newPage({viewport:{width,height:860},reducedMotion:width===390?'no-preference':'reduce'});
  let calls=0;
  const errors=[],network=[];
  page.setDefaultTimeout(8500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{network.push(route.request().url().slice(0,60));return route.abort()});
  await page.route('https://chat.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
  try{
    await page.goto('https://chat.invalid/');
    if(missing)delete app.preview._meta;
    await page.exposeBinding('getGift',async({frame},params)=>{
      assert.equal(frame,page.mainFrame());calls++;
      return app.open(params);
    });
    if(custom){
      await page.addScriptTag({content:mountGift.toString()});
      await page.evaluate(({template,preview})=>{
        window.replay=()=>{};
        window.end=window.mountGift(document.body,{template,preview,async readGift(giftId){
          const r=await window.getGift({name:'collection_get',arguments:{giftId}});
          return JSON.parse(r.content[0].text);
        }});
      },{template:app.html,preview:app.preview});
    }else await page.evaluate(({html,preview,blocked})=>{
      document.body.style.margin='0';
      const outer=document.createElement('iframe');
      outer.style='width:100%;height:800px;display:block;border:none';
      outer.setAttribute('sandbox','allow-scripts');
      const post=data=>outer.contentWindow.postMessage({jsonrpc:'2.0',...data},'*');
      window.replay=()=>post({method:'ui/notifications/tool-result',params:preview});
      window.end=()=>post({id:90,method:'ui/resource-teardown',params:{}});
      addEventListener('message',async({source,data})=>{
        if(source!==outer.contentWindow)return;
        if(data.method==='ui/initialize')post({id:data.id,result:{protocolVersion:'2026-01-26'}});
        if(data.method==='ui/notifications/initialized')window.replay();
        if(data.method==='tools/call')post({id:data.id,result:await window.getGift(data.params)});
        if(data.method==='ui/notifications/size-changed')outer.style.height=data.params.height+'px';
      });
      // Simulate a client that disallows scripts in the nested frame only.
      outer.srcdoc=blocked?html.replace('sandbox="allow-scripts"','sandbox=""'):html;
      document.body.append(outer);
    },{html:app.html,preview:app.preview,blocked});
    const ui=page.frameLocator('iframe'),work=ui.locator('iframe.creation');
    const back=ui.locator('.return-box'),words=ui.locator('.writing');
    const open=ui.locator('.open-action');
    await open.waitFor();
    assert.equal(calls,0);
    assert.equal(await work.count(),0);
    if(kind==='card')assert.equal(await open.innerText(),'展开贺卡');
    await open.click();
    if(kind!=='card'&&!missing)await ui.locator('.show-note').click();
    await words.waitFor();
    assert.equal(await words.textContent(),card);
    assert.equal(await work.count(),0);
    assert.equal(await back.innerText(),kind==='card'?'合上贺卡':'放回盒子');
    if(kind!=='card'){
      if(missing)await ui.locator('.switch-item').click();
      else {await back.click();await ui.locator('.bundle').click()}
      if(kind==='text')assert.equal(await words.innerText(),'一首小诗');
      else if(blocked){
        await ui.getByText('这里暂时打不开互动作品',{exact:false}).waitFor();
        assert.equal(await work.count(),0);
        await back.click();await ui.locator('.show-note').click();
        assert.equal(await words.textContent(),card);
      }else{
        await work.waitFor();
        assert.equal(await work.getAttribute('sandbox'),'allow-scripts');
        assert.equal(await work.getAttribute('referrerpolicy'),'no-referrer');
        const gameFrame=ui.frameLocator('iframe.creation');
        const button=gameFrame.getByRole('button');
        await button.click();
        assert.equal(await button.innerText(),'点亮 1');
        await ui.locator('iframe.creation[style*="378px"]').waitFor();
        assert.equal(await button.evaluate(()=>{
          try{return !!parent.document}catch{return false}
        }),false);
        assert.ok(await work.evaluate(el=>el.offsetWidth<=document.documentElement.clientWidth));
        assert.equal(await ui.locator('.stationery').isVisible(),false);
        await page.evaluate(()=>window.replay());
        await back.click();
        if(missing)await open.click();
        else await ui.locator('.show-note').click();
        await words.waitFor();
        if(!missing)await back.click();
        await ui.locator(missing?'.switch-item':'.show-extra').click();
        assert.equal(await button.innerText(),'点亮 1');
      }
    }
    await back.click();
    assert.equal(calls,1);
    await page.evaluate(()=>window.end());
    await ui.locator('.parcel-scene').waitFor({state:'hidden'});
    assert.equal(await work.count(),0);
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    console.log('passed',site?'Sites':custom?'Self-hosted':'MCP',width,kind,{collection,blocked,missing});
  }catch(e){
    console.error({errors,network,calls,views:await Promise.all(page.frames().map(f=>f.locator('body').innerText({timeout:800}).catch(()=>'')))});
    throw e;
  }finally{await page.close();await app.close()}
}
try{
  await run(320,'html');await run(390,'html',{collection:true});
  await run(1024,'html',{missing:true});await run(360,'card',{collection:true});
  await run(390,'text');await run(320,'html',{blocked:true});
  await run(320,'html',{collection:true,custom:true});
  await run(1024,'card',{collection:true,custom:true});
  if(process.argv[2]){await run(390,'html',{site:true});await run(320,'card',{site:true})}
}finally{await browser.close()}
