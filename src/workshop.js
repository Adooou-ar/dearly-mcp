import { checkRevision } from './remake.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { schemas } from './core.js';
import { readWorkspaceFile, exportWorkspaceFile } from './files.js';
import { appearancePresets } from './appearance.js';
import { giftLayouts } from './layout.js';

const key = {preparationKey:schemas.plan_save.shape.preparationKey,eventId: schemas.plan_save.shape.eventId, date: schemas.plan_save.shape.date};
const words = z.string().trim().min(1).max(20000);
const assetId = z.string().regex(/^[a-z][a-z0-9-]{0,60}$/);
export const workshopSchemas = {
  workshop_guide: z.object({}),
  workshop_get: z.object({...key, includeDraft:z.boolean().default(false)}).strict(),
  workshop_plan_save: z.object({...key, title:z.string().trim().min(1).max(100), brief:words, card:words,
    images:z.array(z.object({id:assetId,prompt:words,alt:z.string().trim().min(1).max(500)}).strict()).max(3).default([])}).strict(),
  workshop_asset_add: z.object({...key,id:assetId,alt:z.string().trim().min(1).max(500).optional(),dataUrl:z.string().max(6*1024*1024).optional(),filePath:z.string().trim().min(1).max(4096).optional()}).strict(),
  workshop_draft_save: z.object({...key, html:z.string().trim().min(1).max(1000000).optional(),filePath:z.string().trim().min(1).max(4096).optional(),card:words.optional()}).strict(),
  workshop_export: z.object(key).strict(),
  workshop_review_read: z.object(key).strict(),
  workshop_publish: z.object(key).strict(),
};
export const workshopDescriptions = {
  workshop_guide:'读取礼物制作指导。自行选择当前会话已提供的工具，构思、制作、自检并保存。Dearly 不提供或代调用生图、浏览器和模型，不要求人工供图或审批。',
  workshop_get:'读取制作进度、素材需求、已就绪素材 URI 和最新检查。includeDraft=true 可读取完整 HTML 草稿；素材本体由宿主打包，无需抄写 base64。',
  workshop_plan_save:'保存完整贺卡和作品创意。有 senderName 时贺卡末行单独写该署名。images 是自己打算用已有工具制作的可选素材，不需要图片时省略。已有草稿后不能覆盖计划。',
  workshop_asset_add:'保存你用已有工具制作的图片。dataUrl 或 filePath 二选一；文件必须位于 workshop_guide 返回的 fileWorkspace 内。id 用稳定标识，新素材提供 alt，可在改稿中增加，最多3张。返回 HTML 素材 URI，不需要手抄大段 base64。不会调用生图服务或下载 URL。',
  workshop_draft_save:'保存完整 HTML 草稿。html 或 filePath 二选一；文件必须位于 fileWorkspace 内。图片引用 surprise-asset://id。card 不传则保留全文。只保存草稿，不送出。',
  workshop_export:'将当前作品连同图片导出到 fileWorkspace，返回文件路径，不把大段图片内容塞进模型上下文。交给你已有的受限预览工具检查；本工具不打开浏览器、不执行 HTML。没有预览工具也不阻塞发布。',
  workshop_review_read:'可选：读取当前版本已有的反馈与截图，供你参考和自行修改。没有反馈时直接继续，不等待人工检查；没有截图时不要声称看过画面。',
  workshop_publish:'自行完成必要检查后，保存为可送出的礼物。无需宿主审批或截图；仍检查贺卡、实际引用的素材、文档大小与事件状态。修改前的草稿不会自动送出。',
};
const hash = value => createHash('sha256').update(value).digest('hex');
const maxDocumentBytes = 8 * 1024 * 1024;

export function packWorkshop(state) {
  if(!state.draft) throw new Error('No draft');
  const html=state.draft.html.replace(/surprise-asset:\/\/([a-z][a-z0-9-]{0,60})/g,(_,id)=>{
    if(!state.assets[id]) throw new Error(`Unknown image: ${id}`);
    return state.assets[id].dataUrl;
  });
  if(html.includes('surprise-asset:')) throw new Error('Unresolved image URI');
  if(Buffer.byteLength(html)>maxDocumentBytes) throw new Error('Packed gift exceeds 8 MiB; optimize the images with an available tool or simplify the gift');
  return html;
}

