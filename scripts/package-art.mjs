// Optional rebuild for maintainers with sharp installed. End users only need
// the generated runtime files. Source sheets are deliberately left untouched.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const path=relative=>fileURLToPath(new URL('../'+relative,import.meta.url));
const source=name=>sharp(path('artwork/'+name+'.png'));
const write=(image,name)=>image.webp({quality:90,alphaQuality:100}).toFile(path('src/art/'+name+'.webp'));
const png=(image,id)=>image.png({palette:true,colours:256,effort:9}).toFile(path('src/art/'+id+'.png'));
const cardRects={
  'lily-green':[[148,54,360,514],[747,54,357,514]],
  'starry-blue':[[144,63,367,499],[745,64,365,498]],
  'berry-pink':[[143,49,382,540],[726,50,383,540]],
  'teal-coral':[[138,60,380,507],[740,61,377,503]],
  'christmas-holly':[[135,60,383,500],[735,60,380,500]]
};
const viewport=(name,[left,top,width,height])=>source(name).extract({left,top,width,height});
mkdirSync(path('src/art'),{recursive:true});
// The original nine frames are a 3 x 3 sprite, with a 418px cell.
await png(viewport('unwrap-atlas',[0,0,418,418]),'cream');
await write(source('unwrap-atlas'),'cream-steps');
await write(viewport('unwrap-atlas',[836,836,418,418]),'cream-open');
await write(source('card-cover').resize(540,756),'cream-cover');
await write(source('card-paper-v3').resize(640,896),'cream-paper');
await write(viewport('tissue-gift',[301,117,1148,676]).resize(580),'tissue');

for(const [id,[cover,paper]] of Object.entries(cardRects)){
  await write(viewport(id+'-atlas',cover),id+'-cover');
  await write(viewport(id+'-atlas',paper),id+'-paper');
  // These viewports intentionally extend beyond the atlas. Preserve the
  // original transparent offsets and rim alignment for the card and parcel.
  const box=async(open)=>{
    const [x,y]=open?[530,625]:[-75,610];
    const [top,right,bottom,left]=open?[7,7,139,0]:[95,id==='christmas-holly'?130:123,124,95];
    const width=730-left-right,height=730-top-bottom;
    const tile=await viewport(id+'-atlas',[x+left,y+top,width,height]).png().toBuffer();
    return sharp({create:{width:730,height:730,channels:4,background:'#0000'}})
      .composite([{input:tile,top,left}]);
  };
  await png(await box(false),id);
  await write(await box(true),id+'-open');
}
