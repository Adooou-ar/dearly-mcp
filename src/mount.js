// Browser adapter for sites without an MCP Apps renderer. Only accepts an
// already delivered message. Pass the static viewerSource(), never a gift, as template.
export function mountGift(container,{template,preview,readGift}){
  const doc=container.ownerDocument,win=doc.defaultView,frame=doc.createElement('iframe');
  const {giftId,collected,solo}=preview?.structuredContent||{};
  if(!giftId || collected!==true || !template || typeof readGift!=='function')
    throw Error('Expected a delivered gift, a viewer template and a read callback');
  if(!('sandbox' in frame) || !('srcdoc' in frame))throw Error('Embedded gifts unavailable');
  frame.setAttribute('sandbox','allow-scripts');
  frame.referrerPolicy='no-referrer';
  frame.title=solo?'节日贺卡':'节日礼盒';
  frame.style.cssText='display:block;width:100%;height:400px;border:0';
  let disposed=false,pinned,started=false,shown=false,reading=false;
  const send=payload=>{
    if(!disposed)frame.contentWindow?.postMessage({jsonrpc:'2.0',...payload},'*');
  };
  async function receive(event){
    if(disposed || !frame.contentWindow || event.source!==frame.contentWindow ||
       event.origin!=='null' || event.data?.jsonrpc!=='2.0')return;
    const {id,method,params}=event.data;
    if(win.Origin?.from){
      try{
        const origin=win.Origin.from(event);
        if(!origin.opaque || (pinned && !pinned.isSameOrigin(origin)))return;
        pinned=origin;
      }catch{return}
    }
    if(method==='ui/initialize' && !started){
      started=true;
      send({id,result:{protocolVersion:'2026-01-26',hostInfo:{name:'Dearly',version:'1'},hostCapabilities:{}}});
    }else if(method==='ui/notifications/initialized' && started && !shown){
      shown=true;
      send({method:'ui/notifications/tool-result',params:preview});
    }else if(method==='ui/notifications/size-changed' && shown){
      const height=params?.height;
      if(Number.isFinite(height) && height>0)frame.style.height=Math.min(1024,Math.ceil(height))+'px';
    }else if(method==='tools/call' && shown){
      // Never proxy general tools or accept a different message ID from the frame.
      if(reading || params?.name!=='collection_get' || params.arguments?.giftId!==giftId)
        return send({id,error:{code:-32602,message:'Unavailable'}});
      reading=true;
      try{
        const gift=await readGift(giftId);
        if(gift?.id!==giftId || typeof gift.card!=='string')throw Error('Wrong gift');
        const {id:key,kind,content,card,appearance}=gift;
        send({id,result:{content:[{type:'text',text:JSON.stringify({id:key,kind,content,card,appearance})}]}});
      }catch{send({id,error:{code:-32603,message:'Unavailable'}})}
      finally{reading=false}
    }
  }
  frame.srcdoc=template;
  win.addEventListener('message',receive);
  container.append(frame);
  return ()=>{
    disposed=true;
    win.removeEventListener('message',receive);
    frame.remove();
  };
}
