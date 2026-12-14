import { readFileSync } from 'node:fs';
import { appearancePresets } from './appearance.js';
import { z } from 'zod';

export const widgetUri='ui://surprise-box/gift-v6.html';
export const widgetType='text/html;profile=mcp-app';
export const giftQuery=z.object({collectionId:z.string().uuid().optional()}).strict();

const presetOf=appearance=>appearancePresets.includes(appearance?.preset)?appearance.preset:'cream';
const cache=new Map();
function artFile(name) {
  if(!cache.has(name)) cache.set(name,readFileSync(new URL('./art/'+name+'.webp',import.meta.url)).toString('base64'));
  return cache.get(name);
}

// Only send static art for this preset. Never include the user's card text,
// personalized stationery or work in the closed-box metadata.
function packaging(appearance) {
  const id=presetOf(appearance);
  return {preset:id,open:artFile(id+'-open'),cover:artFile(id+'-cover'),
    paper:artFile(id+'-paper'),bundle:artFile('tissue'),
    ...(id!=='cream' && !appearance?.custom?.boxClosed ? {motion:'hinge'} : {}),
    ...(id==='cream' && !appearance?.custom?.boxClosed ? {steps:artFile('cream-steps')} : {})};
}

export function boxCover(appearance) {
  const preset=presetOf(appearance);
  const data=appearance?.custom?.boxClosed?.dataUrl?.split(',')[1]
    ?? readFileSync(new URL('./art/'+preset+'.png',import.meta.url)).toString('base64');
  return {type:'image',mimeType:'image/png',data};
}

// Presenting the wrapping does not start a claim or mark anything as read.
// Do not put the card, event, workshop output, or a receipt token into the cover.
export function present(box,input={}) {
  const {collectionId}=giftQuery.parse(input);
  return box.transaction(()=>{
    let id=collectionId,appearance;
    if(collectionId) {
      const saved=box.db.prepare('SELECT delivered FROM gifts WHERE id=?').get(id);
      if(!saved?.delivered) throw new Error('Delivered gift not found');
      const art=box.db.prepare('SELECT delivered_value AS value FROM gift_appearances WHERE gift_id=?').get(id);
      if(art?.value) appearance=JSON.parse(art.value);
    } else {
      const gift=box.due().find(g=>!g.lease || g.lease<=+box.clock());
      if(!gift) return {content:[{type:'text',text:'现在没有可以拆的新礼物。'}]};
      id=gift.id;
      const art=box.db.prepare('SELECT claimed_value,value FROM gift_appearances WHERE gift_id=?').get(id);
      if(art) {
        appearance=JSON.parse(art.claimed_value || art.value);
        if(!art.claimed_value && !box.settings().allowCustomAppearance) appearance={preset:appearance.preset};
      }
    }
    return {
      content:[{type:'text',text:collectionId?'这是你收藏的礼物。':'有个小惊喜等你拆。'},boxCover(appearance)],
      structuredContent:{giftId:id,collected:!!collectionId},
      _meta:{'surprise/packaging':packaging(appearance)}
    };
  });
}

export function registerPresentation(server,box) {
  server.registerResource('surprise-gift',widgetUri,{mimeType:widgetType},async()=>({
    contents:[{uri:widgetUri,mimeType:widgetType,text:readFileSync(new URL('./gift.html',import.meta.url),'utf8'),
      _meta:{ui:{csp:{connectDomains:[],resourceDomains:[]},prefersBorder:false}}}]
  }));
  server.registerTool('gift_present',{
    description:'在聊天中展示一份已到期礼物的封面。不要代拆或剧透。没有点开功能时，等用户要拆再把返回的 giftId 传给 delivery_claim。仅按要求翻看收藏时传 collectionId，重读用 collection_get。不会启动领取或确认送达。',
    inputSchema:giftQuery,annotations:{readOnlyHint:true,openWorldHint:false},
    _meta:{ui:{resourceUri:widgetUri}}
  },async input=>{
    try { return present(box,input); }
    catch(error) {return {isError:true,content:[{type:'text',text:error.message}]};}
  });
}
