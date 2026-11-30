import type { SeedEnv } from '../../seed-env';
import type { BucketRecord, StoredObject } from './object-store';
import type {
  AssetsSlice,
  McpServerConfig,
  NacosConfig,
  SkillEntry,
} from './types';

import { seedObjects as workerRuntimeObjects } from '../worker-runtime/fixtures';
import { encodeText } from './object-store';
import {
  GLOBAL_SKILLS_PREFIX,
  MCP_REGISTRY_PREFIX,
  NACOS_CONFIG_KEY,
  SKILLS_BUCKET,
  SKILLS_METADATA_PREFIX,
} from './types';

export const MAIN_BUCKET = 'agentteams-fs';

/**
 * 盘点 04 §4.3–§4.5 的时间都是写死的 2026-10 / 2026-11。种子时间要相对 `bootMs`
 * （state/index.ts 的约定），所以整体平移：盘点里的 `2026-11-21T00:00:00Z` 对齐到启动时刻，
 * 先后次序与间隔不变。
 */
const INVENTORY_NOW = Date.parse('2026-11-21T00:00:00.000Z');

type Clock = (inventoryIso: string) => string;

function text(value: string, contentType: string, at: string): StoredObject {
  return { base64: encodeText(value), contentType, lastModified: at };
}

function jsonObject(value: unknown, at: string): StoredObject {
  return text(JSON.stringify(value, null, 2), 'application/json', at);
}

function mcpRegistry(at: Clock): McpServerConfig[] {
  return [
    {
      name: 'filesystem-sse',
      url: 'http://mcp-fs.internal:9000/sse',
      transport: 'sse',
      type: 'sse-proxy',
      timeout: 30,
      headers: { Authorization: 'Bearer fs-token' },
      description: '团队共享盘只读访问',
      createdAt: at('2026-10-02T03:10:00.000Z'),
      updatedAt: at('2026-10-20T08:00:00.000Z'),
    },
    {
      name: 'flaky-search',
      url: 'http://mcp-unreachable.internal:8080/mcp',
      transport: 'streaminghttp',
      type: 'rest-to-mcp',
      timeout: 5,
      description: '检索服务（用于演示连接失败）',
      createdAt: at('2026-11-05T01:00:00.000Z'),
      updatedAt: at('2026-11-05T01:00:00.000Z'),
    },
    {
      name: 'github-mcp',
      url: 'https://mcp.example.com/github',
      transport: 'streaminghttp',
      type: 'streamable-http-proxy',
      description: 'GitHub 代码与 PR',
      createdAt: at('2026-09-18T06:00:00.000Z'),
      updatedAt: at('2026-09-18T06:00:00.000Z'),
    },
  ];
}

interface SeedSkill {
  entry: SkillEntry;
  files: Record<string, string>;
}

function skillSeeds(at: Clock): SeedSkill[] {
  return [
    {
      entry: {
        name: 'deploy-checklist',
        description: '上线前检查清单',
        source: 'custom',
        version: '1.2.0',
        createdAt: at('2026-10-01T02:00:00.000Z'),
        updatedAt: at('2026-11-12T09:30:00.000Z'),
        fileCount: 3,
      },
      files: {
        'SKILL.md':
          '---\nname: deploy-checklist\ndescription: 上线前检查清单\n---\n\n# 上线前检查清单\n\n1. 确认变更单已审批\n2. 运行 scripts/check.sh\n3. 确认回滚方案\n',
        'README.md': '# deploy-checklist\n\n发布前由 Worker 逐项执行。\n',
        'scripts/check.sh': '#!/bin/sh\nset -e\necho "preflight ok"\n',
      },
    },
    {
      entry: {
        name: 'release-notes',
        description: '',
        source: 'custom',
        createdAt: at('2026-11-15T06:00:00.000Z'),
        updatedAt: at('2026-11-15T06:00:00.000Z'),
        fileCount: 2,
      },
      files: {
        'SKILL.md':
          '---\nname: release-notes\n---\n\n# 生成发布说明\n\n按 templates/note.md 的结构汇总本次变更。\n',
        'templates/note.md': '## 新增\n\n## 修复\n\n## 已知问题\n',
      },
    },
    {
      entry: {
        name: 'nacos-code-review',
        description: '代码审查规范（Nacos 同步）',
        source: 'nacos',
        sourceAlias: 'corp-nacos',
        nacosVersion: '0.4.1',
        createdAt: at('2026-11-01T00:00:00.000Z'),
        updatedAt: at('2026-11-20T00:00:00.000Z'),
        fileCount: 2,
      },
      files: {
        'SKILL.md':
          '---\nname: nacos-code-review\ndescription: 代码审查规范（Nacos 同步）\n---\n\n# 代码审查规范\n\n参见 rules.md。\n',
        'rules.md': '- 禁止提交密钥\n- 公共接口必须有单测\n',
      },
    },
  ];
}

