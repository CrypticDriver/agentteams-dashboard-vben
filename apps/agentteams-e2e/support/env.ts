import process from 'node:process';

function portFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const port = Number(raw);
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) {
    throw new Error(`${name} 不是合法端口：${raw}`);
  }
  return port;
}

/** 模拟后端端口（`AT_E2E_MOCK_PORT`，默认 18850）。 */
export const MOCK_PORT = portFromEnv('AT_E2E_MOCK_PORT', 18_850);
/** 前端开发服务端口（`AT_E2E_WEB_PORT`，默认 6050）。 */
export const WEB_PORT = portFromEnv('AT_E2E_WEB_PORT', 6050);

/** 测试进程直连模拟后端（控制面 `/__mock/*` 不走前端代理）。 */
export const MOCK_ORIGIN = `http://127.0.0.1:${MOCK_PORT}`;
/** 浏览器访问的前端地址。 */
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
/** 应用挂载的路径前缀。 */
export const APP_BASE = '/agentteams';

/** 指定浏览器可执行文件（`AT_E2E_CHROMIUM`）；不设则用 Playwright 默认。 */
export const CHROMIUM_EXECUTABLE = process.env.AT_E2E_CHROMIUM || undefined;
