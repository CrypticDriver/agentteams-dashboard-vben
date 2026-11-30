import type { MockContext } from '../context';
import type { PluginFile } from '../state/slices/dashboard';
import type { Ctx, JsonObject } from '../types';

import { Buffer } from 'node:buffer';

import { unzipSync } from 'fflate';

import { binary, json, param, unauthorized } from '../http/respond';
import {
  AGENTTEAMS_REPOSITORY,
  DASHBOARD_REPOSITORY,
} from '../state/slices/dashboard';
import { isRecord } from '../types';

const MAX_PACKAGE_BYTES = 5 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 20 * 1024 * 1024;
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const SEMVER_HEAD = /^\d+\.\d+\.\d+/;
const EXTENSION_POINTS = [
  'sidebar-menu',
  'route',
  'dashboard-widget',
  'detail-panel',
  'toolbar',
];
const ENTRY_FALLBACKS = [
  'dist/main.js',
  'dist/index.js',
  'dist/main.mjs',
  'dist/index.mjs',
  'main.js',
  'index.js',
  'out/main.js',
  'build/main.js',
];

const CONTENT_TYPES: Record<string, string> = {
  css: 'text/css; charset=utf-8',
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json',
  map: 'application/json',
  mjs: 'text/javascript; charset=utf-8',
  png: 'image/png',
  svg: 'image/svg+xml',
};

/** 源 `PluginManifestError`：message 原样回给客户端（400）。 */
class PluginManifestError extends Error {}

function isPluginId(id: string): boolean {
  return ID_PATTERN.test(id);
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((x) => typeof x === 'string');
}

/** 源 `validateManifest`（不做 Dashboard 版本门槛：服务端安装路径没有传当前版本）。 */
function validateManifest(input: unknown): JsonObject & { id: string } {
  if (!isRecord(input)) {
    throw new PluginManifestError('plugin.json 必须是 JSON 对象');
  }
  const id = typeof input.id === 'string' ? input.id : '';
  if (!isPluginId(id)) {
    throw new PluginManifestError(
      'manifest.id 只能包含小写字母、数字、"-" 和 "_"',
    );
  }
  const version = trimmed(input.version);
  if (!SEMVER_HEAD.test(version)) {
    throw new PluginManifestError(
      `插件 ${id}: manifest.version 必须是语义化版本 (如 1.0.0)`,
    );
  }
  if (!isRecord(input.entry)) {
    throw new PluginManifestError(`插件 ${id}: manifest.entry 缺失`);
  }
  const dashboard = trimmed(input.entry.dashboard);
  if (!dashboard) {
    throw new PluginManifestError(
      `插件 ${id}: manifest.entry.dashboard 缺失（Dashboard 插件必须提供 JS 入口）`,
    );
  }

  const manifest: JsonObject & { id: string } = {
    id,
    name: trimmed(input.name) || id,
    version,
    entry: {
      dashboard,
      ...(typeof input.entry.backend === 'string'
        ? { backend: input.entry.backend }
        : {}),
    },
  };
  for (const key of [
    'apiVersion',
    'kind',
    'description',
    'author',
    'homepage',
  ]) {
    if (typeof input[key] === 'string') manifest[key] = input[key];
  }

  if (input.extensionPoints !== undefined) {
    if (!Array.isArray(input.extensionPoints)) {
      throw new PluginManifestError(`插件 ${id}: extensionPoints 必须是数组`);
    }
    for (const point of input.extensionPoints) {
      if (typeof point !== 'string' || !EXTENSION_POINTS.includes(point)) {
        throw new PluginManifestError(
          `插件 ${id}: 未知扩展点 "${String(point)}"，可选值: ${EXTENSION_POINTS.join(', ')}`,
        );
      }
    }
    manifest.extensionPoints = input.extensionPoints;
  }
  if (input.permissions !== undefined) {
    if (!isStringArray(input.permissions)) {
      throw new PluginManifestError(`插件 ${id}: permissions 必须是字符串数组`);
    }
    manifest.permissions = input.permissions;
  }
  if (input.dependencies !== undefined) {
    if (!isStringArray(input.dependencies)) {
      throw new PluginManifestError(
        `插件 ${id}: dependencies 必须是字符串数组`,
      );
    }
    manifest.dependencies = input.dependencies;
  }
  if (typeof input.dashboardVersion === 'string') {
    const range =
      input.dashboardVersion.trim() ||
      (trimmed(input.min_version) ? `>=${trimmed(input.min_version)}` : '');
    if (range) manifest.dashboardVersion = range;
  }
  if (typeof input.min_version === 'string') {
    manifest.min_version = input.min_version.trim();
  }
  return manifest;
}

