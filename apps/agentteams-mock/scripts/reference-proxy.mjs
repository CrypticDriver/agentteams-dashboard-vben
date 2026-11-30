#!/usr/bin/env node
/**
 * 参照对比用反向代理（可选工具，不随 mock 启动）。
 *
 * 用途：让「原版 Next 界面」和「新版 Vue 界面」打同一个 mock，方便逐页对照行为。
 *   - `/api/*`、`/plugins/*`、`/__mock/*`  → mock（AT_MOCK_ORIGIN，默认 http://127.0.0.1:8787）
 *   - 其余（页面、_next 静态资源、HMR）     → 原版 Next dev server（AT_NEXT_ORIGIN，默认 http://127.0.0.1:3000）
 *
 * 用法：
 *   1. pnpm -C apps/agentteams-mock start
 *   2. 在源工程的副本里 npx next dev -p 3000（不要在只读的 ref/ 目录里跑，会写入 .next）
 *   3. node apps/agentteams-mock/scripts/reference-proxy.mjs   → 打开 http://127.0.0.1:8788
 *
 * 环境变量：AT_PROXY_HOST / AT_PROXY_PORT（默认 127.0.0.1:8788）、AT_MOCK_ORIGIN、AT_NEXT_ORIGIN、
 * AT_BASE_PATH（原版设了 NEXT_PUBLIC_BASE_PATH 时填同一个值，mock 也要用同一个 AT_MOCK_BASE_PATH 启动）。
 */
import http from 'node:http';
import process from 'node:process';

const listenHost = process.env.AT_PROXY_HOST ?? '127.0.0.1';
const listenPort = Number(process.env.AT_PROXY_PORT ?? '8788');
const mockOrigin = new URL(
  process.env.AT_MOCK_ORIGIN ?? 'http://127.0.0.1:8787',
);
const nextOrigin = new URL(
  process.env.AT_NEXT_ORIGIN ?? 'http://127.0.0.1:3000',
);
const basePath = (process.env.AT_BASE_PATH ?? '')
  .replace(/\/+$/, '')
  .replace(/^(?!\/)(?=.)/, '/');

const MOCK_PREFIXES = ['/api/', '/plugins/'];

/** 这个请求归 mock 还是归 Next。 */
function targetOf(url) {
  const path = url.split('?')[0] ?? '/';
  // 控制面永远不带 base path。
  if (path === '/__mock' || path.startsWith('/__mock/')) return mockOrigin;
  const rest =
    basePath && path.startsWith(`${basePath}/`)
      ? path.slice(basePath.length)
      : path;
  return MOCK_PREFIXES.some((prefix) => rest.startsWith(prefix))
    ? mockOrigin
    : nextOrigin;
}

function say(line) {
  process.stdout.write(`[reference-proxy] ${line}\n`);
}

const server = http.createServer((req, res) => {
  const target = targetOf(req.url ?? '/');
  const upstream = http.request(
    {
      host: target.hostname,
      port: target.port,
      method: req.method,
      path: req.url,
      // Host 改成上游的，其余原样透传（cookie、Authorization、x-agentteams-homeserver …）。
      headers: { ...req.headers, host: target.host },
    },
    (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(res);
    },
  );
  upstream.on('error', (error) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        error: `reference-proxy: ${target.origin} unreachable`,
        detail: error.message,
      }),
    );
  });
  // 浏览器断开（切房间时中止的 /sync 长轮询）要传到上游，否则 mock 那边会一直挂着。
  res.on('close', () => {
    if (!res.writableEnded) upstream.destroy();
  });
  req.pipe(upstream);
});

// Next 的 HMR 走 WebSocket；mock 没有 WebSocket，一律转给 Next。
server.on('upgrade', (req, socket, head) => {
  const upstream = http.request({
    host: nextOrigin.hostname,
    port: nextOrigin.port,
    method: req.method,
    path: req.url,
    headers: { ...req.headers, host: nextOrigin.host },
  });
  upstream.on('upgrade', (reply, upstreamSocket, upstreamHead) => {
    const lines = [`HTTP/1.1 ${reply.statusCode} ${reply.statusMessage}`];
    for (let i = 0; i < reply.rawHeaders.length; i += 2) {
      lines.push(`${reply.rawHeaders[i]}: ${reply.rawHeaders[i + 1]}`);
    }
    socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (upstreamHead.length > 0) socket.write(upstreamHead);
    if (head.length > 0) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
    upstreamSocket.on('error', () => socket.destroy());
    socket.on('error', () => upstreamSocket.destroy());
  });
  upstream.on('error', () => socket.destroy());
  upstream.end();
});

server.listen(listenPort, listenHost, () => {
  say(`listening on http://${listenHost}:${listenPort}`);
  say(`/api, /plugins, /__mock -> ${mockOrigin.origin}`);
  say(`everything else         -> ${nextOrigin.origin}`);
  if (basePath) say(`base path ${basePath}`);
});

function shutdown() {
  server.close();
  server.closeAllConnections();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
