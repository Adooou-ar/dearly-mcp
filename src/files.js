import { mkdirSync, realpathSync, statSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, relative, isAbsolute, join, extname } from 'node:path';

function workspace(root,create=false) {
  if(!root) throw new Error('File workspace unavailable; use inline content or configure SURPRISE_BOX_FILES_DIR');
  if(create) mkdirSync(root,{recursive:true,mode:0o700});
  return realpathSync(root);
}

export function readWorkspaceFile(root,path,maxBytes,extensions) {
  const base=workspace(root);
  const target=realpathSync(resolve(base,path));
  const inside=relative(base,target);
  if(!inside||inside==='..'||inside.startsWith('../')||inside.startsWith('..\\')||isAbsolute(inside)) throw new Error('File must be inside the configured file workspace');
  if(!extensions.includes(extname(target).toLowerCase())) throw new Error('Unsupported file extension');
  const info=statSync(target);
  if(!info.isFile()||info.size>maxBytes) throw new Error('File exceeds the allowed size or is not a regular file');
  const bytes=readFileSync(target);
  if(bytes.length>maxBytes) throw new Error('File exceeds the allowed size');
  return {bytes,extension:extname(target).toLowerCase()};
}

export function exportWorkspaceFile(root,html) {
  const base=workspace(root,true);
  const folder=mkdtempSync(join(base,'surprise-export-'));
  const path=join(folder,'gift.html');
  writeFileSync(path,html,{encoding:'utf8',mode:0o600,flag:'wx'});
  return path;
}
