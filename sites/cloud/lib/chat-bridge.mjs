// This function runs only in the host's sandboxed component. No network or cookies.
export function chatBridge(origin,render){
  const pending=new Map(),fallback=document.querySelector("footer a");
  let counter=0,target,ready=false,active,shown;
  function post(msg){parent.postMessage({jsonrpc:"2.0",...msg},target||"*")}
  function request(method,params){
    return new Promise((resolve,reject)=>{
      const id=++counter;
      const timer=setTimeout(()=>{pending.delete(id);reject(Error("timeout"))},16000);
      pending.set(id,{resolve,reject,timer});
      post({id,method,params});
    });
  }
  const viewer=render(async ({giftId})=>{
    const r=await request("tools/call",{name:"surprise_unwrap",arguments:{slot:giftId}});
    if(r?.isError||r?._meta?.parcel?.id!==giftId||active!==giftId)throw Error("Unavailable");
    Object.assign(window.parcelImages,r._meta.art);
    return r._meta.parcel;
  });
  function preview(data,meta){
    if(!data?.slot||active===data.slot||!data?.link)return;
    let url;
    try{url=new URL(data.link)}catch{return}
    if(url.origin!==origin||url.pathname!=="/gift"||url.username||url.password)return;
    fallback.href=url.href;
    fallback.hidden=false;
    if(!meta?.cover){
      viewer.status.textContent="请用下方的链接拆礼物。";
      return;
    }
    if(active)return;
    active=data.slot;
    const p=data.preset;
    window.parcelImages={lid:meta.cover};
    viewer.preview({content:[{type:"image",mimeType:"image/png",data:p}],
      structuredContent:{giftId:data.slot,solo:data.solo===true},
      _meta:{"surprise/packaging":{preset:p,cover:p+"-cover",paper:p+"-paper",bundle:"tissue",open:p+"-open",motion:"hinge"}}});
  }
  function resize(){
    const height=Math.ceil(document.body.getBoundingClientRect().height);
    if(ready&&height>0&&height!==shown){
      shown=height;post({method:"ui/notifications/size-changed",params:{height}});
    }
  }
  const observer=new ResizeObserver(resize);
  function receive(ev){
    if(ev.source!==parent||ev.data?.jsonrpc!=="2.0")return;
    const m=ev.data;
    if(!target){
      if(m.id!==1||!m.result?.protocolVersion||!pending.has(1))return;
      target=ev.origin==="null"?"*":ev.origin;
    }
    if(target!=="*"&&target!==ev.origin)return;
    if(!m.method&&pending.has(m.id)){
      const job=pending.get(m.id);pending.delete(m.id);clearTimeout(job.timer);
      m.error?job.reject(Error("call failed")):job.resolve(m.result);
    }else if(m.method==="ui/notifications/tool-result"){
      preview(m.params?.structuredContent,m.params?._meta);
    }else if(m.method==="ui/resource-teardown"){
      observer.disconnect();viewer.clean();active=undefined;window.parcelImages={};
      for(const job of pending.values()){clearTimeout(job.timer);job.reject(Error("closed"))}
      pending.clear();removeEventListener("message",receive);
      post({id:m.id,result:{}});
    }
  }
  if(parent===window)return;
  addEventListener("message",receive);
  viewer.status.textContent="正在取出礼物…";
  request("ui/initialize",{appInfo:{name:"surprise-parcel",version:"1.0.0"},appCapabilities:{},protocolVersion:"2026-01-26"})
    .then(()=>{
      ready=true;post({method:"ui/notifications/initialized",params:{}});
      observer.observe(document.body);resize();
      preview(window.openai?.toolOutput,window.openai?.toolResponseMetadata);
    }).catch(()=>{viewer.status.textContent="请从消息里的备用链接拆礼物。"});
}