export class Workshop {
  constructor(box,{filesDir=null}={}) {
    this.box=box;
    this.filesDir=filesDir;
  }
  load(eventId,date) {
    const row=this.box.db.prepare('SELECT value FROM workshop WHERE event_id=? AND day=?').get(eventId,date);
    return row ? JSON.parse(row.value) : {eventId,date,plan:null,assets:{},draft:null,review:null,published:null};
  }
  save(state) {
    this.box.db.prepare('INSERT INTO workshop VALUES (?,?,?) ON CONFLICT(event_id,day) DO UPDATE SET value=excluded.value').run(state.eventId,state.date,JSON.stringify(state));
  }
  fingerprint(state) {
    if(!state.draft) return null;
    return hash(JSON.stringify({card:state.card,html:state.draft.html,assets:Object.entries(state.assets).map(([id,a])=>[id,a.sha256]).sort()}));
  }
  summary(state,includeDraft=false) {
    return {eventId:state.eventId,date:state.date,plan:state.plan,card:state.card||null,
      assets:Object.entries(state.assets).map(([id,a])=>({id,uri:`surprise-asset://${id}`,mimeType:a.mimeType,sha256:a.sha256,alt:a.alt||state.plan?.images.find(x=>x.id===id)?.alt||id})),
      draft:state.draft?{version:state.draft.version,fingerprint:this.fingerprint(state),...(includeDraft?{html:state.draft.html}:{})}:null,
      review:state.review?{fingerprint:state.review.fingerprint,passed:state.review.passed,notes:state.review.notes,read:state.review.read,screenshotCount:state.review.screenshots.length}:null,
      published:state.published};
  }
  run(name,input={}) {
    const args=workshopSchemas[name].parse(input);
    if(args.date) checkRevision(this.box.db,args.date,args.preparationKey);
    if(name==='workshop_guide') return {guide:readFileSync(new URL('../docs/CRAFT_GUIDE.md',import.meta.url),'utf8'),
      names:this.box.names(),layouts:giftLayouts,
      capabilities:{creativeTools:'use tools already available in your current client',imageGeneration:'not provided by this MCP',browserReview:'optional; use your existing preview tools',publication:'author decides; no host approval required'},
      fileWorkspace:this.filesDir,
      appearance:{allowed:this.box.settings().allowCustomAppearance,presets:appearancePresets,guide:readFileSync(new URL('../docs/APPEARANCE.md',import.meta.url),'utf8')},
      assets:'Use workshop_asset_add for images made with your own tools. Reference surprise-asset://id; unused image plans never block publication.'};
    if(name==='workshop_get') return this.summary(this.load(args.eventId,args.date),args.includeDraft);
    if(name==='workshop_asset_add') {
      this.box.allowed(args.eventId,args.date);
      if((args.dataUrl!==undefined)===(args.filePath!==undefined)) throw new Error('Provide exactly one of dataUrl or filePath');
      let dataUrl=args.dataUrl;
      if(args.filePath!==undefined) {
        const {bytes,extension}=readWorkspaceFile(this.filesDir,args.filePath,4*1024*1024,['.png','.jpg','.jpeg','.webp']);
        const mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}[extension];
        dataUrl=`data:${mime};base64,${bytes.toString('base64')}`;
      }
      return this.attachAsset(args.eventId,args.date,{id:args.id,dataUrl,alt:args.alt,preparationKey:args.preparationKey});
    }
    if(name==='workshop_export') {
      this.box.allowed(args.eventId,args.date);
      const state=this.load(args.eventId,args.date);
      const html=this.pack(state);
      return {path:exportWorkspaceFile(this.filesDir,html),mimeType:'text/html',bytes:Buffer.byteLength(html),fingerprint:this.fingerprint(state),requiresSandbox:true,executed:false};
    }
    return this.box.transaction(()=>{
      checkRevision(this.box.db,args.date,args.preparationKey);
      const state=this.load(args.eventId,args.date);
      this.box.allowed(args.eventId,args.date);
      if(name==='workshop_review_read') {
        if(!state.review || state.review.fingerprint!==this.fingerprint(state)) return {ready:false,message:'No current feedback. Continue with your own available tools; do not wait for an external reviewer.',nextAction:'self_check_then_publish',images:[]};
        state.review.read=true;this.save(state);
        return {ready:true,...this.summary(state).review,nextAction:state.review.passed?'publish_or_revise':'revise_with_your_available_tools',images:state.review.screenshots};
      }
      if(state.published) throw new Error('Workshop gift is already published; start a new event occurrence for a different gift');
      if(name==='workshop_plan_save') {
        this.box.checkCard(args.card);
        if(state.draft) throw new Error('A draft already exists; revise the draft instead of replacing its plan');
        if(new Set(args.images.map(image=>image.id)).size!==args.images.length) throw new Error('Image IDs must be unique');
        this.box.execute('plan_save',{eventId:args.eventId,date:args.date,preparationKey:args.preparationKey,idea:args.brief});
        state.plan={title:args.title,brief:args.brief,images:args.images};state.card=args.card;
        state.assets={};state.review=null;this.save(state);
        return this.summary(state);
      }
      if(!state.plan) throw new Error('Save a plan and full greeting card first');
      if(name==='workshop_draft_save') {
        this.box.checkCard(args.card??state.card);
        if((args.html!==undefined)===(args.filePath!==undefined)) throw new Error('Provide exactly one of html or filePath');
        const html=args.filePath!==undefined?readWorkspaceFile(this.filesDir,args.filePath,maxDocumentBytes,['.html','.htm']).bytes.toString('utf8'):args.html;
        if(!html.trim()) throw new Error('HTML draft cannot be empty');
        if(Buffer.byteLength(html)>maxDocumentBytes) throw new Error('Draft exceeds 8 MiB');
        state.draft={html,version:(state.draft?.version||0)+1};
        if(args.card!==undefined) state.card=args.card;
        state.review=null;this.save(state);return this.summary(state);
      }
      if(name==='workshop_publish') {
        if(!state.draft) throw new Error('Save a draft before publishing');
        const html=this.pack(state);
        const result=this.box.execute('gift_save',{eventId:args.eventId,date:args.date,preparationKey:args.preparationKey,card:state.card,kind:'html',content:html});
        state.published={giftId:result.giftId,fingerprint:this.fingerprint(state),at:this.box.clock().toISOString()};this.save(state);
        return {...result,workshopVersion:state.draft.version};
      }
    });
  }
  pack(state) {
    return packWorkshop(state);
  }
  // Shared asset validation; available to the author through workshop_asset_add.
  attachAsset(eventId,date,{id,dataUrl,alt,preparationKey}) {
    assetId.parse(id);
    const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if(!match) throw new Error('Only embedded PNG, JPEG or WebP assets are accepted');
    const bytes=Buffer.from(match[2],'base64');
    if(!bytes.length || bytes.length>4*1024*1024) throw new Error('Asset must be between 1 byte and 4 MiB');
    const valid=match[1]==='image/png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
      match[1]==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
      bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
    if(!valid) throw new Error('Asset bytes do not match their MIME type');
    return this.box.transaction(()=>{
      checkRevision(this.box.db,date,preparationKey);
      const state=this.load(eventId,date);this.box.allowed(eventId,date);
      if(state.published) throw new Error('Already published');
      if(!state.plan) throw new Error('Save a plan before adding assets');
      if(!state.plan.images.some(image=>image.id===id)&&!alt?.trim()) throw new Error('New asset needs alt text');
      if(!state.assets[id]&&Object.keys(state.assets).length>=3) throw new Error('A workshop supports at most 3 image assets');
      state.assets[id]={dataUrl,mimeType:match[1],sha256:hash(bytes),...(alt?{alt}: {})};state.review=null;this.save(state);
      return this.summary(state);
    });
  }
  recordReview(eventId,date,{fingerprint,passed,notes,screenshots=[],preparationKey}) {
    if(typeof passed!=='boolean'||typeof notes!=='string'||!notes.trim()||notes.length>20000) throw new Error('A review requires a decision and substantive notes');
    if(screenshots.length>3||screenshots.some(image=>!['image/png','image/jpeg','image/webp'].includes(image.mimeType)||typeof image.data!=='string'||image.data.length>8*1024*1024)) throw new Error('Invalid review images');
    return this.box.transaction(()=>{
      checkRevision(this.box.db,date,preparationKey);
      const state=this.load(eventId,date);this.box.allowed(eventId,date);
      if(state.published) throw new Error('Already published');
      if(!state.draft||fingerprint!==this.fingerprint(state)) throw new Error('Review is stale');
      this.pack(state);
      state.review={fingerprint,passed,notes,screenshots,read:false,at:this.box.clock().toISOString()};this.save(state);
      return this.summary(state);
    });
  }
}
