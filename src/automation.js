import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { Box, schemas } from './core.js';
import { Appointments } from './appointments.js';
import { watchAppointments } from './watch.js';
import { deliverDue, deliverySnapshot, rememberGreeting, sendReminders } from './delivery.js';
import { beginTurn, endTurn } from './timing.js';
import { present } from './present.js';

function bind(box,target) {
  const digest=createHash('sha256').update(JSON.stringify([target.companionId,target.conversationId])).digest('hex');
  box.transaction(()=>{
    box.db.prepare("INSERT OR IGNORE INTO kv VALUES('automation_binding',?)").run(digest);
    if(box.db.prepare("SELECT value FROM kv WHERE key='automation_binding'").get().value!==digest)
      throw Error('This database is bound to another companion or conversation');
  });
}

// The host either runs its own tool-capable agent or returns a finished work
// from its API. Only the callback gets access to the authorized persona.
async function prepareDue(box,book,{onPrepare,target},signal,onError,wakeDelivery) {
  while(!signal.aborted) {
    const {job}=book.claim();
    if(!job) return;
    const {attemptId,eventId,date,preparationKey}=job;
    const key={eventId,date,preparationKey};
    const hold=box.db.prepare('INSERT OR REPLACE INTO automation_holds VALUES(?,?)');
    hold.run(attemptId,+box.clock()+900000);
    let outcome='done',failure;
    try {
      const result=await onPrepare(job,{target,signal});
      if(result==='skip') outcome='skip';
      else if(result) box.transaction(()=>{
        if(!box.db.prepare("SELECT 1 FROM preparation_attempts WHERE attempt_id=? AND state='started'").get(attemptId)) return;
        if(result.card!==undefined) {
          const {card,kind='card',content='',appearance}=result;
          if(appearance!==undefined) box.execute('gift_appearance_save',schemas.gift_appearance_save.parse({...key,appearance}));
          box.execute('gift_save',schemas.gift_save.parse({...key,card,kind,content}));
        }
        rememberGreeting(box,job,result.greeting);
      });
    } catch(error) { outcome='failed'; failure=error; }
    finally {
      box.db.prepare('DELETE FROM automation_holds WHERE attempt_id=?').run(attemptId);
      wakeDelivery();
    }
    const {state}=book.finish(attemptId,outcome);
    if(failure || state==='incomplete')
      onError(failure || Error('Preparation ended without a saved gift'),{phase:'preparation',attemptId,state});
  }
}

// Serialize a single kind of work without blocking the other clocks.
function serial(fn,signal,onError) {
  let running,requested=false;
  return function wake() {
    if(signal.aborted) return running;
    requested=true;
    // Clear the latch in the same microtask that checks requested. A separate
    // .finally() would swallow a wake between those two actions.
    return running ??= Promise.resolve().then(async()=>{
      try {
        while(requested && !signal.aborted) {
          requested=false;
          try { await fn(); } catch(error) { onError(error); }
        }
      } finally { running=undefined; }
    });
  };
}

export function startAutomation({
  databasePath,target,onPrepare,saveOnce,notify,isOnline=()=>false,
  onError=(_error,context)=>console.error('Dearly:',context?.phase||'background','needs attention'),
  clock=()=>new Date(),checkMs=5000
}={}) {
  if(!databasePath || !isAbsolute(databasePath)) throw Error('An absolute databasePath is required');
  if(![target?.companionId,target?.conversationId].every(v=>typeof v==='string' && v.trim()))
    throw Error('Bind a companionId and conversationId first');
  if(typeof saveOnce!=='function' || typeof isOnline!=='function' || typeof onError!=='function' ||
     [onPrepare,notify].some(fn=>fn!==undefined && typeof fn!=='function')) throw Error('Invalid host callbacks');
  if(!Number.isSafeInteger(checkMs) || checkMs<1 || checkMs>60000) throw Error('Invalid revision check interval');
  const callbacks={target:Object.freeze({companionId:target.companionId,conversationId:target.conversationId}),
    onPrepare,saveOnce,notify,isOnline};
  const box=new Box(databasePath,clock),book=new Appointments(box);
  const stop=new AbortController(), {signal}=stop;
  const runtime={id:randomUUID(),preparation:!!onPrepare,delivery:true,push:!!notify};
  function heartbeat() {
    box.db.prepare("INSERT OR REPLACE INTO kv VALUES('automation_runtime',?)")
      .run(JSON.stringify({...runtime,seen:+clock()}));
  }
  try { bind(box,callbacks.target); heartbeat(); }
  catch(error) { box.close(); throw error; }

  let preparationWatch,deliveryWatch;
  const reminders=serial(()=>sendReminders(box,callbacks,onError),signal,onError);
  const deliver=serial(async()=>{
    await deliverDue(box,callbacks,onError);
    deliveryWatch?.refresh();
    void reminders();
  },signal,onError);
  const prepare=serial(async()=>{
    if(onPrepare) {
      await prepareDue(box,book,callbacks,signal,onError,deliver);
      preparationWatch?.refresh();
    }
  },signal,onError);

  // Each observer arms a real deadline and also watches external SQLite edits.
  // A slow model or a push provider must not stall the midnight write.
  deliveryWatch=watchAppointments({box,snapshot:()=>deliverySnapshot(box)},deliver,onError,{checkMs});
  if(onPrepare) preparationWatch=watchAppointments(book,prepare,onError,{checkMs});
  const timer=setInterval(()=>{
    try { heartbeat(); void reminders(); } catch(error) { onError(error); }
  },30000);
  void deliver();
  void prepare();
  let closing;
  return {
    deliver,
    beginTurn() {
      const turn=beginTurn(box);
      deliveryWatch.refresh();
      return turn;
    },
    endTurn(turnId,choice) {
      const recorded=endTurn(box,turnId,choice);
      deliveryWatch.refresh();
      return recorded;
    },
    async checkNow() {
      await Promise.all([deliver(),prepare()]);
      await deliver();
      await reminders();
    },
    status:()=>box.run('automation_status'),
    nextDeliveryAt:()=>deliverySnapshot(box).nextAt,
    giftPreview(giftId) {
      if(!giftId)throw Error('A delivered gift ID is required');
      return present(box,{collectionId:giftId});
    },
    readGift:giftId=>box.run('collection_get',{giftId}),
    markOpened(giftId) {
      return box.db.prepare(`UPDATE delivery_outbox SET opened_at=coalesce(opened_at,?),push_due=0
        WHERE gift_id=? AND EXISTS(SELECT 1 FROM gifts WHERE id=? AND delivered IS NOT NULL)`)
        .run(+clock(),giftId,giftId).changes===1;
    },
    close() {
      return closing ??= (async()=>{
        stop.abort();
        clearInterval(timer);
        preparationWatch?.close();
        deliveryWatch.close();
        await Promise.allSettled([prepare(),deliver(),reminders()]);
        try {
          box.db.prepare("DELETE FROM kv WHERE key='automation_runtime' AND json_extract(value,'$.id')=?").run(runtime.id);
        } finally { box.close(); }
      })();
    }
  };
}
