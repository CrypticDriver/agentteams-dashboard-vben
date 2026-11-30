import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { defineConfig } from '@vben/vite-config';

import { loadEnv } from 'vite';

/** AgentTeams 构建标识：`VITE_AT_BUILD_ID` > git 短 sha > 时间戳（与原版 next.config 同序）。 */
function resolveAgentTeamsBuildId(env: Record<string, string>): string {
  if (env.VITE_AT_BUILD_ID) return env.VITE_AT_BUILD_ID;
  try {
    return `git-${execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim()}`;
  } catch {
    return `dash-${Date.now().toString(36)}`;
  }
}

/**
 * AgentTeams 模块源码里沿用原版的 `process.env.NEXT_PUBLIC_*` 读法，这里在构建时
 * 替换成字面量（对照表见 `src/agentteams/core/env.ts`）。只替换这几个完整的成员
 * 表达式，宿主代码不受影响。
 */
function agentTeamsDefine(env: Record<string, string>): Record<string, string> {
  // 未配置的项替换成 `undefined`（原版里未设置的环境变量就是 undefined）。
  const values: Record<string, string | undefined> = {
    NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL:
      env.VITE_AT_CONTROLLER_URL || undefined,
    NEXT_PUBLIC_APP_VERSION: '1.4.1',
    NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES:
      env.VITE_AT_ARTIFACT_PREVIEW_MAX_BYTES || undefined,
    NEXT_PUBLIC_BASE_PATH: env.VITE_AT_BASE_PATH ?? '',
    NEXT_PUBLIC_BUILD_ID: resolveAgentTeamsBuildId(env),
    NEXT_PUBLIC_BUILT_AT: env.VITE_AT_BUILT_AT || new Date().toISOString(),
    NEXT_PUBLIC_PLUGIN_DEV_URLS: env.VITE_AT_PLUGIN_DEV_URLS || undefined,
  };
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      `process.env.${key}`,
      value === undefined ? 'undefined' : JSON.stringify(value),
    ]),
  );
}

/**
 * 独立运行模式的 index.html：页面标题 / 描述 / 图标同原版 `app/layout.tsx` 的
 * metadata，并按环境变量替换宿主的站点统计占位符（宿主没有插件替换它，统计脚本
 * 总会被加载；这里默认为空 = 不加载）。
 */
function agentTeamsStandaloneHtml(
  html: string,
  env: Record<string, string>,
): string {
  const logo = readFileSync(
    new URL('src/agentteams/shell/assets/agentteams-logo.svg', import.meta.url),
  ).toString('base64');
  return html
    .replaceAll('<%= VITE_APP_BAIDU_CODE %>', env.VITE_APP_BAIDU_CODE ?? '')
    .replace(
      /<title>[^<]*<\/title>/,
      '<title>AgentTeams Dashboard - AI 集群管理面板</title>',
    )
    .replace(
      /<meta name="description" content="[^"]*" \/>/,
      '<meta name="description" content="AgentTeams 控制器仪表盘，管理 Workers、Teams、Managers 和基础设施" />',
    )
    .replaceAll(/\s*<meta name="(?:keywords|author)" content="[^"]*" \/>/g, '')
    .replace(
      /<link rel="icon" href="[^"]*" \/>/,
      `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${logo}" />`,
    );
}

export default defineConfig(async (config) => {
  const env = loadEnv(
    config?.mode ?? 'development',
    fileURLToPath(new URL('.', import.meta.url)),
    'VITE_',
  );
  const atStandalone = env.VITE_AT_STANDALONE === 'true';
  // AgentTeams 接口（`/api/*`）的开发代理：独立运行模式默认指向 mock 服务；
  // 宿主模式只有显式配置 VITE_AT_MOCK_TARGET 时才加。
  const atApiTarget =
    env.VITE_AT_MOCK_TARGET || (atStandalone ? 'http://127.0.0.1:8787' : '');

  return {
    application: {},
    vite: {
      define: agentTeamsDefine(env),
      plugins: atStandalone
        ? [
            {
              name: 'agentteams-standalone-html',
              transformIndexHtml: {
                handler: (html: string) => agentTeamsStandaloneHtml(html, env),
                order: 'pre' as const,
              },
            },
          ]
        : [],
      resolve: {
        alias: [
          {
            find: /^@\//,
            replacement: fileURLToPath(
              new URL('src/agentteams/', import.meta.url),
            ),
          },
          // AgentTeams 需要的 Tailwind 主题键（chart-* / status-* / sidebar-* /
          // shadow-card）并入宿主唯一的 Tailwind 根：该文件先引入宿主主题再追加，
          // 不改宿主已有的键。
          {
            find: /^@vben\/tailwind-config\/theme$/,
            replacement: fileURLToPath(
              new URL(
                'src/agentteams/styles/tailwind-theme.css',
                import.meta.url,
              ),
            ),
          },
        ],
      },
      server: {
        allowedHosts: true,
        proxy: {
          '/admin-api': {
            changeOrigin: true,
            rewrite: (path) => path.replace(/^\/admin-api/, ''),
            // mock代理目标地址
            target: 'http://localhost:48080/admin-api',
            ws: true,
          },
          ...(atApiTarget
            ? {
                '/api': {
                  changeOrigin: true,
                  target: atApiTarget,
                  ws: true,
                },
                // 服务端安装的插件（`/plugins/<id>/plugin.json` 与入口 JS）和 mock 控制面
                // 也走同源：会话 cookie 是 SameSite=Lax，插件入口用 import() 加载，
                // 跨源会丢 cookie / 触发 CORS。页面路由都在 `/agentteams/*` 下，不冲突。
                '/plugins/': {
                  changeOrigin: true,
                  target: atApiTarget,
                },
                '/__mock': {
                  changeOrigin: true,
                  target: atApiTarget,
                },
              }
            : {}),
        },
      },
    },
  };
});
