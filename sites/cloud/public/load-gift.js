'use strict';
const id=new URL(location.href).searchParams.get('id');
const api='/api/gift?id='+encodeURIComponent(id||'');
const parcel=parcelView(async ()=>{
  const res=await fetch(api,{method:'POST',headers:{'X-Open-Gift':'yes'},cache:'no-store'});
  if(!res.ok)throw Error('unavailable');
  return res.json();
});
async function display(){
  const res=await fetch(api,{cache:'no-store'});
  if(res.status===401){
    const a=document.createElement('a');
    a.href='/signin-with-chatgpt?return_to='+encodeURIComponent(location.pathname+location.search);
    a.target='_top';a.textContent='登录 ChatGPT 领取';
    parcel.status.replaceChildren(a);return;
  }
  if(!res.ok)throw Error('unavailable');
  const data=await res.json(),p=data.preset;
  const art={preset:p,cover:p+'-cover',paper:p+'-paper',bundle:'tissue',open:p+'-open',
    ...(p==='cream'?{steps:'cream-steps'}:{motion:'hinge'})};
  document.querySelector('header small').textContent='✦  '+data.title+'  ✦';
  document.querySelector('header h1').textContent=data.greeting;
  parcel.preview({content:[{type:'image',mimeType:'image/png',data:p}],structuredContent:{giftId:id,solo:data.solo},_meta:{'surprise/packaging':art}});
}
display().catch(()=>parcel.status.textContent='暂时打不开这份礼物。请用收礼的账号查看收件箱。');
