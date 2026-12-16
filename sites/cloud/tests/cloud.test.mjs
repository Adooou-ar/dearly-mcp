import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { handleMcp, handleStatus } from "../lib/note-box.mjs";
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(readFileSync(new URL("../drizzle/0000_lyrical_hitman.sql",import.meta.url),"utf8"));
const db = {prepare(query) {
  const s = sqlite.prepare(query);
  return {bind:(...a)=>({first:()=>s.get(...a),all:()=>({results:s.all(...a)})})};
}};
const now=1750000000000;
const headers = user=>({"content-type":"application/json",...(user?{"oai-authenticated-user-id":user}:{})});
const rpc=async (method,params,user,at=now) => (await handleMcp(new Request("https://site.test/mcp",{method:"POST",headers:headers(user),body:JSON.stringify({jsonrpc:"2.0",method,params,id:7})}),db,()=>at)).json();
async function call(name,args,user="one",seconds=0) {
  const {result}=await rpc("tools/call",{name,arguments:args},user,now+1000*seconds);
  const body=JSON.parse(result.content[0].text);
  assert.deepEqual(result.structuredContent,body);
  assert.equal(result.isError,!!body.error);
  return body;
}
const status=user=>handleStatus(new Request("https://site.test/api/status",{headers:headers(user)}),db,()=>now);
const seal="seal_test_note",open="open_test_note",key={slot:"test-01"},note={...key,message:"你好 🌙"};
test("Tool discovery, initialization, exact advertised capabilities",async()=>{
  assert.deepEqual((await rpc("server/discover")).result.supportedVersions,["2026-07-28"]);
  assert.equal((await rpc("initialize",{protocolVersion:"2025-06-18"})).result.protocolVersion,"2025-06-18");
  assert.deepEqual((await rpc("tools/list")).result.tools.map(t=>[t.name,t.annotations.readOnlyHint]),[["surprise_plan",false],["surprise_status",true],["surprise_seal",false],["surprise_send",false],["surprise_cancel",false],["surprise_show",true],["surprise_unwrap",false],[seal,false],[open,true]]);
  assert.equal((await rpc("tools/call",{name:"unknown"})).error.code,-32602);
});
test("Missing principals and forged dates or owners rejected",async()=>{
  assert.ok((await call(seal,note,"")).error);
  assert.ok((await call(open,key,"")).error);
  assert.equal((await status("")).status,401);
  for (const args of [{...note,owner:"one"},{...note,unlock:0},{...note,slot:"../"},{...note,message:""},{...note,message:"x".repeat(81)}]) assert.ok((await call(seal,args)).error);
});
test("No spoiler, survives separate calls, seals once and opens on time",async()=>{
  assert.equal((await call(open,key)).state,"empty");
  const first=await call(seal,note), repeat=await call(seal,{...note,message:"replace"},"one",40);
  assert.equal(first.saved,true);assert.equal(repeat.saved,false);
  assert.equal(first.receipt,repeat.receipt);assert.equal(first.unlockAt,repeat.unlockAt);
  const locked=await call(open,key,"one",59);
  assert.equal(locked.state,"sealed");assert.equal(locked.secondsRemaining,1);
  const full=await call(open,key,"one",60);
  assert.equal(full.state,"ready");assert.equal(full.message,note.message);
  assert.equal(createHash("sha256").update(full.code).digest("hex"),first.receipt);
  const history=await (await status("one")).json();
  assert.equal(history.notes[0].receipt,first.receipt);
  for (const value of [first, repeat, locked, history]) {
    assert.ok(!JSON.stringify(value).includes(full.code));
    assert.ok(!JSON.stringify(value).includes(full.message));
  }
  assert.deepEqual(await call(open,key,"one",90),full);
});
test("Same slot is isolated between accounts",async()=>{
  assert.equal((await call(open,key,"two",100)).state,"empty");
  assert.equal((await (await status("two")).json()).notes.length,0);
  assert.equal((await call(seal,note,"two")).saved,true);
  assert.notEqual((await call(open,key,"two",60)).code,(await call(open,key,"one",60)).code);
});
