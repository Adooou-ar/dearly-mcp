#!/usr/bin/env node
import { startAutomation } from './automation.js';
import { createApiAdapter } from './api-adapter.js';

const env=process.env;
process.umask(0o077);
try {
  const worker=startAutomation({
    databasePath:env.SURPRISE_BOX_DB,
    target:{companionId:env.SURPRISE_BOX_COMPANION,conversationId:env.SURPRISE_BOX_CHAT},
    ...createApiAdapter({baseUrl:env.SURPRISE_BOX_HOST,serviceToken:env.SURPRISE_BOX_HOST_TOKEN,
      includePush:env.SURPRISE_BOX_PUSH==='1'})
  });
  const close=async()=>{await worker.close();};
  process.once('SIGINT',close);
  process.once('SIGTERM',close);
  console.error('Surprise Box worker started. Check automation_status in the connected chat.');
} catch {
  console.error('Cannot start Surprise Box. Check the database, binding and private host configuration in docs/AUTOMATION.md.');
  process.exitCode=1;
}
