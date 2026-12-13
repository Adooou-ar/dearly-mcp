// A local substitute for the host, provider and device. No network or OS notifications.
// "call" may use the real stdio client or a Box backed by an in-memory test database.
import { Box } from '../src/core.js';

export function simulateMobile(call) {
  const accepted = new Set();
  const messages = new Map();
  const device = {
    permitted:true, quiet:false, inChat:false,
    alerts:[], messages,
    async check({reject=false,loseReceipt=false}={}) {
      if (device.inChat) return device.openChat();
      if (!device.permitted || device.quiet) return;
      for (const item of await call('notification_list')) {
        if (reject) throw new Error('Mock provider unavailable');
        // Model a provider that supports an idempotency key. Only the message is visible.
        if (!accepted.has(item.giftId)) {
          accepted.add(item.giftId);
          device.alerts.push({message:item.message,open:()=>device.openChat()});
        }
        if (loseReceipt) throw new Error('Mock push receipt lost');
        await call('notification_ack',{giftId:item.giftId});
      }
    },
    async openChat({failSave=false,loseReceipt=false}={}) {
      device.inChat=true;
      // As in the integration contract, tapping just opens the chat. Drain all due gifts.
      for (;;) {
        const {gift,token}=await call('delivery_claim');
        if (!gift) return;
        if (failSave) throw new Error('Mock chat save failed');
        if (!messages.has(gift.id)) messages.set(gift.id,gift);
        if (loseReceipt) throw new Error('Mock delivery receipt lost');
        await call('delivery_ack',{giftId:gift.id,token});
      }
    }
  };
  return device;
}

if (import.meta.main) {
  let now=new Date('2026-12-14T10:00:00+08:00');
  const box=new Box(':memory:',()=>now);
  try {
    box.run('settings_set',{allowAutonomousAnniversaries:true,notifications:true});
    const {event}=box.run('anniversary_add_today',{name:'点灯纪念日',reason:'第一次一起点亮新家的灯。'});
    const phone=simulateMobile((name,input)=>box.run(name,input));
    const log=message=>console.log(box.today(),message);
    log('记下今天，首次可选日期为 '+event.firstCelebrationDate+'。');
    now=new Date('2027-12-11T12:00:00+08:00');
    box.run('gift_save',{eventId:event.id,date:event.firstCelebrationDate,kind:'card',card:'一年前的今天，我们一起点亮了新家的第一盏灯。'});
    log('已存入演示贺卡。');
    now=new Date('2027-12-13T23:59:59+08:00');
    await phone.check();
    log('到期前，模拟手机收到 '+phone.alerts.length+' 条提醒。');
    now=new Date('2027-12-14T09:00:00+08:00');
    await phone.check();
    const [alert]=phone.alerts;
    log('模拟通知栏显示「'+alert.message+'」');
    log('打开聊天前，已领取 '+box.run('collection_list').length+' 份。');
    await alert.open();
    log('点击后进入模拟聊天，读到「'+[...phone.messages.values()][0].card+'」');
    await alert.open();
    log('再点一次，聊天里共有 '+phone.messages.size+' 份，收藏里共有 '+box.run('collection_list').length+' 份。');
  } finally {box.close();}
}
