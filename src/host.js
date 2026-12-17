import { boxCover } from './present.js';
export { startAutomation } from './automation.js';
export { createApiAdapter } from './api-adapter.js';
export { createRemoteHandler } from './remote.js';
export { viewerSource } from './viewer.js';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ResourceUpdatedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';

const uri = 'surprise-box://preparation/agenda';

// Start once in a trusted backend. Only the host selects the author, tools,
// permissions and spending limits. No credentials are passed to the scheduler.
export async function watchPreparations({databasePath, onPrepare, onError = console.error}) {
  if (!databasePath || !isAbsolute(databasePath)) throw new Error('An absolute databasePath is required');
  if (typeof onPrepare !== 'function' || typeof onError !== 'function') throw new Error('Invalid preparation callbacks');
  const transport = new StdioClientTransport({
    command:process.execPath, args:[fileURLToPath(new URL('./scheduler.js',import.meta.url))],
    env:{SURPRISE_BOX_DB:databasePath}
  });
  const client = new Client({name:'surprise-box-host',version:'0.2.3'});
  let closing = false, running, requested = false, retry;
  async function call(name,args={}) {
    const result = await client.callTool({name,arguments:args});
    if (result.isError) throw new Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  async function status() {
    const result = await client.readResource({uri});
    return JSON.parse(result.contents[0].text);
  }

  async function drain() {
    while (requested && !closing) {
      requested = false;
      if (!(await status()).due.length) continue;
      while (!closing) {
        const {job} = await call('preparation_claim');
        if (!job) break;
        let outcome, failure;
        try {
          outcome = await onPrepare(job) === 'skip' ? 'skip' : 'done';
        } catch (error) {
          failure = error;
          outcome = 'failed';
        }
        const {state} = await call('preparation_finish',{attemptId:job.attemptId,outcome});
        if (failure || state === 'incomplete') {
          onError(failure || new Error('No finished gift was saved'), {attemptId:job.attemptId,state});
        }
      }
    }
  }
  function wake() {
    if (closing) return;
    requested = true;
    if (running) return;
    running = drain().catch(error => {
      // Only re-read the durable queue. A dispatched job stays reserved even
      // if the host lost the acknowledgement and cannot tell what it cost.
      requested = false;
      onError(error);
      if (!closing) {
        clearTimeout(retry);
        retry = setTimeout(wake, 5000);
      }
    }).finally(() => {
      running = undefined;
      if (requested) wake();
    });
  }
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, message => {
    if (message.params.uri === uri) wake();
  });
  client.onclose = () => {
    if (!closing) {
      closing = true;
      clearTimeout(retry);
      onError(new Error('Preparation connection closed. Reconnect the host to restore reminders.'));
    }
  };
  try {
    await client.connect(transport);
    await client.subscribeResource({uri});
    // Subscribe before inspecting due work so an edit cannot fall in the gap.
    wake();
  } catch (error) {
    closing = true;
    await client.close();
    throw error;
  }
  return {
    status,
    async rearm(attemptId,{confirmedStopped=false}={}) {
      return call('preparation_rearm',{attemptId,confirmedStopped});
    },
    async close() {
      closing = true;
      clearTimeout(retry);
      try { await running; } finally { await client.close(); }
    }
  };
}

// A trusted chat lifecycle callback, never a model timer or a notification ack.
// saveOnce must durably insert the message or confirm it already exists by id.
// Only pass the visible cover and id to a model, not the private payload.
export async function deliverOnChat({call,saveOnce}) {
  if(typeof call!=='function' || typeof saveOnce!=='function') throw new Error('Chat callbacks required');
  const {gift,token}=await call('delivery_claim',{});
  if(!gift) return {delivered:false};
  const committed=await saveOnce({id:gift.id,cover:boxCover(gift.appearance),gift});
  if(committed!==true) throw new Error('Chat message not persisted. Receipt withheld.');
  await call('delivery_ack',{giftId:gift.id,token});
  return {delivered:true,giftId:gift.id};
}