/** 主桶 `agents/global/skills/` 下的内置技能（Controller 随镜像下发）。 */
const GLOBAL_SKILLS: Record<string, Record<string, string>> = {
  'web-search': {
    'SKILL.md':
      '---\nname: web-search\ndescription: 联网检索并给出引用\n---\n\n# Web Search\n',
    'run.sh': '#!/bin/sh\n',
  },
  'deploy-checklist': {
    'SKILL.md':
      '---\nname: deploy-checklist\ndescription: 内置版上线检查（被同名自定义技能覆盖）\n---\n',
  },
};

/** 盘点 04 §4.5：桶浏览器的演示对象（文本 / 中文名 / 多级目录 / 二进制 / 敏感文件）。 */
function sharedObjects(at: Clock): Record<string, StoredObject> {
  return {
    'shared/README.md': text(
      '# 团队共享盘\n\n- docs/ 设计文档\n- images/ 图片素材\n- bin/ 二进制产物\n',
      'text/markdown',
      at('2026-11-10T08:00:00.000Z'),
    ),
    'shared/docs/设计方案.md': text(
      '# 设计方案\n\n## 背景\n\n登录链路改造。\n',
      'text/markdown',
      at('2026-11-12T03:00:00.000Z'),
    ),
    'shared/docs/api/openapi.json': text(
      '{"openapi":"3.0.0","info":{"title":"login","version":"1.0.0"},"paths":{}}\n',
      'application/json',
      at('2026-11-13T03:00:00.000Z'),
    ),
    'shared/images/logo.png': {
      base64:
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      contentType: 'image/png',
      lastModified: at('2026-11-14T03:00:00.000Z'),
    },
    'shared/bin/model.bin': {
      base64: 'AAECA/8AEAA=',
      contentType: 'application/octet-stream',
      lastModified: at('2026-11-15T03:00:00.000Z'),
    },
    'shared/package.lock': text(
      'lock\n',
      'text/plain',
      at('2026-11-15T04:00:00.000Z'),
    ),
    'agents/coder/openclaw.json': text(
      '{"token":"secret"}\n',
      'application/json',
      at('2026-11-16T04:00:00.000Z'),
    ),
    'agents/coder/notes/todo.txt': text(
      '1. 补单测\n2. 更新文档\n',
      'text/plain',
      at('2026-11-16T05:00:00.000Z'),
    ),
  };
}

const NACOS_CONFIG: NacosConfig = {
  registryUrl: 'nacos://nacos.corp.example:8848/public',
  namespace: 'public',
  alias: 'corp-nacos',
  protocol: 'http',
  apiPrefix: '/nacos',
  mode: 'skills',
  username: 'reader',
  password: 's3cret',
  lastSyncAt: '2026-11-20T00:00:00.000Z',
  lastSyncStatus: 'success',
};

function mainBucket(at: Clock, bootMs: number): BucketRecord {
  const objects = sharedObjects(at);
  // Worker / Team 文件区与 Worker 技能的种子对象（B4d 的夹具）启动时就在桶里：
  // 全新启动后直接打开桶浏览器即可见，不依赖先访问哪条文件路由。
  Object.assign(objects, workerRuntimeObjects(bootMs));
  for (const [skill, files] of Object.entries(GLOBAL_SKILLS)) {
    for (const [path, content] of Object.entries(files)) {
      objects[`${GLOBAL_SKILLS_PREFIX}${skill}/${path}`] = text(
        content,
        'application/octet-stream',
        at('2026-08-01T00:10:00.000Z'),
      );
    }
  }
  for (const config of mcpRegistry(at)) {
    objects[`${MCP_REGISTRY_PREFIX}${config.name}.json`] = jsonObject(
      config,
      config.updatedAt,
    );
  }
  const syncedAt = at(NACOS_CONFIG.lastSyncAt ?? '2026-11-20T00:00:00.000Z');
  objects[NACOS_CONFIG_KEY] = jsonObject(
    { nacos: { ...NACOS_CONFIG, lastSyncAt: syncedAt }, updatedAt: syncedAt },
    syncedAt,
  );
  return { creationDate: at('2026-08-01T00:00:00.000Z'), objects };
}

