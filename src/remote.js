import { isAbsolute } from 'node:path';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './mcp.js';
import { Box } from './core.js';

// Mount *behind* the application's authenticated HTTPS/OAuth gateway.
// authorize must verify the principal and map it to a server-owned path.
// This module opens no listener and accepts no userId or path from tools.
export function createRemoteHandler({authorize,allowedOrigins=[]}={}) {
  if(typeof authorize!=='function' || !Array.isArray(allowedOrigins)) throw Error('An authentication adapter is required');
  const origins=new Set(allowedOrigins);
  return async (req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    if(req.headers.origin && !origins.has(req.headers.origin)) return res.writeHead(403).end();
    let account;
    try { account=await authorize(req); } catch { /* fail closed */ }
    if(!account || typeof account.databasePath!=='string' || !isAbsolute(account.databasePath))
      return res.writeHead(401,{'WWW-Authenticate':'Bearer'}).end();
    if(req.method!=='POST') return res.writeHead(405,{Allow:'POST'}).end();
    let box,server;
    try {
      box=new Box(account.databasePath);
      server=createMcpServer(box,{remote:true});
      const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
      await server.connect(transport);
      await transport.handleRequest(req,res,req.body);
    } catch {
      if(!res.headersSent) res.writeHead(500);
      if(!res.writableEnded) res.end();
    } finally {
      try { await server?.close(); } finally { box?.close(); }
    }
  };
}
