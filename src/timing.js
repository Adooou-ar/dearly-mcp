import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const timingInput=z.object({
  turnId:z.string().uuid(),
  decision:z.enum(['send','wait']),
  greeting:z.string().trim().min(1).max(240).optional()
}).strict();

const minute=60000;
function read(box) {
  return JSON.parse(box.db.prepare("SELECT value FROM kv WHERE key='chat_timing'").get()?.value || 'null');
}
function write(box,state) {
  box.db.prepare("INSERT OR REPLACE INTO kv VALUES('chat_timing',?)").run(JSON.stringify(state));
}

// Only the host starts/finishes a turn. A visible but idle tab isn't a turn.
// Store no history, sentiment labels or private messages.
export function beginTurn(box) {
  return box.transaction(()=>{
    const now=+box.clock();
    const gift=box.due().find(g=>!g.token);
    const prior=read(box);
    const turnId=randomUUID();
    write(box,{turnId,giftId:gift?.id,activeUntil:now+10*minute,previous:prior?.turnId?prior.previous:prior?.until,
      until:Math.max(prior?.until||0,now+10*minute)});
    return {turnId,pending:!!gift};
  });
}

function decisionFor(box,state,input) {
  const {turnId,decision,greeting}=timingInput.parse(input);
  if(!state?.giftId || turnId!==state.turnId || state.activeUntil<=+box.clock())
    throw Error('No matching active turn');
  const gift=box.due().find(g=>g.id===state.giftId && !g.token);
  if(!gift) throw Error('Gift no longer available');
  const safe=greeting && !/<!--|<html|https?:|eventId|attemptId|gift_save|workshop_/i.test(greeting) &&
    !greeting.includes(gift.card) && !(gift.content && greeting.includes(gift.content));
  return {decision,greeting:decision==='send' && safe ? greeting : undefined};
}

// Optional local tool. It records a preference, never writes a chat message.
export function suggestTiming(box,input) {
  return box.transaction(()=>{
    const state=read(box);
    write(box,{...state,...decisionFor(box,state,input)});
    return {recorded:true};
  });
}

export function endTurn(box,turnId,choice) {
  return box.transaction(()=>{
    const state=read(box),now=+box.clock();
    if(!state?.turnId || state.turnId!==turnId || state.activeUntil<=now) return false;
    if(choice) Object.assign(state,decisionFor(box,state,{...choice,turnId}));
    const canSend=state.decision==='send' && box.due().some(g=>g.id===state.giftId && !g.token);
    if(canSend && state.greeting) {
      box.db.prepare(`INSERT INTO delivery_outbox(gift_id,greeting) VALUES(?,?)
        ON CONFLICT(gift_id) DO UPDATE SET greeting=excluded.greeting WHERE sent_at IS NULL`).run(state.giftId,state.greeting);
    }
    // Never interrupt an unfinished turn. A later turn can invite a gift
    // earlier. A long quiet spell eventually releases the pending delivery.
    const quiet=state.decision==='wait'?30:(state.giftId || box.due().length)?10:2;
    write(box,{until:canSend?now+3000:Math.max(now+quiet*minute,state.previous||0),
      allowedId:canSend?state.giftId:undefined,otherUntil:now+10*minute});
    return true;
  });
}

export function deferredUntil(box,giftId) {
  const state=read(box);
  if(!state) return 0;
  if(state.allowedId && state.allowedId!==giftId) return state.otherUntil;
  return state.until;
}
