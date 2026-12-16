// Portable production guidance is returned inside each preparation run.
export const craft={
  greeting:"用平时聊天的语气写一句只属于这次节日的邀请，让对方知道有礼物，可以现在看也可以晚点看。只写一句纯文字，别剧透、附链接、提编号、要求回复口令或反复套用同一句话。",
  direction:"先查看本次实际可用且已授权的创作工具，按需要用设计技能、绘图、图像生成、代码运行或预览。只把本轮为这件礼物创作的素材放进作品。缺少工具时自己画 SVG 或 Canvas，避免表情符号拼贴。不要自行购买服务、调其他模型或扩展权限。",
  card:"用自己的口吻写完整贺卡，节日和收礼人要具体。不要提测试、流程或虚构回忆。指定了 sender 就不要另写落款。",
  extra:"额外作品由你决定。重要节日可花心思做一件能反复玩的成品。让用户亲手做选择、看到成果，支持撤销或再来一次。不要只换几种颜色、点亮几颗星或重复套盒。",
  finish:"统一画风、光源、比例、材质，有前后景、细节和完成态。检查 320×480 到 440×720 的触屏、文本、操作反馈和作品本身是否能独立运行。HTML 仅允许单文件离线内容。",
  image:"可选。仅在本轮可以生成并传递图片文件时使用 illustration，把 {{illustration}} 放在 HTML 的一个图片地址处。无法传文件时直接原创内联 SVG 或 Canvas，不写临时路径或远程链接。"
};

export const imageParam={
  type:"object",additionalProperties:false,required:["file_id","download_url"],
  description:"Optional original image file generated for this gift only. Use it once in extra HTML as {{illustration}}. No external URLs, existing personal files or other people's images.",
  properties:{file_id:{type:"string"},download_url:{type:"string"},mime_type:{type:"string"},file_name:{type:"string"}}
};

// Accept a single short-lived, platform-provided file. Never persist the link or forward cookies.
export async function embedImage(file,download=fetch){
  if(!file||typeof file.file_id!=="string"||!file.file_id.trim()||typeof file.download_url!=="string")throw Error();
  const u=new URL(file.download_url);
  if(u.protocol!=="https:"||u.port||u.password||u.username||u.hash||
    !(u.hostname.endsWith(".oaiusercontent.com")||
      (u.hostname==="chatgpt.com"&&u.pathname==="/backend-api/estuary/content")))throw Error();
  const response=await download(u,{redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000)});
  const limit=1024*1024;
  if(!response.ok||Number(response.headers.get("content-length"))>limit||!response.body)throw Error();
  const reader=response.body.getReader(), bytes=new Uint8Array(limit);
  let n=0;
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      if(n+value.length>limit)throw Error();
      bytes.set(value,n);n+=value.length;
    }
  }finally{await reader.cancel().catch(()=>{})}
  const mime=response.headers.get("content-type")?.split(";")[0].toLowerCase();
  const starts=(offset,...signature)=>signature.every((v,i)=>bytes[offset+i]===v);
  if(n<12||!(mime==="image/png"&&starts(0,137,80,78,71,13,10,26,10)||
    mime==="image/jpeg"&&starts(0,255,216,255)||
    mime==="image/webp"&&starts(0,82,73,70,70)&&starts(8,87,69,66,80)))throw Error();
  let raw="";
  for(let i=0;i<n;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,Math.min(n,i+8192)));
  return "data:"+mime+";base64,"+btoa(raw);
}
