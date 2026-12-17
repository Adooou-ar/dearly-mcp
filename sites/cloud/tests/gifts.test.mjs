import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {handleMcp} from "../lib/note-box.mjs";
import {giftPage} from "../lib/gifts.mjs";
import {documentHtml} from "../lib/gift-view.mjs";
const sqlite=new DatabaseSync(":memory:");
const dir=new URL("../drizzle/",import.meta.url);
for (const f of readdirSync(dir).filter(f=>f.endsWith(".sql")).sort())sqlite.exec(readFileSync(new URL(f,dir),"utf8"));
const db={prepare(q){const s=sqlite.prepare(q);return {bind:(...a)=>({first:()=>s.get(...a),all:()=>({results:s.all(...a)})})}}};
const headers={"content-type":"application/json","oai-authenticated-user-id":"user"};
const now=Date.parse("2026-12-16T16:30Z");
const day=86400000;
const plan={title:"冬日",date:"2026-12-21",recipient:"读者",sender:"落款"};
const card={greeting:"一张问候。",kind:"card",preset:"cream",card:"读者，展信安。"};
async function call(op,slot,args={},at=now,owner="user"){
 const request=new Request("https://site.test/mcp",{method:"POST",headers:{...headers,"oai-authenticated-user-id":owner},body:JSON.stringify({jsonrpc:"2.0",id:"x",method:"tools/call",params:{name:"surprise_"+op,arguments:{slot,...args}}})});
 const {result}=await (await handleMcp(request,db,()=>at)).json();
 assert.deepEqual(result.structuredContent,JSON.parse(result.content[0].text));
 return result.structuredContent;
}
const get=(id,open=false,user="user",at=now+6*day)=>giftPage(new Request("https://site.test/api/gift"+(id?"?id="+id:""),{method:open?"POST":"GET",headers:{...headers,"oai-authenticated-user-id":user,"x-open-gift":"yes"}}),db,()=>at);
test("Shanghai date boundaries, skip newly added today except explicit opt in",async()=>{
 const a=await call("plan","today",{...plan,date:"2026-12-17"});
 assert.equal(a.date,"2027-12-17");
 const b=await call("plan","urgent",{...plan,date:"2026-12-17",includeToday:true});
 assert.equal(b.date,"2026-12-17");assert.equal(b.canPrepare,true);
 assert.ok((await call("plan","err",{...plan,date:"2027-02-29"})).error);
 assert.ok((await call("plan","err",{...plan,days:-1})).error);
 assert.equal((await call("plan","leap",{...plan,date:"2028-02-29"},Date.parse("2028-02-29T00:01Z"))).date,"2032-02-29");
});
test("Preparation gate, delayed delivery, no early disclosure, retries, signatures",async()=>{
 const slot="winter";
 const p=await call("plan",slot,plan);
 assert.equal(p.prepareAt,"2026-12-17T16:00:00.000Z");
 assert.equal(p.deliverAt,"2026-12-20T16:00:00.000Z");
 const due=Date.parse(p.deliverAt);
 assert.equal((await call("seal",slot,card,due-3*day-1)).saved,false);
 const s=await call("seal",slot,card,due-3*day);
 assert.ok(s.saved);assert.ok(!JSON.stringify(s).includes(card.card));
 assert.equal((await call("seal",slot,{...card,card:"other"},due)).saved,false);
 assert.equal((await call("send",slot,{},due-1)).link,undefined);
 assert.equal((await call("status",slot,{},due)).card,undefined);
 const secret=sqlite.prepare("SELECT token FROM presents WHERE slot=?").get(slot).token;
 assert.equal((await get(secret,true)).status,404);
 const both=await Promise.all([call("send",slot,{},due),call("send",slot,{},due)]);
 assert.equal(both.filter(x=>x.newRelease).length,1);
 assert.equal(both.find(x=>x.newRelease).message,card.greeting);
 assert.equal(both.find(x=>!x.newRelease).message,undefined);
 assert.ok(both.every(x=>!("link" in x)));
 assert.ok(!JSON.stringify(both).includes(secret));
 assert.ok(!JSON.stringify(both).includes(card.card));
 const id=secret;
 assert.equal((await get(id,true,"user",due-1)).status,404);
 assert.equal((await get(id,true,"other")).status,404);
 assert.equal((await get(id,false,"")).status,401);
 const cover=await (await get(id)).json();
 assert.equal(cover.solo,true);assert.equal(cover.card,undefined);
 assert.equal((await call("status",slot)).opened,false);
 const first=await (await get(id,true)).json();
 assert.equal(first.card,card.card+"\n\n落款");
 assert.deepEqual(await (await get(id,true)).json(),first);
 assert.equal((await call("status",slot)).opened,true);
 assert.equal((await call("cancel",slot)).changed,false);
 assert.deepEqual((await (await get(null,false,"other")).json()).gifts,[]);
});
test("Cancelled gift remains saved and is never released",async()=>{
 await call("plan","hold",plan);
 assert.ok((await call("seal","hold",card,now+day)).saved);
 assert.equal((await call("cancel","hold")).changed,true);
 assert.equal((await call("send","hold",{},now+5*day)).link,undefined);
 assert.equal((await call("plan","hold",plan)).created,false);
 const row=sqlite.prepare("SELECT token,card FROM presents WHERE slot=?").get("hold");
 assert.ok(row.card);assert.equal((await get(row.token,true)).status,404);
});
test("Rehearsal isolates users, supports offline HTML, unlocks only after 90s",async()=>{
 const slot="rehearsal";
 await call("plan",slot,{...plan,date:"rehearsal"});
 assert.equal((await call("status",slot,{},now,"other")).state,"absent");
 const extras={...card,kind:"html",extra:"<main>冬日</main>"};
 assert.ok((await call("seal",slot,{...extras,extra:"<html><iframe></iframe></html>"})).error);
 assert.ok((await call("seal",slot,{...extras,unlock:now})).error);
 assert.ok((await call("seal",slot,extras)).saved);
 assert.equal((await call("send",slot,{},now+89999)).newRelease,false);
 const ack=await call("send",slot,{},now+90000);
 assert.equal(ack.newRelease,true);
 assert.equal(ack.message,card.greeting);
 assert.equal(ack.link,undefined);
 const id=sqlite.prepare("SELECT token FROM presents WHERE slot=?").get(slot).token;
 assert.equal((await (await get(id)).json()).solo,false);
 assert.equal((await (await get(id,true)).json()).content,extras.extra);
 assert.match(documentHtml,/sandbox="allow-scripts"/);
 assert.doesNotMatch(documentHtml,/allow-same-origin/);
});
test("No past-year surprise, cannot postpone a saved gift via a new plan",async()=>{
 await call("plan","late",plan);await call("seal","late",card,now+day);
 assert.equal((await call("plan","late",{...plan,date:"2027-05-01"})).date,plan.date);
 assert.equal((await call("send","late",{},Date.parse("2026-12-31T16:00Z"))).newRelease,false);
});
test("A rehearsal that fires before sealing stays quiet, then publishes only once after unlock",async()=>{
 const slot="quiet-winter",silent={newRelease:false},wait={...silent,retry:true};
 assert.deepEqual(await call("send",slot),silent);
 const p=await call("plan",slot,{...plan,date:"rehearsal"});
 assert.equal(p.deliveryTask,null);
 assert.deepEqual(await call("send",slot),wait);
 const waiting=await call("status",slot);
 assert.equal(waiting.state,"planned");
 assert.equal(waiting.deliveryTask,null);
 const sealed=await call("seal",slot,card,now+123);
 const due=Date.parse(sealed.deliverAt),suggested=Date.parse(sealed.deliveryTask.suggestedAt);
 assert.equal(due,now+123+90000);
 assert.ok(suggested-300000>=due && suggested-300000<due+1000);
 assert.match(sealed.deliveryTask.prompt,/quiet-winter/);
 assert.match(sealed.deliveryTask.prompt,/newRelease=true/);
 assert.match(sealed.deliveryTask.prompt,/静默/);
 assert.ok(!sealed.deliveryTask.prompt.includes(card.greeting));
 assert.deepEqual(await call("send",slot,{},due-1),wait);
 assert.deepEqual((await call("status",slot,{},due-1)).deliveryTask,sealed.deliveryTask);
 assert.equal((await call("send",slot,{},suggested-300000)).message,card.greeting);
 assert.deepEqual(await call("send",slot,{},suggested),silent);
 assert.equal((await call("status",slot,{},suggested)).deliveryTask,null);
});
test("Future calendar gifts retain their actual midnight boundary and cancellation stays quiet",async()=>{
 const slot="quiet-formal",p=await call("plan",slot,plan);
 assert.equal(p.deliverAt,"2026-12-20T16:00:00.000Z");
 assert.equal(p.deliveryTask.suggestedAt,"2026-12-20T16:05:00.000Z");
 const due=Date.parse(p.deliverAt);
 assert.deepEqual(await call("send",slot,{},due),{newRelease:false,retry:true});
 assert.equal((await call("status",slot,{},due)).deliveryTask,null);
 const sealed=await call("seal",slot,card,due);
 assert.equal(sealed.deliverAt,p.deliverAt);
 assert.equal((await call("status",slot,{},due)).canSend,true);
 await call("cancel",slot,{},due);
 assert.deepEqual(await call("send",slot,{},due+300000),{newRelease:false});
 const status=await call("status",slot,{},due+300000);
 assert.equal(status.state,"cancelled");
 assert.equal(status.deliveryTask,null);
 const sameDay=await call("plan","day-zero",{...plan,days:0});
 assert.equal(sameDay.deliveryTask,null);
});

