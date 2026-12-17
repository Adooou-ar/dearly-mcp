import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {handleMcp} from "../lib/note-box.mjs";
import {baseURL} from "../lib/site-base.mjs";
import {embedImage} from "../lib/craft.mjs";
import {chatBridge} from "../lib/chat-bridge.mjs";
import {runInNewContext} from "node:vm";
const media={art:{"teal-coral.png":"packed","teal-coral-cover.webp":"paper"},js:"",css:""};
const store=new DatabaseSync(":memory:");
const dir=new URL("../drizzle/",import.meta.url);
for(const f of readdirSync(dir).filter(f=>f.endsWith(".sql")).sort())store.exec(readFileSync(new URL(f,dir),"utf8"));
const db={prepare(q){const s=store.prepare(q);return {bind:(...a)=>({first:()=>s.get(...a),all:()=>({results:s.all(...a)})})}}};
const slot="snow",now=Date.parse("2026-12-22T04:00Z");
async function rpc(method,params,owner="u",at=now){
  const res=await handleMcp(new Request("https://local.test/mcp",{method:"POST",
    headers:{"content-type":"application/json","oai-authenticated-user-id":owner},
    body:JSON.stringify({id:1,jsonrpc:"2.0",method,params})}),db,()=>at,media);
  return res.json();
}
const call=async(op,args={},owner,at)=>(await rpc("tools/call",{name:"surprise_"+op,arguments:{slot,...args}},owner,at)).result;
const show=async(args,owner,at)=>(await rpc("tools/call",{name:"surprise_show",arguments:args},owner,at)).result;
test("2026-07-28 resource read and discovery return complete, private, noncached results",async()=>{
  const uri=(await rpc("resources/list",{})).result.resources[0].uri;
  for (const method of ["server/discover","tools/list","resources/list","resources/templates/list","resources/read"]) {
    const {result}=await rpc(method,method==="resources/read"?{uri}:{});
    assert.equal(result.resultType,"complete",method);
    assert.equal(result.ttlMs,0,method);
    assert.equal(result.cacheScope,"private",method);
  }
  const status=await call("status");
  assert.equal(status.resultType,"complete");
  assert.equal("ttlMs" in status,false);
  assert.equal("cacheScope" in status,false);
  assert.deepEqual((await rpc("ping",{})).result,{});
});
test("Show advertises a static MCP App and click tool stays widget-only",async()=>{
  const tools=(await rpc("tools/list",{})).result.tools;
  const display=tools.find(t=>t.name==="surprise_show");
  const uri=display._meta.ui.resourceUri;
  assert.deepEqual(Object.keys(display.inputSchema.properties).sort(),["invitation","link","slot"]);
  assert.equal(display.annotations.readOnlyHint,true);
  const unwrap=tools.find(t=>t.name==="surprise_unwrap");
  assert.deepEqual(unwrap._meta.ui.visibility,["app"]);
  assert.deepEqual(Object.keys(unwrap.inputSchema.properties),["slot"]);
  assert.equal((await rpc("resources/list",{})).result.resources[0].uri,uri);
  const file=(await rpc("resources/read",{uri})).result.contents[0];
  assert.equal(file.mimeType,"text/html;profile=mcp-app");
  assert.match(file.text,/chatBridge\(/);assert.doesNotMatch(file.text,/load-gift.js|\/parcel.js|reader.css/);
  assert.equal((await rpc("resources/read",{uri:"wrong"})).error.code,-32002);
});
test("Discovery and the display tool explain curiosity, deferral and the original-invitation lookup",async()=>{
  const {instructions}=(await rpc("server/discover",{})).result;
  const init=await rpc("initialize",{protocolVersion:"2025-11-25"});
  assert.equal(init.result.instructions,instructions);
  const tool=(await rpc("tools/list",{})).result.tools.find(t=>t.name==="surprise_show");
  assert.ok(tool.description.includes(instructions));
  for(const phrase of ["是什么！","什么什么","在哪儿呀","不再问","晚点再看","只要文字提示","讨论送礼功能","不代拆"])
    assert.ok(instructions.includes(phrase),phrase);
  assert.match(tool.inputSchema.properties.invitation.description,/最初.*不要传用户的回应/);
  assert.doesNotMatch(JSON.stringify(tool.inputSchema),/"reply"|"history"/);
});
test("First message is plain text, acceptance brings back only the intended closed gift",async()=>{
  const due=now+90000,owner="plain",invitation="屋檐上落雪了！我还给你藏了份礼物，要看看吗？🎄";
  const first={slot:"snow-fir"},second={slot:"snow-star"};
  for(const [user,key,greeting] of [[owner,first,invitation],[owner,second,"我准备了一份礼物，想拆吗？"],["neighbor",second,invitation]]){
    await call("plan",{...key,date:"rehearsal",title:"冬日",recipient:"来客"},user);
    const work={...key,greeting,preset:"teal-coral",kind:"card",card:"secret-body"};
    for(const url of ["https://example.org","[拆开](/gift?id=7)","www.example.org"])
      assert.ok((await call("seal",{...work,greeting:greeting+url},user)).isError);
    assert.ok((await call("seal",work,user)).structuredContent.saved);
    const before=await show({invitation:greeting},user,due);
    assert.equal(before.isError,true);
    const sent=await call("send",key,user,due);
    assert.deepEqual(sent.structuredContent,{state:"released",newRelease:true,greeting,message:greeting});
    assert.doesNotMatch(JSON.stringify(sent),/https?:|\/gift\?|secret-body|snow-(fir|star)|"link"/);
  }
  for(const args of [{invitation:""},{invitation:"要！"},{invitation:"是什么！"},{invitation:"要不要现在拆开看看？"},
    {invitation,reply:"是什么！"},{invitation:invitation.slice(0,10)},
    {invitation:null},{invitation:[invitation]},{invitation,...second},{invitation,link:"bad"}])
    assert.ok((await show(args,owner,due)).isError);
  assert.ok((await show({invitation},"other",due)).isError);
  assert.ok((await show({invitation},owner,due-1)).isError);
  assert.equal((await show({invitation},"neighbor",due)).structuredContent.slot,second.slot);
  const shown=await show({invitation},owner,due+1);
  assert.equal(shown.structuredContent.slot,first.slot);
  assert.equal(shown._meta.cover,"paper");
  assert.ok(shown.structuredContent.link.startsWith(baseURL+"/gift?id="));
  assert.doesNotMatch(JSON.stringify(shown),/secret-body/);
  assert.equal((await call("status",first,owner,due+2)).structuredContent.opened,false);
  assert.deepEqual(await show({link:shown.structuredContent.link},owner,due+2),shown);
  assert.deepEqual(await show(first,owner,due+2),shown);
  const denied=await rpc("tools/call",{name:"surprise_unwrap",arguments:{invitation}},owner,due+3);
  assert.ok(denied.result.isError);
});
test("A previously sealed linked greeting gets a plain, resolvable invitation on release",async()=>{
  const owner="old-seal",key={slot:"old"},due=now+90000;
  await call("plan",{...key,date:"rehearsal",title:"冬日",recipient:"来客"},owner);
  await call("seal",{...key,greeting:"有礼物喔",preset:"teal-coral",kind:"card",card:"secret"},owner);
  store.prepare("UPDATE presents SET greeting=? WHERE owner=? AND slot=?").run("来拆吧 https://example.org",owner,key.slot);
  const sent=(await call("send",key,owner,due)).structuredContent;
  assert.doesNotMatch(JSON.stringify(sent),/https?:|\/gift\?|"link"/);
  assert.equal((await show({invitation:sent.message},owner,due)).structuredContent.slot,key.slot);
});
test("Duplicate invitation text cannot select a gift. An older exact link still works",async()=>{
  const owner="two-invitations",due=now+90000;
  const greeting="这份雪藏了好几天，想现在拆吗？";
  const invitations=[];
  for(const id of ["one","two"]){
    const plan=await call("plan",{slot:id,date:"rehearsal",title:"冬日",recipient:"来客"},owner);
    assert.ok(plan.structuredContent.craft.greeting);
    const work={slot:id,greeting,preset:"teal-coral",card:"private-card-"+id,
      ...(id==="one"?{kind:"card"}:{kind:"html",extra:"<main>private-art</main>"})};
    assert.ok((await call("seal",work,owner)).structuredContent.saved);
    const at=due+invitations.length;
    const sent=(await call("send",{slot:id},owner,at)).structuredContent;
    assert.equal(sent.message,greeting);
    assert.doesNotMatch(sent.message,/private-|surprise_show/);
    const link=baseURL+"/gift?id="+store.prepare("SELECT token FROM presents WHERE slot=? AND owner=?").get(id,owner).token;
    invitations.push({link});
    assert.equal((await call("send",{slot:id},owner,at)).structuredContent.message,undefined);
  }
  const ambiguous=await show({invitation:greeting},owner,due+2);
  assert.equal(ambiguous.isError,true);
  assert.match(ambiguous.structuredContent.error,/Multiple gifts/);
  assert.doesNotMatch(JSON.stringify(ambiguous),/\/gift\?|private-card-|private-art/);
  for(const i of [1,0,0]){
    const byLink=await show(invitations[i],owner,due+2);
    const id=i?"two":"one";
    assert.equal(byLink.structuredContent.slot,id);
    assert.equal(byLink._meta.cover,i?"packed":"paper");
    assert.deepEqual(byLink,await show({slot:id},owner,due+2));
    assert.doesNotMatch(JSON.stringify(byLink),/private-card-|private-art/);
    assert.equal((await call("status",{slot:id},owner,due+3)).structuredContent.opened,false);
  }
  const link=invitations[0].link;
  const unavailable=await show({link},"different-owner",due+3);
  assert.equal(unavailable.isError,true);
  assert.deepEqual(await show({link},owner,due-1),unavailable);
  assert.equal((await show({link},"",due+2)).isError,true);
  for(const args of [{},{slot:"two",link},{link,owner},{link:null},{link:[link]},{link:"one"},
      {link:link.replace(baseURL,"https://wrong.invalid")},{link:link.replace("https:","http:")},
      {link:link+"&id=extra"},{link:link+"#extra"},{link:link+"\n"},{link:link.replace("/gift?","/other?")}])
    assert.equal((await show(args,owner,due+3)).isError,true);
  for(const name of ["surprise_unwrap","surprise_send","surprise_status","surprise_cancel"]){
    const result=(await rpc("tools/call",{name,arguments:{link}},owner,due+5)).result;
    assert.equal(result.isError,true);
  }
  const clicked=await call("unwrap",{slot:"one"},owner,due+10);
  assert.equal(clicked._meta.parcel.card,"private-card-one");
  assert.equal((await show({link},owner,due+11)).structuredContent.slot,"one");
  assert.equal((await call("status",{slot:"two"},owner,due+11)).structuredContent.opened,false);
});
test("A gift link never bypasses release or cancellation and never falls back to another gift",async()=>{
  const owner="unreleased",id="waiting",due=now+90000;
  await call("plan",{slot:id,date:"rehearsal",title:"冬日",recipient:"来客"},owner);
  const token=store.prepare("SELECT token FROM presents WHERE owner=? AND slot=?").get(owner,id).token;
  const link=baseURL+"/gift?id="+token;
  const absent=await show({link:baseURL+"/gift?id=00000000-0000-4000-8000-000000000000"},owner,due);
  assert.equal(absent.isError,true);
  assert.deepEqual(await show({link},owner,due),absent);
  await call("seal",{slot:id,greeting:"想看看吗？",preset:"teal-coral",card:"秘密",kind:"card"},owner);
  assert.deepEqual(await show({link},owner,due),absent);
  await call("cancel",{slot:id},owner,due);
  assert.deepEqual(await show({link},owner,due+1),absent);
  assert.deepEqual(await show({invitation:"想看看吗？"},owner,due+1),absent);
});
test("Only released presents show, no model-facing body, opening happens on demand",async()=>{
  const plan=await call("plan",{date:"rehearsal",title:"雪夜",recipient:"来客"});
  assert.match(plan.structuredContent.craft.direction,/工具/);
  const work={card:"秘密的新年卡片",kind:"html",extra:"<main>秘密画面</main>",preset:"teal-coral",greeting:"来看场雪。"};
  assert.ok((await call("seal",{...work,illustration:{}})).isError);
  assert.ok((await call("seal",work)).structuredContent.saved);
  const due=now+90000;
  assert.equal((await call("show",{},"u",due)).isError,true);
  assert.equal((await call("unwrap",{},"u",due)).isError,true);
  const sent=await call("send",{},"u",due);
  for(const op of ["show","unwrap"]){
    assert.ok((await call(op,{},"stranger",due)).isError);
    assert.ok((await call(op,{},"u",due-1)).isError);
  }
  const shown=await call("show",{},"u",due);
  assert.equal(shown.resultType,"complete");
  assert.equal("cacheScope" in shown,false);
  assert.equal(sent.structuredContent.message,work.greeting);
  assert.equal(sent.structuredContent.link,undefined);
  assert.deepEqual(await show({invitation:work.greeting},"u",due),shown);
  assert.equal(shown._meta.cover,"packed");assert.doesNotMatch(JSON.stringify(shown),/秘密/);
  assert.equal((await call("status",{},"u",due)).structuredContent.opened,false);
  const opened=await call("unwrap",{},"u",due);
  assert.equal(opened._meta.parcel.card,work.card);
  assert.equal(opened._meta.parcel.content,work.extra);
  assert.doesNotMatch(JSON.stringify([opened.structuredContent,opened.content]),/秘密/);
  assert.equal((await call("status",{},"u",due)).structuredContent.opened,true);
  assert.equal((await call("send",{},"u",due)).structuredContent.newRelease,false);
});
test("Component ignores other frames, defers the call until click, and reads private metadata",async()=>{
  const out=[],parent={postMessage:m=>out.push(m)},box={},anchor={};let receive,click,preview;
  const ctx={window:box,parent,document:{querySelector:()=>anchor,body:{getBoundingClientRect:()=>({height:320})}},
    ResizeObserver:class{observe(){} disconnect(){}},URL,setTimeout,clearTimeout,addEventListener:(_,f)=>receive=f,removeEventListener(){},
    render:fn=>{click=fn;return {status:{},preview:r=>preview=r,clean(){}}}};
  runInNewContext("("+chatBridge.toString()+")('https://local.test',render)",ctx);
  const incoming=(m,source=parent)=>receive({origin:"https://chatgpt.com",source,data:{jsonrpc:"2.0",...m}});
  assert.equal(out[0].method,"ui/initialize");
  incoming({id:1,result:{protocolVersion:"2026-01-26"}});await new Promise(resolve=>setImmediate(resolve));
  const shown={method:"ui/notifications/tool-result",params:{structuredContent:{slot,preset:"cream",link:"https://local.test/gift?id=demo"},_meta:{cover:"mock"}}};
  incoming(shown,{});assert.equal(preview,undefined);
  incoming(shown);assert.equal(preview.structuredContent.giftId,slot);
  assert.equal(out.filter(m=>m.method==="tools/call").length,0);
  const p=click({giftId:slot});assert.equal(out.at(-1).params.name,"surprise_unwrap");
  incoming({id:out.at(-1).id,result:{_meta:{parcel:{id:slot,card:"hello"},art:{}}}});
  assert.equal((await p).card,"hello");incoming({method:"ui/resource-teardown",id:44});
});
test("Only temporary, bounded image files are embedded, with no cookies or redirects",async()=>{
  const file={file_id:"file-test",download_url:"https://files.oaiusercontent.com/test"};
  let count=0;
  const get=async(url,opts)=>{count++;assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");
    return new Response(Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0),{headers:{"content-type":"image/png"}})};
  await assert.rejects(embedImage({...file,download_url:"https://invalid.example/image"},get));assert.equal(count,0);
  await assert.rejects(embedImage(file,async()=>new Response("invalid")));
  await assert.rejects(embedImage(file,async()=>new Response("x",{headers:{"content-length":"2000000"}})));
  assert.match(await embedImage(file,get),/^data:image\/png;base64,/);
});
