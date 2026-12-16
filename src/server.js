#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { resolve, join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { Box } from './core.js';
import { createMcpServer } from './mcp.js';

const databasePath=resolve(process.env.SURPRISE_BOX_DB || join(homedir(),'.surprise-box','box.sqlite'));
const filesDir=resolve(process.env.SURPRISE_BOX_FILES_DIR || join(dirname(databasePath),'files'));
const box = new Box(databasePath,undefined,{filesDir});
const server=createMcpServer(box,{filesDir,chatTiming:process.env.SURPRISE_BOX_CHAT_TIMING==='1'});
await server.connect(new StdioServerTransport());
const close=async()=>{ await server.close(); box.close(); process.exit(0); };
process.on('SIGINT',close);
process.on('SIGTERM',close);
