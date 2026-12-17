#!/usr/bin/env node
// Separate stdio connection for the host. These operations are intentionally
// absent from the model's ordinary authoring tools.
import { isAbsolute } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SubscribeRequestSchema, UnsubscribeRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { Box } from './core.js';
import { Appointments } from './appointments.js';
import { watchAppointments } from './watch.js';

const database = process.env.SURPRISE_BOX_DB;
if (!database || !isAbsolute(database)) throw new Error('Set SURPRISE_BOX_DB to the absolute path used by the authoring MCP');
const box = new Box(database);
const book = new Appointments(box);
const mcp = new McpServer({name:'surprise-box-scheduler',version:'0.2.3'});
const uri = 'surprise-box://preparation/agenda';
mcp.registerResource('preparation-agenda', uri, {mimeType:'application/json'}, async () => ({
  contents:[{uri, mimeType:'application/json', text:JSON.stringify(book.snapshot())}]
}));
mcp.server.registerCapabilities({resources:{subscribe:true}});
let watch;
function verifyResource(request) {
  if (request.params.uri !== uri) throw new Error('Unknown preparation resource');
}
mcp.server.setRequestHandler(SubscribeRequestSchema, request => {
  verifyResource(request);
  watch ??= watchAppointments(book, () => mcp.server.sendResourceUpdated({uri}),
    error => console.error('Preparation schedule error:', error.message));
  return {};
});
mcp.server.setRequestHandler(UnsubscribeRequestSchema, request => {
  verifyResource(request);
  watch?.close();
  watch = undefined;
  return {};
});

function tool(name, description, inputSchema, run) {
  mcp.registerTool(name, {description,inputSchema,annotations:{readOnlyHint:false,openWorldHint:false}}, args => {
    try {
      const result = run(args);
      watch?.refresh();
      return {content:[{type:'text',text:JSON.stringify(result)}]};
    } catch (error) {
      return {isError:true,content:[{type:'text',text:error.message}]};
    }
  });
}
const attemptId = z.string().uuid();
tool('preparation_claim','仅后台使用。原子领取一份已到期的制作预约，领取后不会自动重复开工。',z.object({}).strict(),
  () => book.claim());
tool('preparation_finish','记录制作结果。只有数据库中实际保存的完整礼物才算完成。',z.object({
  attemptId,outcome:z.enum(['done','skip','failed'])
}).strict(), ({attemptId,outcome}) => book.finish(attemptId,outcome));
tool('preparation_rearm','仅在确认原任务已停止且允许再次制作后使用。仍在准备期时可能立即重新开工。',z.object({
  attemptId,confirmedStopped:z.literal(true)
}).strict(), ({attemptId}) => book.rearm(attemptId));

await mcp.connect(new StdioServerTransport());
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  watch?.close();
  await mcp.close();
  box.close();
}
process.stdin.once('end',close);
process.once('SIGINT',close);
process.once('SIGTERM',close);
