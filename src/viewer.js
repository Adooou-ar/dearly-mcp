import {readFileSync} from 'node:fs';

// Both the MCP resource and the Sites packager need a self-contained document.
// Inline only the trusted browser adapter. A gift is never part of this bundle.
export function viewerSource(){
  const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r\n','\n');
  const template=read('./gift.html'), marker='/* inline-layout */';
  if(template.split(marker).length!==2)throw Error('Missing parcel layout marker');
  const adapter=read('./layout.js').replace(/^export /gm,'').replaceAll('</script','<\\/script');
  return template.replace(marker,()=>adapter);
}
