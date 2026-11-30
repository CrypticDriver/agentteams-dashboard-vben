import process from 'node:process';

import { serve } from '@hono/node-server';

import { createMockApp } from './app';

const host = process.env.AT_MOCK_HOST ?? '127.0.0.1';
const port = Number(process.env.AT_MOCK_PORT ?? '8787');
const basePath = process.env.AT_MOCK_BASE_PATH ?? '';
const clock = process.env.AT_MOCK_CLOCK === 'fixed' ? 'fixed' : 'real';
const autoReply = process.env.AT_MOCK_AUTOREPLY !== '0';

if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
  throw new Error(
    `[agentteams-mock] invalid AT_MOCK_PORT: ${process.env.AT_MOCK_PORT}`,
  );
}

const { app, ctx } = createMockApp({
  autoReply: { enabled: autoReply },
  basePath,
  clock,
});

function say(line: string): void {
  process.stdout.write(`[agentteams-mock] ${line}\n`);
}

const server = serve({ fetch: app.fetch, hostname: host, port }, (info) => {
  const origin = `http://${host}:${info.port}`;
  say(`listening on ${origin}`);
  say(
    `${ctx.api.routes().length} routes, base path "${ctx.options.basePath}", clock ${clock}, auto-reply ${autoReply ? 'on' : 'off'}`,
  );
  say(`control plane: ${origin}/__mock`);
});

/**
 * 收到信号后把所有会让事件循环停不下来的东西都放掉，进程自然退出：
 * 机器人定时器、被 hang 住的请求、挂起的 /sync、空闲的 keep-alive 连接。
 * 只挂一次：万一还有东西没放干净，第二次 Ctrl-C 走 Node 默认行为直接结束。
 */
function shutdown(): void {
  ctx.timers.clearAll();
  ctx.faults.reset();
  ctx.matrix.afterReset();
  server.close();
  if ('closeAllConnections' in server) server.closeAllConnections();
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
