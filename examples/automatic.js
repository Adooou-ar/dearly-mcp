// Offline demo: no accounts, model, notification provider or personal database.
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Box } from '../src/core.js';
import { startAutomation } from '../src/host.js';

const dir=mkdtempSync(join(tmpdir(),'surprise-demo-'));
const databasePath=join(dir,'only-demo.sqlite');
let now='2026-12-01T09:00:00';
const clock=()=>new Date(now+'+08:00');
const box=new Box(databasePath,clock);
const rows=new Map();
let worker;
try {
  box.run('settings_set',{timezone:'Asia/Shanghai',preparationDays:3,autoPerMonth:0,notifications:true});
  box.run('event_mode',{id:'christmas',mode:'celebrate'});
  console.log('12/01  约好过圣诞节。随后关掉聊天。');
  worker=startAutomation({
    databasePath,clock,target:{companionId:'demo',conversationId:'demo-chat'},
    async onPrepare(job) {
      console.log('12/22  模拟机收到准备任务，写好贺卡和送礼的话。');
      return {card:'愿你走过的每扇窗里，都亮着为你留的灯。',greeting:job.name+'快乐！'};
    },
    async saveOnce(message) {
      if(!rows.has(message.id)) rows.set(message.id,message);
      console.log('12/25  '+now.slice(11,16)+'  聊天仍关着，消息已写进模拟对话。');
      return true;
    },
    async notify({message}) { console.log('12/25  08:00  模拟提醒「'+message+'」'); return true; }
  });
  for(const time of ['2026-12-22T00:00:00','2026-12-24T23:59:59','2026-12-25T00:00:00','2026-12-25T08:00:00']) {
    now=time; await worker.checkNow();
  }
  const [message]=rows.values();
  console.log('12/25  09:00  打开聊天，看到零点的消息「'+message.greeting+'」');
  console.log('拆开贺卡「'+worker.readGift(message.id).card+'」');
  worker.markOpened(message.id);
} finally {
  await worker?.close();box.close();
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
