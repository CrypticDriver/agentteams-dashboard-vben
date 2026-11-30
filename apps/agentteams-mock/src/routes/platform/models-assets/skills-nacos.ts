import type { MockContext } from '../../../context';
import type { NacosConfig } from '../../../state/slices/assets';
import type { JsonObject } from '../../../types';
import type { SkillRow } from './skill-store';

import { json, param, readJson } from '../../../http/respond';
import { MINIO_NOT_CONFIGURED } from '../../../state/slices/assets/object-store';
import { isRecord } from '../../../types';
import {
  assetsOf,
  asString,
  isoNow,
  isValidName,
  minioUnconfigured,
  storageOf,
} from './shared';
import {
  cacheSkillContent,
  ensureSkillsBucket,
  fetchRemoteSkill,
  listRemoteSkills,
  listSkillRows,
  maskNacosConfig,
  NACOS_PASSWORD_MASK,
  readNacosConfig,
  readSkill,
  saveSkill,
  serveZip,
  writeNacosConfig,
  zipSkillFiles,
} from './skill-store';

const HEARTBEAT_MS = 15_000;
const NACOS_URL_PATTERN = /^nacos:\/\/[\w.-]+(?::\d+)?\/[\w.-]+$/;
const NACOS_URL_PARTS = /^nacos:\/\/[^/]+\/.+$/;