/** 源 `installPluginPackage`：解包 → 找 plugin.json → 校验 → 检查条目 → 确认入口文件。 */
function unpackPlugin(bytes: Uint8Array): {
  files: Record<string, PluginFile>;
  manifest: JsonObject & { id: string };
} {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new PluginManifestError('上传的文件不是合法的 zip 插件包');
  }
  const names = Object.keys(entries).filter((name) => !name.endsWith('/'));
  // 最浅的那个 plugin.json 是清单（压缩包可能带一层目录）。
  const manifestName = names
    .filter((name) => name === 'plugin.json' || name.endsWith('/plugin.json'))
    .toSorted((a, b) => a.length - b.length)[0];
  if (manifestName === undefined) {
    throw new PluginManifestError('插件包中未找到 plugin.json');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      Buffer.from(entries[manifestName] ?? new Uint8Array()).toString('utf8'),
    ) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new PluginManifestError(`plugin.json 不是合法的 JSON: ${message}`);
  }
  const manifest = validateManifest(parsed);
  const id = manifest.id;

  // 与源一致：文件按压缩包内的条目路径原样落盘（带一层目录的包，清单就留在那层目录里，
  // 此时返回的 manifestUrl 取不到文件——这是源工程的行为，不在这里修正）。
  const files: Record<string, PluginFile> = {};
  let total = 0;
  for (const name of names) {
    if (name === '' || name.includes('\\')) {
      throw new PluginManifestError(
        `插件 ${id}: 压缩包内含非法条目名 "${name}"`,
      );
    }
    if (name.split('/').some((seg) => seg === '..' || seg.includes('\0'))) {
      throw new PluginManifestError(
        `插件 ${id}: 压缩包内含路径穿越条目 "${name}"`,
      );
    }
    const data = entries[name] ?? new Uint8Array();
    total += data.byteLength;
    if (total > MAX_EXPANDED_BYTES) {
      throw new PluginManifestError(`插件 ${id} 解压后超过大小限制（20MB）`);
    }
    files[name.split('/').filter(Boolean).join('/')] = {
      base64: Buffer.from(data).toString('base64'),
      size: data.byteLength,
    };
  }

  const entry = isRecord(manifest.entry) ? manifest.entry : {};
  const declared = String(entry.dashboard).replace(/^\.\//, '');
  if (!files[declared]) {
    const fallback = ENTRY_FALLBACKS.find((candidate) => files[candidate]);
    if (fallback === undefined) {
      throw new PluginManifestError(
        `插件 ${id}: 入口文件 "${declared}" 不在插件包中，且未找到构建产物（${ENTRY_FALLBACKS.join(' / ')}）。请先执行 vite build 后打包 dist/ 与 plugin.json。`,
      );
    }
    // 源：把入口改写成找到的构建产物，并重写 plugin.json。
    manifest.entry = { ...entry, dashboard: fallback };
    const rewritten = Buffer.from(
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    files['plugin.json'] = {
      base64: rewritten.toString('base64'),
      size: rewritten.byteLength,
    };
  }
  return { manifest, files };
}

/**
 * `/api/dashboard/{runtime,plugins,plugins/:id,theme,latest-versions}`、`/api/dashboard-build`
 * （盘点 05 §3），外加插件静态文件 `/plugins/:id/*`（源工程由 Next 的 public 目录提供）。
 */
export function register(ctx: MockContext): void {
  const { api, state } = ctx;

  const manifestUrl = (id: string): string =>
    `${ctx.options.basePath}/plugins/${id}/plugin.json`;

  /** 插件管理的门槛：已登录 + 管理员（级别 3）。 */
  const requireAdmin = (c: Ctx): null | Response => {
    const identity = ctx.identity(c);
    if (!identity) return unauthorized(c);
    if ((identity.level ?? 1) < 3) {
      return json(c, { error: 'Forbidden: admin (L3) required' }, 403);
    }
    return null;
  };

  api.get(
    '/api/dashboard/runtime',
    (c) => {
      const startedAt = state.dashboard.startedAtMs;
      return json(c, {
        repository: DASHBOARD_REPOSITORY,
        version: state.dashboard.build.version,
        uptimeSeconds: Math.max(
          0,
          Math.floor((ctx.clock.now() - startedAt) / 1000),
        ),
        startedAt: new Date(startedAt).toISOString(),
      });
    },
    { name: 'dashboard.runtime' },
  );

  api.get(
    '/api/dashboard-build',
    (c) =>
      json(
        c,
        {
          buildId: state.dashboard.build.buildId,
          builtAt: state.dashboard.build.builtAt,
          version: state.dashboard.build.version,
        },
        200,
        { 'cache-control': 'no-store' },
      ),
    { name: 'dashboard-build' },
  );

  api.get(
    '/api/dashboard/latest-versions',
    (c) =>
      json(c, {
        agentteams: state.dashboard.latestVersions.agentteams,
        dashboard: state.dashboard.latestVersions.dashboard,
        repositories: {
          agentteams: AGENTTEAMS_REPOSITORY,
          dashboard: DASHBOARD_REPOSITORY,
        },
      }),
    { name: 'dashboard.latest-versions' },
  );

  api.get(
    '/api/dashboard/theme',
    (c) => {
      const theme = state.dashboard.theme;
      switch (theme.mode) {
        case 'config': {
          return json(c, {
            themes: theme.themes,
            defaultTheme: theme.defaultTheme,
            locked: theme.locked,
            ...(theme.warnings.length > 0 ? { warnings: theme.warnings } : {}),
          });
        }
        case 'env': {
          return json(c, {
            themes: [],
            defaultTheme: theme.defaultTheme,
            locked: theme.locked,
          });
        }
        case 'invalid': {
          return json(c, { error: 'theme.config.json is not valid JSON' }, 500);
        }
        case 'none': {
          return json(c, { error: 'no theme configuration' }, 404);
        }
      }
    },
    { name: 'dashboard.theme' },
  );

  api.get(
    '/api/dashboard/plugins',
    (c) => {
      if (!ctx.identity(c)) return unauthorized(c);
      const plugins = Object.keys(state.dashboard.plugins)
        .toSorted()
        .map((id) => ({ id, manifestUrl: manifestUrl(id) }));
      return json(c, { plugins });
    },
    { name: 'dashboard.plugins.list' },
  );

  api.post(
    '/api/dashboard/plugins',
    async (c) => {
      const denied = requireAdmin(c);
      if (denied) return denied;
      const contentType = c.req.header('content-type') ?? '';
      if (!contentType.includes('multipart/form-data')) {
        return json(c, { error: '请使用 multipart/form-data 上传插件包' }, 415);
      }
      let form: FormData;
      try {
        form = await c.req.raw.formData();
      } catch {
        return json(c, { error: '无法解析上传内容' }, 400);
      }
      const file = form.get('file');
      if (!(file instanceof File)) {
        return json(c, { error: '缺少 file 字段' }, 400);
      }
      c.set('logBody', {
        filename: file.name,
        content_type: file.type,
        size: file.size,
      });
      if (file.size === 0) return json(c, { error: '插件包是空文件' }, 400);
      if (file.size > MAX_PACKAGE_BYTES) {
        return json(c, { error: '插件包超过大小限制（5MB）' }, 413);
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        return json(c, { error: '读取插件包失败' }, 400);
      }
      try {
        const { files, manifest } = unpackPlugin(bytes);
        // 同 id 重装 = 整体替换（源先删目录再写）。
        state.dashboard.plugins[manifest.id] = {
          id: manifest.id,
          manifest,
          files,
        };
        return json(c, { manifestUrl: manifestUrl(manifest.id) });
      } catch (error) {
        if (error instanceof PluginManifestError) {
          return json(c, { error: error.message }, 400);
        }
        return json(c, { error: '上传插件包失败' }, 500);
      }
    },
    { name: 'dashboard.plugins.create' },
  );

  api.delete(
    '/api/dashboard/plugins/:id',
    (c) => {
      const denied = requireAdmin(c);
      if (denied) return denied;
      const id = param(c, 'id');
      if (!isPluginId(id)) return json(c, { error: '插件 id 非法' }, 400);
      // 幂等：没装过也回 ok。
      Reflect.deleteProperty(state.dashboard.plugins, id);
      return json(c, { ok: true });
    },
    { name: 'dashboard.plugins.delete' },
  );

  // 源工程里这是 Next 的 public 静态目录（不经任何鉴权）；前端按 manifestUrl 取清单与入口 JS。
  api.get(
    '/plugins/:id/:file{.+}',
    (c) => {
      const plugin = state.dashboard.plugins[param(c, 'id')];
      const name = param(c, 'file').replace(/\/+$/, '');
      const file = plugin?.files[name];
      if (!file) return json(c, { error: 'Not Found' }, 404);
      const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
      return binary(c, Buffer.from(file.base64, 'base64'), {
        'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
    },
    { name: 'dashboard.plugins.static' },
  );
}
