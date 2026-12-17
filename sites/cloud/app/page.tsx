"use client";
import {useEffect,useState} from "react";
type Note={slot:string; unlockAt:string; createdAt:string; receipt:string};
const fmt=new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
function time(t:string){return fmt.format(new Date(t))}
export default function Home(){
 const [gifts,setGifts]=useState<{id:string;title:string;opened:boolean;preset:string;solo:boolean;released:number}[]>([]);
 const [testing,setTesting]=useState(false);
 const [list,setList]=useState<Note[]>([]), [index,setIndex]=useState(""), [now,setNow]=useState(0);
 const [problem,setProblem]=useState(""),[copied,setCopied]=useState(""),[text,setText]=useState("");
 useEffect(()=>{
   let alive=true, busy=false, delta=0;
   const poll=async()=>{
     if(document.hidden||busy)return;
     busy=true;
     try{
       const [res,inbox]=await Promise.all([testing?fetch("/api/status",{cache:"no-store"}):null,fetch("/api/gift",{cache:"no-store"})]);
       if(!alive)return;
       if(inbox.status===401||res?.status===401){setProblem("login");setGifts([]);return}
       if(!inbox.ok)throw Error();
       const mail=await inbox.json() as {gifts:typeof gifts};
       if(!alive)return;
       setGifts(mail.gifts);
       if(!res){setNow(Date.now());setProblem("");return}
       if(!res.ok)throw Error();
       const body=await res.json() as {serverNow:number; notes:Note[]};
       if(!alive)return;
       delta=body.serverNow-Date.now();setNow(body.serverNow);setList(body.notes);setProblem("");
     }catch{if(alive)setProblem("retry")}finally{busy=false}
   };
   poll();const refresh=setInterval(poll,testing?9000:60000), tick=testing?setInterval(()=>setNow(n=>n?Date.now()+delta:0),1000):undefined;
   document.addEventListener("visibilitychange",poll);
   return ()=>{alive=false;clearInterval(refresh);clearInterval(tick);document.removeEventListener("visibilitychange",poll)};
 },[testing]);
 const n=list.find(x=>x.slot===index)??list[0];
 const left=n?Math.max(0,Math.ceil((Date.parse(n.unlockAt)-now)/1000)):0;
 const title=problem==="login"?"请先登录":problem?"暂时连不上 Dearly":!now?"正在查看回执":!n?"等一张纸条":left?"纸条已封好":"可以拆信了";
 async function copy(value:string,label:string){
   try{await navigator.clipboard.writeText(value);setCopied(label);setText("");setTimeout(()=>setCopied(""),2200)}
   catch{setText(value)}
 }
 function save(){
   const key="note-"+crypto.randomUUID().slice(0,8);
   copy("只用「Dearly · 节日惊喜」插件的 seal_test_note 存一张测试纸条，slot 为 "+key+"，message 写一句简短的问候。只告诉我编号和开启时间，找不到工具就说明，不要用其他方式代替。","save");
 }
 function read(){copy("请只用「Dearly · 节日惊喜」插件的 open_test_note，slot 为 "+n.slot+"。返回纸条原文、随机码和回执校验结果。未到时间或找不到工具就说明，不要猜。","open")}
 return <main>
   <div className="brand"><i/><img src="/dearly.svg" width="74" height="60" alt="Dearly"/><i/></div>
   {!problem&&!testing?<><h1 className="shelf" lang="en">Dearly Collection</h1>
    <p className="tagline" lang="en">Something lovely is in the making.</p>
    {gifts.length>0?<nav className="mail" aria-label="已经送到的礼物">{gifts.map(g=>
      <a href={"/gift?id="+g.id} key={g.id}>
        <img src={"/art/"+g.preset+(g.solo?"-cover.webp":".png")} alt="" loading="lazy"/>
        <span><strong>{g.title}</strong><small>{new Date(g.released+28800000).toISOString().slice(0,16).replace("T"," · ")}</small></span>
        <em>{g.opened?"再看一次":"拆开"}</em>
      </a>)}</nav>:<><img className="art" src="/letter.svg" alt="" width={360} height={224}/><p>{now?"收到的第一份礼物，会收藏在这里。":"正在打开收件箱…"}</p></>}
    <footer>仅自己可见 · 北京时间</footer>
    <button className="diagnostics" onClick={()=>setTesting(true)}>测试纸条连接</button>
   </>:<>
   {testing&&<button className="more" onClick={()=>setTesting(false)}>回到礼物收藏室</button>}
   <img className="art" src="/letter.svg" alt="" width={360} height={224}/>
   <h1 aria-live="polite">{title}</h1>
   {problem==="login"?<><p>登录 ChatGPT 后查看自己的收件箱。</p><a className="cta" href="/signin-with-chatgpt?return_to=/" target="_top">登录 ChatGPT</a></>:problem?<p>稍等几秒，连接恢复后会自动刷新。</p>:now?
     <>
       {n?<><p>{left?"距离拆信还有 "+left+" 秒":"回到 ChatGPT，让它读出纸条和随机码。"}</p>
         <section>
          <div className="rule"><span>纸条编号</span>{list.length>1?<select aria-label="选择纸条" value={n.slot} onChange={e=>{setIndex(e.target.value);setText("")}}>{list.map(x=><option key={x.slot}>{x.slot}</option>)}</select>:<b>{n.slot}</b>}</div>
          <div><span>存入时间</span><b>{time(n.createdAt)}</b></div><div><span>开启时间</span><b>{time(n.unlockAt)}</b></div>
          <details><summary>查看完整回执</summary><code>{n.receipt}</code></details>
         </section></>:<p>让 ChatGPT 寄一张小纸条给你。<br/>封好一分钟后，就能在聊天里拆开。</p>}
       <button className="cta" onClick={n?read:save}>{copied?"已复制，去聊天里粘贴":n?"复制拆信指令":"复制寄信指令"}</button>
       {n&&<button className="more" onClick={save}>再寄一张</button>}
       {text&&<textarea aria-label="可手动复制的指令" readOnly value={text} onFocus={e=>e.target.select()}/>}
       <footer>{n?"北京时间 · 仅显示最近八张回执":"私人收件箱 · 此页只显示回执"}</footer>
     </>:<p>正在连接你的私人收件箱…</p>}
   </>}
 </main>
}