type SyncListener = (event: JsonObject) => void;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** 源 `syncNacosSkills` 里给同步进来的技能起的 `sourceAlias`。 */
function sourceAliasOf(config: NacosConfig): string {
  return (
    config.alias ||
    config.namespace ||
    config.registryUrl
      .replace(/^nacos:\/\//, '')
      .split('/')
      .pop() ||
    config.registryUrl
  );
}

/**
 * 源 `syncNacosSkills`：只同步「元数据」（名字 / 描述 / 版本），不下载内容。
 * 返回这次新增或更新的条数，以及要写回去的配置（带同步结果）。
 */
function syncMetadata(
  ctx: MockContext,
  config: NacosConfig,
): { saved: number; updatedConfig: NacosConfig } {
  const now = isoNow(ctx);
  const failed = (lastSyncError: string) => ({
    saved: 0,
    updatedConfig: {
      ...config,
      lastSyncAt: now,
      lastSyncStatus: 'error',
      lastSyncError,
    },
  });
  if (!NACOS_URL_PARTS.test(config.registryUrl)) {
    return failed('无效的 Nacos URL 格式');
  }
  let remote;
  try {
    remote = listRemoteSkills(ctx);
  } catch (error) {
    return failed(errorMessage(error, 'Nacos 连接失败'));
  }

  ensureSkillsBucket(ctx);
  const existing = new Map<string, SkillRow>();
  for (const row of listSkillRows(ctx)) existing.set(row.name, row);
  const sourceAlias = sourceAliasOf(config);

  let saved = 0;
  for (const item of remote) {
    const current = existing.get(item.name);
    if (!current) {
      saveSkill(ctx, {
        name: item.name,
        description: item.description,
        source: 'nacos',
        sourceAlias,
        nacosVersion: item.version,
        createdAt: now,
        updatedAt: now,
        fileCount: 0,
      });
      saved += 1;
      continue;
    }
    if (current.source !== 'nacos') {
      // 同名的自定义技能不动内容，只刷新来源别名与时间；不计入同步数。
      saveSkill(ctx, { ...current, sourceAlias, updatedAt: now });
      continue;
    }
    const versionChanged =
      Boolean(item.version) && item.version !== current.nacosVersion;
    const descriptionChanged =
      Boolean(item.description) && item.description !== current.description;
    if (versionChanged || descriptionChanged) {
      saveSkill(ctx, {
        ...current,
        description: item.description || current.description,
        nacosVersion: item.version ?? current.nacosVersion,
        sourceAlias,
        updatedAt: now,
      });
      saved += 1;
    }
  }

  const updatedConfig: NacosConfig = {
    ...config,
    lastSyncAt: now,
    lastSyncStatus: 'success',
  };
  Reflect.deleteProperty(updatedConfig, 'lastSyncError');
  return { saved, updatedConfig };
}

/** 盘点 04 C 组里 Nacos 相关的接口（#22–#28）。必须先于 `/skills/:name` 注册。 */
export function registerSkillsNacos(ctx: MockContext): void {
  const { api } = ctx;

  // 同步事件的订阅者是连接级的东西，不进状态；reset 时把还开着的流全部关掉。
  const listeners = new Set<SyncListener>();
  const closers = new Set<() => void>();
  ctx.onReset(() => {
    for (const close of closers) close();
  });
  const emit = (event: JsonObject) => {
    for (const listener of listeners) listener(event);
  };

  /** 源 `nacosSyncEngine.syncSkill`：版本没变就跳过，变了就下载并覆盖缓存。 */
  const syncSkill = (
    config: NacosConfig,
    skillName: string,
    version: string,
  ): boolean => {
    const { versionCache } = assetsOf(ctx).skills;
    const cached = Object.hasOwn(versionCache, skillName)
      ? versionCache[skillName]
      : undefined;
    if (cached === version) {
      emit({
        type: 'skill-unchanged',
        skillName,
        version,
        timestamp: ctx.clock.now(),
        message: `技能 "${skillName}" 无更新`,
      });
      return false;
    }
    try {
      const fetched = fetchRemoteSkill(ctx, skillName, config);
      cacheSkillContent(ctx, fetched.resolvedName || skillName, fetched.files);
      versionCache[skillName] = version;
      emit({
        type: 'skill-updated',
        skillName,
        version,
        timestamp: ctx.clock.now(),
        message: `技能 "${skillName}" 已更新到 ${version}`,
      });
      return true;
    } catch (error) {
      emit({
        type: 'skill-failed',
        skillName,
        version,
        timestamp: ctx.clock.now(),
        message: `技能 "${skillName}" 同步失败: ${errorMessage(error, 'unknown')}`,
      });
      throw error;
    }
  };

  /** 源 `nacosSyncEngine.fullSync`。 */
  const fullSync = (config: NacosConfig) => {
    emit({
      type: 'full-sync-start',
      timestamp: ctx.clock.now(),
      message: '开始全量同步',
    });
    if (!NACOS_URL_PARTS.test(config.registryUrl)) {
      throw new Error('Nacos URL 格式无效');
    }
    let downloaded = 0;
    let skipped = 0;
    let failed = 0;
    for (const item of listRemoteSkills(ctx)) {
      // 没有 latest 版本标签的技能直接算跳过，不发事件。
      if (!item.version) {
        skipped += 1;
        continue;
      }
      try {
        if (syncSkill(config, item.name, item.version)) downloaded += 1;
        else skipped += 1;
      } catch {
        failed += 1;
      }
    }
    emit({
      type: 'full-sync-end',
      timestamp: ctx.clock.now(),
      message: '全量同步完成',
      synced: downloaded,
      skipped,
      failed,
    });
    return { downloaded, skipped, failed };
  };

  // #23
  api.get(
    '/api/agentteams/skills/nacos/config',
    (c) => {
      const denied = ctx.rbac.levelOnly(
        c,
        'view',
        'skill.nacos.config',
        'config',
      );
      if (denied) return denied;
      const config = readNacosConfig(ctx);
      return json(c, { config: config ? maskNacosConfig(config) : null });
    },
    { name: 'skills.nacos.config.get' },
  );

  // #24 —— 保存即整份覆盖，上一次的同步结果（lastSync*）一并清掉。
  api.put(
    '/api/agentteams/skills/nacos/config',
    async (c) => {
      const denied = ctx.rbac.levelOnly(
        c,
        'update',
        'skill.nacos.config',
        'config',
      );
      if (denied) return denied;
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: '请求体格式错误' }, 400);
      const registryUrl = asString(body.registryUrl);
      if (!NACOS_URL_PATTERN.test(registryUrl)) {
        return json(
          c,
          {
            error:
              'Nacos 注册中心 URL 格式无效（须为 nacos://host[:port]/namespace 格式）',
          },
          400,
        );
      }
      if (!storageOf(ctx).configured) {
        return json(c, { error: MINIO_NOT_CONFIGURED }, 500);
      }
      // 传回掩码占位符 = 没改密码，沿用已存的。
      let password = asString(body.password) || undefined;
      if (password === NACOS_PASSWORD_MASK) {
        password = readNacosConfig(ctx)?.password;
      }
      const config: NacosConfig = {
        registryUrl,
        namespace: asString(body.namespace) || 'public',
        protocol: asString(body.protocol) || 'http',
        apiPrefix: asString(body.apiPrefix) || '/nacos',
        mode: asString(body.mode) || 'services',
      };
      const alias = asString(body.alias);
      const username = asString(body.username);
      if (alias) config.alias = alias;
      if (username) config.username = username;
      if (password) config.password = password;
      writeNacosConfig(ctx, config);
      return json(c, { success: true, config: maskNacosConfig(config) });
    },
    { name: 'skills.nacos.config.update' },
  );

  // #25 —— SSE：全量同步的进度事件；每 15 秒一条心跳注释。
  api.get(
    '/api/agentteams/skills/nacos/events',
    (c) => {
      const encoder = new TextEncoder();
      const { signal } = c.req.raw;
      let close = () => {};
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (chunk: string) => {
            try {
              controller.enqueue(encoder.encode(chunk));
            } catch {
              // 连接已经关了
            }
          };
          const listener: SyncListener = (event) => {
            send(`data: ${JSON.stringify(event)}\n\n`);
          };
          let heartbeat: NodeJS.Timeout | undefined;
          const beat = () => {
            heartbeat = ctx.timers.set(() => {
              send(': heartbeat\n\n');
              beat();
            }, HEARTBEAT_MS);
          };
          close = () => {
            if (!closers.delete(close)) return;
            listeners.delete(listener);
            ctx.timers.clear(heartbeat);
            try {
              controller.close();
            } catch {
              // 已经关了
            }
          };
          listeners.add(listener);
          closers.add(close);
          beat();
          signal.addEventListener('abort', close);
        },
        cancel() {
          close();
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    },
    { name: 'skills.nacos.events' },
  );

  // #26 —— 全量同步：逐个比版本、下载内容到 skills 桶（不动元数据与 lastSync*）。
  api.post(
    '/api/agentteams/skills/nacos/full-sync',
    (c) => {
      const denied = ctx.rbac.levelOnly(
        c,
        'update',
        'skill.nacos',
        'full-sync',
      );
      if (denied) return denied;
      const config = readNacosConfig(ctx);
      if (!config) return json(c, { error: 'Nacos 未配置' }, 400);
      try {
        return json(c, { success: true, ...fullSync(config) });
      } catch (error) {
        return json(c, { error: errorMessage(error, '同步失败') }, 502);
      }
    },
    { name: 'skills.nacos.fullSync' },
  );

  // #27
  api.get(
    '/api/agentteams/skills/nacos/status',
    (c) => {
      const config = readNacosConfig(ctx);
      const { versionCache } = assetsOf(ctx).skills;
      return json(c, {
        nacosConfigured: Boolean(config),
        lastSyncAt: config?.lastSyncAt ?? null,
        lastSyncStatus: config?.lastSyncStatus ?? null,
        versionCacheSize: Object.keys(versionCache).length,
        versionCache,
      });
    },
    { name: 'skills.nacos.status' },
  );

  // #28 —— 元数据同步；连不上注册中心也回 200，失败原因记在配置的 lastSyncError 里。
  api.post(
    '/api/agentteams/skills/nacos/sync',
    (c) => {
      const denied = ctx.rbac.levelOnly(c, 'update', 'skill.nacos', 'sync');
      if (denied) return denied;
      const config = readNacosConfig(ctx);
      if (!config) return json(c, { error: 'Nacos 未配置' }, 400);
      if (!config.registryUrl) {
        return json(c, { error: 'Nacos 注册中心地址未配置' }, 400);
      }
      const { saved, updatedConfig } = syncMetadata(ctx, config);
      writeNacosConfig(ctx, updatedConfig);
      return json(c, {
        success: true,
        synced: saved,
        // 源如此：按「同步前」有没有 lastSyncAt 决定，首次同步恒为 0。
        totalNacos: config.lastSyncAt ? saved : 0,
      });
    },
    { name: 'skills.nacos.sync' },
  );

  // #22 —— 只服务 Nacos 来源的技能：有缓存用缓存，没有就现拉并缓存。
  api.get(
    '/api/agentteams/skills/nacos/:name/download',
    (c) => {
      const name = param(c, 'name');
      if (!isValidName(name)) return json(c, { error: '非法技能名称' }, 400);
      if (!storageOf(ctx).configured) return minioUnconfigured(c);
      const config = readNacosConfig(ctx);
      if (!config) return json(c, { error: 'Nacos 未配置' }, 400);
      const metadata = readSkill(ctx, name);
      if (!metadata) return json(c, { error: '技能不存在' }, 404);
      if (metadata.source !== 'nacos') {
        return json(c, { error: '此接口仅用于下载 Nacos 来源的技能' }, 400);
      }
      const cached = zipSkillFiles(ctx, name);
      if (cached) return serveZip(c, name, cached);
      let fetched;
      try {
        fetched = fetchRemoteSkill(ctx, name, config);
      } catch (error) {
        return json(c, { error: errorMessage(error, 'Nacos 下载失败') }, 502);
      }
      cacheSkillContent(ctx, name, fetched.files);
      return serveZip(c, name, fetched.zipBytes);
    },
    { name: 'skills.nacos.download' },
  );
}