function skillsBucket(at: Clock): BucketRecord {
  const objects: Record<string, StoredObject> = {};
  for (const { entry, files } of skillSeeds(at)) {
    objects[`${SKILLS_METADATA_PREFIX}${entry.name}.json`] = jsonObject(
      entry,
      entry.updatedAt,
    );
    for (const [path, content] of Object.entries(files)) {
      objects[`${entry.name}/${path}`] = text(
        content,
        'application/octet-stream',
        entry.updatedAt,
      );
    }
  }
  return { creationDate: at('2026-08-01T00:00:05.000Z'), objects };
}

function emptyAssets(at: Clock): AssetsSlice {
  return {
    storage: {
      configured: true,
      mainBucket: MAIN_BUCKET,
      buckets: {
        [MAIN_BUCKET]: {
          creationDate: at('2026-08-01T00:00:00.000Z'),
          objects: {},
        },
      },
      presign: { nextId: 1, grants: {} },
    },
    mcp: {
      catalogSupported: true,
      trusted: [],
      workerRefs: {},
      workerSpecServers: {},
      endpoints: {},
    },
    skills: {
      nacosRemote: { reachable: true, error: 'fetch failed', skills: {} },
      versionCache: {},
    },
  };
}

export function seedAssetsSlice(env: SeedEnv): AssetsSlice {
  const at: Clock = (inventoryIso) =>
    new Date(
      env.bootMs - (INVENTORY_NOW - Date.parse(inventoryIso)),
    ).toISOString();
  const slice = emptyAssets(at);
  if (env.options.seed === 'empty') return slice;

  slice.storage.buckets = {
    [MAIN_BUCKET]: mainBucket(at, env.bootMs),
    [SKILLS_BUCKET]: skillsBucket(at),
    scratch: { creationDate: at('2026-11-10T00:00:00.000Z'), objects: {} },
  };
  slice.mcp = {
    catalogSupported: true,
    trusted: ['github-mcp'],
    // 接入关系从 Worker spec 的 `mcpServers` 派生（主表种子里 coder / reviewer / beta-lead /
    // night-owl / alpha-lead 各有声明）；这里只放「spec 之外额外加的」，缺省没有。
    workerRefs: {},
    workerSpecServers: {
      'legacy-search': {
        transport: 'sse',
        url: 'http://search.internal:8080/sse',
        timeout: 30,
      },
    },
    endpoints: {
      'http://mcp-fs.internal:9000/sse': {
        mode: 'ok',
        transport: 'sse',
        requiredAuthorization: 'Bearer fs-token',
        serverName: 'filesystem',
        latencyMs: 86,
      },
      'http://mcp-unreachable.internal:8080/mcp': {
        mode: 'unreachable',
        latencyMs: 35,
      },
      'https://mcp.example.com/github': {
        mode: 'ok',
        transport: 'streaminghttp',
        serverName: 'github-mcp-server',
        latencyMs: 132,
      },
    },
  };
  slice.skills = {
    nacosRemote: {
      reachable: true,
      error: 'fetch failed',
      skills: {
        'nacos-code-review': {
          description: '代码审查规范（Nacos 同步）',
          version: '0.4.2',
          files: {
            'SKILL.md':
              '---\nname: nacos-code-review\ndescription: 代码审查规范（Nacos 同步）\n---\n\n# 代码审查规范 v0.4.2\n',
          },
        },
        'nacos-incident-report': {
          description: '故障复盘报告模板',
          version: '1.0.0',
          files: {
            'SKILL.md':
              '---\nname: nacos-incident-report\ndescription: 故障复盘报告模板\n---\n\n# 故障复盘\n',
          },
        },
      },
    },
    versionCache: { 'nacos-code-review': '0.4.1' },
  };
  return slice;
}
