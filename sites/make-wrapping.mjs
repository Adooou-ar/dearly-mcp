// Noncommercial adaptation of the shared Surprise Box artwork and parcel viewer.
// Keep the MCP Apps bridge in src/gift.html. Only replace its adapter for Sites.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync, readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const dst=resolve(process.argv[2] || fileURLToPath(new URL('cloud/',import.meta.url)));
const source=readFileSync(join(root,'src/gift.html'),'utf8').replaceAll('\r\n','\n');
const view=source.slice(0,source.indexOf('<script>')).replace('<style>body', '<link rel="icon" href="/favicon.svg"><style>body')
  .replace('<div id="surprise-parcel"', '<main><header><small></small><h1></h1></header><div id="surprise-parcel"')
  .replace('<style>\n#surprise-parcel','<footer><a href="/">我的收件箱</a></footer></main>\n<style>\n#surprise-parcel')
  .replace('<div class="parcel-reader" hidden>', '<div class="parcel-reader" hidden><template class="work-template"><iframe class="creation" sandbox="allow-scripts" title="另一份礼物" referrerpolicy="no-referrer" hidden></iframe></template>')
  +'<link rel="stylesheet" href="/reader.css"><script src="/parcel.js"></script><script src="/load-gift.js"></script></body></html>';
let js=source.slice(source.indexOf('<script>')+8,source.indexOf('const parcel=parcelView'));
function sub(before,after){
  if(!js.includes(before))throw Error('Recheck upstream viewer before regenerating: '+before);
  js=js.replace(before,after);
}
sub("'data:image/webp;base64,'+bytes","'/art/'+bytes+'.webp'");
sub("lid.src='data:image/png;base64,'+cover.data;",`lid.src='/art/'+cover.data+(current.solo?'-cover.webp':'.png');
    scene.classList.toggle('solo-view',current.solo);
    unwrap.setAttribute('aria-label',current.solo?'展开贺卡':'拆开礼盒');`);
sub("open.textContent=current.collected?'再拆一次':'拆开礼盒';","open.textContent=current.solo?'展开贺卡':'拆开礼盒';");
sub('gift=next;\n      applyArt();',`gift=next;
      applyArt();
      if(current.solo){controls(false);read(false,save,!instant);return}`);
sub("const words=get('writing');\n    words.textContent=",`const words=get('writing');
    if(isExtra && gift.kind==='html' && !get('creation'))reader.prepend(get('work-template').content.cloneNode(true));
    const work=get('creation');
    if(work)work.hidden=!(isExtra && gift.kind==='html');
    if(work && !work.hidden && !work.hasAttribute('srcdoc')){
      const policy="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; connect-src 'none'; base-uri 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; worker-src 'none'";
      work.srcdoc='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{scrollbar-width:none}::-webkit-scrollbar{display:none}body{margin:0}</style></head>'+gift.content;
    }
    words.textContent=`);
sub("get('return-box').textContent=inside.hidden?'合上礼盒':'回到礼盒';","get('return-box').textContent=current.solo?'合上贺卡':'放回盒子';");
sub("open.textContent='再拆一次';","open.textContent=current.solo?'展开贺卡':'再拆一次';");
sub("reader.hidden=true;scene.hidden=false;","reader.hidden=true;scene.hidden=false;if(get('creation'))get('creation').hidden=true;");
sub("const now=await new Promise(done=>requestAnimationFrame(done));",`const now=await new Promise(done=>{
        const id=requestAnimationFrame(stamp=>{clearTimeout(timeout);done(stamp)});
        const timeout=setTimeout(()=>{cancelAnimationFrame(id);done(null)},550);
      });
      if(now===null)return;`);
if(!view.includes('我的收件箱')||!js.includes('return {preview,clean,unpack,read,status}'))throw Error('Missing gift UI');
for(const d of ['lib','public'])mkdirSync(join(dst,d),{recursive:true});
writeFileSync(join(dst,'lib/gift-view.mjs'),'export const documentHtml='+JSON.stringify(view)+';\n');
writeFileSync(join(dst,'public/parcel.js'),js);
cpSync(join(root,'src/art'),join(dst,'public/art'),{recursive:true});
copyFileSync(join(root,'LICENSE'),join(dst,'LICENSE'));

// The ChatGPT widget receives local art via tool metadata, never via login cookies.
const art={};
for(const f of readdirSync(join(root,'src/art'))){
  if(!/^[a-z-]+\.(webp|png)$/.test(f)||f==="cream-steps.webp")continue;
  const type=f.endsWith('.png')?'png':'webp';
  art[f]='data:image/'+type+';base64,'+readFileSync(join(root,'src/art',f)).toString('base64');
}
sub("'/art/'+bytes+'.webp'","window.parcelImages[bytes]");
sub("'/art/'+cover.data+(current.solo?'-cover.webp':'.png')","window.parcelImages.lid");
const bridge=readFileSync(join(dst,'lib/chat-bridge.mjs'),'utf8').replace('export function chatBridge','function chatBridge');
const css=readFileSync(join(dst,'public/reader.css'),'utf8')+`
html,body{min-height:0;background:transparent;color-scheme:light dark;color:inherit}
body{display:block}main{margin:auto;padding:0 4px 8px}
#surprise-parcel{--ink:currentColor;--bg:transparent}
#surprise-parcel .action.subtle,footer{color:inherit}
#surprise-parcel .stationery{width:min(94%,338px);color:#4a2d24}
#surprise-parcel .solo-view .parcel-stage{width:min(76%,230px)}
#surprise-parcel .parcel-stage{width:min(94%,320px)}
#surprise-parcel iframe{height:clamp(420px,145vw,660px)}
footer{margin:.7rem 0 0;font-size:.875rem}footer a{opacity:.82}
`;
writeFileSync(join(dst,'lib/chat-media.mjs'),'export const media='+JSON.stringify({js:js+'\n'+bridge,css,art})+';\n');
