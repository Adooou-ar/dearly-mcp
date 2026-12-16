// Apply the small gift implementation to an empty, newly registered Vinext starter.
// Deliberately no API calls, publishing, credentials or scheduling here.
import { resolve,join,relative,dirname } from 'node:path';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, readdirSync, writeFileSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {execFileSync} from 'node:child_process';

const here=fileURLToPath(new URL('.',import.meta.url));
if(process.argv.length!==4) throw Error("Use node sites/install.mjs <new-registered-site-directory> <https-site-origin>");
const dst=realpathSync(resolve(process.argv[2]));
const origin=new URL(process.argv[3]);
if(origin.protocol!=="https:"||!origin.hostname.endsWith(".chatgpt.site")||origin.pathname!=="/"||origin.port||origin.username||origin.password||origin.search||origin.hash)
  throw Error("Provide the exact HTTPS origin for this new private ChatGPT Site, without a path, query, or secret.");
const manifestFile=join(dst,".openai","hosting.json");
const data=f=>readFileSync(f,"utf8");
const manifest=JSON.parse(data(manifestFile));
if(!manifest.project_id||manifest.static||manifest.d1||manifest.r2||manifest.plugins||manifest.connectors||manifest.capabilities?.length||
  !existsSync(join(dst,"app/chatgpt-auth.ts"))||!existsSync(join(dst,"worker/index.ts"))||
  !/Starter Project/.test(data(join(dst,"app/layout.tsx")))||
  !/export\s*\{\s*\}/.test(data(join(dst,"db/schema.ts")))||readdirSync(join(dst,"drizzle")).some(x=>x.endsWith(".sql")))
  throw Error("Use a new, unmodified, registered Sites Vinext starter. Do not overwrite an existing Site.");
const safe=f=>{
 let loc=resolve(dst,f);
 if(!relative(dst,loc)||relative(dst,loc).startsWith("..")) throw Error("Unsafe path");
 for(let cur=loc;cur!==dst;cur=dirname(cur))if(existsSync(cur)&&lstatSync(cur).isSymbolicLink())throw Error("Do not install through a symlink");
 return loc;
};
safe(".openai/hosting.json");
const source=join(here,"cloud");
const files=readdirSync(source,{recursive:true}).filter(f=>lstatSync(join(source,f)).isFile());
for(const name of files) {
 const f=safe(name);
 if(existsSync(f)&&!["app/layout.tsx","app/page.tsx","app/globals.css","db/schema.ts","drizzle/meta/_journal.json","public/favicon.svg"].includes(name.replaceAll("\\","/")))
   throw Error("File collision: "+name);
}
for(const f of ["public/art","public/parcel.js","lib/chat-media.mjs","LICENSE"])if(existsSync(safe(f)))throw Error("Not an empty starter: "+f);
for(const name of files){
 const target=safe(name); mkdirSync(dirname(target),{recursive:true});copyFileSync(join(source,name),target);
}
execFileSync(process.execPath,[join(here,"make-wrapping.mjs"),dst]);
writeFileSync(safe("lib/site-base.mjs"),"export const baseURL = "+JSON.stringify(origin.origin)+";\n");
writeFileSync(manifestFile,JSON.stringify({...manifest,d1:"DB",capabilities:["mcp"]},null,2)+"\n");
console.log("Private gift Site source prepared. Verify the tests, access policy and build before publishing.");
