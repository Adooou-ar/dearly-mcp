import {baseURL} from "./site-base.mjs";
import {documentHtml} from "./gift-view.mjs";

const uri = "ui://surprise-box/parcel-1.html";
export const parcelResource = {
  uri, name:"surprise-parcel", title:"悄悄准备的礼物", mimeType:"text/html;profile=mcp-app"
};
const inputSchema = {
  type:"object", additionalProperties:false, required:["slot"],
  properties:{slot:{type:"string",pattern:"^[a-z0-9][a-z0-9-]{0,31}$",description:"Original occasion key."}}
};
export const presentationTools = [
  {
    name:"surprise_show",title:"在聊天里展示礼物",
    description:"Show a closed, already released gift in this conversation. Call once after a NEW surprise_send or on explicit request to show a past gift. Keep the private link as fallback. Never calls send, opens the gift or exposes its contents.",
    inputSchema,annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    _meta:{ui:{resourceUri:uri,visibility:["model","app"]},"openai/outputTemplate":uri,
      "openai/toolInvocation/invoking":"正在取出礼物","openai/toolInvocation/invoked":"礼物已送到"}
  },
  {
    name:"surprise_unwrap",title:"亲手拆开礼物",
    description:"Widget only. Retrieve a released gift on the recipient's click. Never invoke as the model.",
    inputSchema,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
    _meta:{ui:{visibility:["app"]},"openai/visibility":"private","openai/widgetAccessible":true}
  }
];
export function parcelTemplate(media) {
  // The same immutable resource is shared by everyone. No user data in the template.
  const html=documentHtml.replace(/<link rel="icon"[^>]*>/,"")
    .replace(/<header>.*?<\/header>/,"")
    .replace(/<footer>.*?<\/footer>/,'<footer><a hidden rel="noreferrer noopener" target="_blank">在私人收件箱里打开</a></footer>')
    .replace(/<link rel="stylesheet" href="\/reader.css">[\s\S]*?<\/body>/,()=>'<style>'+media.css+'</style><script>'+media.js+'\nchatBridge('+JSON.stringify(baseURL)+',parcelView);<'+'/script></body>');
  const csp={connectDomains:[],resourceDomains:[],frameDomains:[baseURL]};
  return {uri,mimeType:parcelResource.mimeType,text:html,_meta:{
    ui:{prefersBorder:false,csp},
    "openai/widgetDescription":"An unopened card or gift box. Let the recipient open it.",
    "openai/widgetCSP":{connect_domains:[],resource_domains:[],frame_domains:[baseURL]}
  }};
}
export async function present(db,owner,name,slot,now,media) {
  const gate=" WHERE owner=? AND slot=? AND state='released' AND unlock<=?";
  const key=[owner,slot,now];
  const row=await db.prepare("SELECT token,preset,kind FROM presents"+gate).bind(...key).first();
  if(!row)return null;
  const p=row.preset,solo=row.kind==="card";
  if(name==="surprise_show"){
    return {data:{slot,solo,preset:p,link:baseURL+"/gift?id="+row.token},
      meta:{cover:media.art[solo?p+"-cover.webp":p+".png"]}};
  }
  // A reported opening and the private payload always refer to the same released row.
  const body=await db.prepare("UPDATE presents SET opened=COALESCE(opened,?)"+gate+
    " RETURNING kind,card,extra").bind(now,...key).first();
  if(!body)return null;
  const art={};
  for(const asset of [p+"-paper",p+"-cover",...(solo?[]:[p+"-open","tissue"])])
    art[asset]=media.art[asset+".webp"];
  return {data:{slot,opened:true},meta:{art,parcel:{id:slot,card:body.card,kind:body.kind,content:body.extra}}};
}
