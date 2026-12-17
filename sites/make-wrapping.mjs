// Noncommercial adaptation of the shared Surprise Box artwork and parcel viewer.
// Keep the MCP Apps bridge in src/gift.html. Only replace its adapter for Sites.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync, readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const dst=resolve(process.argv[2] || fileURLToPath(new URL('cloud/',import.meta.url)));
import {viewerSource} from '../src/viewer.js';
const source=viewerSource();
const view=source.slice(0,source.indexOf('<script>')).replace('<style>body', '<link rel="icon" href="/favicon.svg"><style>body')
  .replace('<div id="surprise-parcel"', '<main><header><small></small><h1></h1></header><div id="surprise-parcel"')
  .replace('<style>\n#surprise-parcel','<footer><a href="/">我的收件箱</a></footer></main>\n<style>\n#surprise-parcel')
  +'<link rel="stylesheet" href="/reader.css"><script src="/parcel.js"></script><script src="/load-gift.js"></script></body></html>';
let js=source.slice(source.indexOf('<script>')+8,source.indexOf('const parcel=parcelView'));
function sub(before,after){
  if(!js.includes(before))throw Error('Recheck upstream viewer before regenerating: '+before);
  js=js.replace(before,after);
}
sub("'data:image/webp;base64,'+bytes","'/art/'+bytes+'.webp'");
sub("solo?webp(art.cover):'data:image/png;base64,'+cover.data","'/art/'+cover.data+(current.solo?'-cover.webp':'.png')");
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