// Read the actual Site task payload. No retry may depend on a previous run
// having access to a scheduling tool or carrying anything in memory.
function runs(task){
 assert.equal(task.timezone,"Asia/Shanghai");
 const match=/^BEGIN:VEVENT\nDTSTART;TZID=Asia\/Shanghai:(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)\nRRULE:FREQ=HOURLY;COUNT=([123])\nEND:VEVENT$/.exec(task.schedule);
 assert.ok(match,task.schedule);
 const [,y,m,d,h,min,s,count]=match;
 const first=Date.parse(y+"-"+m+"-"+d+"T"+h+":"+min+":"+s+"+08:00");
 assert.equal(new Date(first).toISOString(),task.suggestedAt);
 return Array.from({length:Number(count)},(_,i)=>first+i*3600000);
}
test("An early wake ends silently, the same schedule retries and further wakes cannot resend",async()=>{
 const slot="early-once",p=await call("plan",slot,{...plan,title:"Private title",recipient:"Private name"});
 const task=p.deliveryTask, times=runs(task), due=Date.parse(p.deliverAt);
 assert.deepEqual(times.map(t=>(t-due)/60000),[5,65,125]);
 assert.doesNotMatch(JSON.stringify(task),/Private|落款/);
 assert.match(task.prompt,/retry=true/);
 assert.match(task.prompt,/不要另约/);
 assert.deepEqual((await call("seal",slot,card,due-day)).deliveryTask,task);
 // Simulate a start earlier even than the five-minute margin.
 assert.deepEqual(await call("send",slot,{},times[0]-301000),{newRelease:false,retry:true});
 assert.equal((await call("status",slot,{},due-1)).state,"sealed");
 const result=await call("send",slot,{},times[1]);
 assert.equal(result.message,card.greeting);
 assert.equal(result.retry,undefined);
 assert.deepEqual(await call("send",slot,{},times[2]),{newRelease:false});
 assert.equal((await call("status",slot,{},times[2])).deliveryTask,null);
 assert.equal(sqlite.prepare("SELECT released FROM presents WHERE slot=?").get(slot).released,times[1]);
});
test("Default preparation survives an early wake without scheduling a second creation",async()=>{
 const slot="prep-clock",p=await call("plan",slot,plan);
 const at=Date.parse(p.suggestedPrepareAt)-300000;
 assert.equal(at,Date.parse(p.prepareAt));
 assert.equal((await call("status",slot,{},at-1)).canPrepare,false);
 const started=await call("status",slot,{},at);
 assert.ok(started.canPrepare);
 assert.equal(started.suggestedPrepareAt,null);
 assert.ok((await call("seal",slot,card,at)).saved);
 assert.equal((await call("status",slot,{},at+1)).suggestedPrepareAt,null);
});
test("Late preparation still reaches the last reserved run without creating more retries",async()=>{
 const slot="late-seal",p=await call("plan",slot,plan),times=runs(p.deliveryTask);
 for(const at of times.slice(0,2)){
   assert.deepEqual(await call("send",slot,{},at),{newRelease:false,retry:true});
 }
 const sealed=await call("seal",slot,card,times[1]+90000);
 assert.equal(sealed.saved,true);
 assert.deepEqual(runs(sealed.deliveryTask),[times[2]]);
 assert.deepEqual(runs((await call("status",slot,{},times[2]-1)).deliveryTask),[times[2]]);
 const race=await Promise.all([1,2].map(()=>call("send",slot,{},times[2])));
 assert.deepEqual(race.map(r=>r.message).filter(Boolean),[card.greeting]);
 assert.equal((await call("plan",slot,plan,times[2]+1)).deliveryTask,null);
});
test("Cancelling between runs keeps the card but makes all reserved deliveries silent",async()=>{
 const slot="cancel-wait",times=runs((await call("plan",slot,plan)).deliveryTask);
 assert.equal((await call("send",slot,{},times[0])).retry,true);
 await call("seal",slot,card,times[0]+100);
 await call("cancel",slot,{},times[0]+200);
 for(const at of times.slice(1)){
   assert.deepEqual(await call("send",slot,{},at),{newRelease:false});
   assert.deepEqual(await call("send",slot,{},at,"other"),{newRelease:false});
 }
 const row=sqlite.prepare("SELECT state,card,released,token FROM presents WHERE slot=?").get(slot);
 assert.equal(row.state,"cancelled");assert.ok(row.card);assert.equal(row.released,null);
 assert.equal((await get(row.token,true)).status,404);
});
test("An exhausted schedule stays exhausted after late sealing or repeated status checks",async()=>{
 const slot="bounded",times=runs((await call("plan",slot,plan)).deliveryTask);
 assert.equal(times.length,3);
 for(const at of times)assert.equal((await call("send",slot,{},at)).message,undefined);
 const late=times.at(-1)+60000;
 assert.equal((await call("seal",slot,card,late)).deliveryTask,null);
 assert.equal((await call("status",slot,{},late+1000)).deliveryTask,null);
 assert.equal((await call("plan",slot,plan,late+2000)).deliveryTask,null);
 assert.equal((await call("status",slot,{},late+3000)).state,"sealed");
});
test("Rehearsal and zero-day tasks start after sealing and do not roll over the calendar year",async()=>{
 for(const [slot,date,delay] of [["trial-clock","rehearsal",90000],["zero-clock","2026-12-17",0]]){
   const p=await call("plan",slot,{...plan,date,days:0,includeToday:true});
   assert.equal(p.deliveryTask,null);
   const at=now+5*3600000;
   const sealed=await call("seal",slot,card,at);
   const times=runs(sealed.deliveryTask);
   assert.equal(times[0],at+delay+300000);
   assert.deepEqual(runs((await call("status",slot,{},times[0]+1)).deliveryTask),times.slice(1));
   assert.equal((await call("send",slot,{},times[0])).message,card.greeting);
   for(const t of times.slice(1))assert.deepEqual(await call("send",slot,{},t),{newRelease:false});
 }
 const at=Date.parse("2026-12-31T22:30:00+08:00"),slot="year-end";
 await call("plan",slot,{...plan,date:"2026-12-31",includeToday:true},at);
 const sealed=await call("seal",slot,card,at);
 assert.deepEqual(runs(sealed.deliveryTask),[at+300000,at+3900000]);
 assert.deepEqual(await call("send",slot,{},at+7500000),{newRelease:false});
});
