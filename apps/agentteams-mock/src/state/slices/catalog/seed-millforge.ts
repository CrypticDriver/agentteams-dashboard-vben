import type {
  CatalogSlice,
  MillforgeModuleEntry,
  MillforgePack,
  MillforgePackIndex,
  MillforgeVersion,
} from './types';

import { createHash } from 'node:crypto';

const DAY = 86_400_000;

export const MILLFORGE_REPO = 'LUOSENGWA/millforge';

export function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/** 源 `PUT /millforge/source` 的派生规则：自定义 URL 优先，否则按 kind + repo 拼。 */
export function resolveSourceUrl(
  kind: string,
  repo: string,
  customUrl: string,
): string {
  if (customUrl !== '') return customUrl;
  const host = kind === 'gitcode' ? 'gitcode.com' : 'github.com';
  return `https://${host}/${repo}.git`;
}

/** 包名取仓库路径的最后一段（去掉 `.git`）。 */
export function packNameOf(url: string): string {
  const trimmed = url.replace(/\/+$/, '').replace(/\.git$/, '');
  const name = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  return /^(?!\.+$)[\w.-]+$/.test(name) ? name : 'pack';
}

function artifact(name: string, digest: string): MillforgeVersion {
  return { artifacts: [{ name, sha256: digest }] };
}

const BRIDGE = 'qwenpaw-qwencode-bridge';

/** 三个通道各一份索引；五种模块状态都在 beta 里（盘点 03 §11.12）。 */
function seedIndex(): Record<string, Record<string, MillforgeModuleEntry>> {
  return {
    beta: {
      teamharness: {
        kind: 'plugin',
        latest: '0.2.0',
        versions: {
          '0.1.0': artifact('a.zip', 'a'),
          '0.2.0': artifact('b.zip', 'b'),
        },
      },
      'up-to-date-mod': {
        kind: 'plugin',
        latest: '1.0.0',
        versions: { '1.0.0': artifact('c.zip', 'c') },
      },
      'inconsistent-mod': {
        kind: 'plugin',
        latest: '0.2.0',
        versions: {
          '0.1.0': artifact('d1.zip', 'd1'),
          '0.2.0': artifact('d2.zip', 'd2'),
        },
      },
      'agentteams-matrix': {
        kind: 'bundle',
        pluginId: 'agentteams-matrix-channel',
        latest: '0.1.0',
        versions: { '0.1.0': artifact('e.zip', 'e') },
      },
      'no-latest-mod': { kind: 'plugin', latest: null },
      looprunner: { kind: 'runner', latest: null, note: 'reserved' },
      [BRIDGE]: {
        kind: 'plugin',
        pluginId: 'qwen-code-bridge',
        latest: '0.2.0',
        versions: { '0.2.0': artifact(`${BRIDGE}-0.2.0.zip`, 'f2') },
      },
    },
    stable: {
      teamharness: {
        kind: 'plugin',
        latest: '0.1.0',
        versions: { '0.1.0': artifact('a.zip', 'a') },
      },
      'up-to-date-mod': {
        kind: 'plugin',
        latest: '1.0.0',
        versions: { '1.0.0': artifact('c.zip', 'c') },
      },
      [BRIDGE]: {
        kind: 'plugin',
        pluginId: 'qwen-code-bridge',
        latest: '0.3.0',
        versions: {
          '0.3.0': artifact(`${BRIDGE}-0.3.0.zip`, 'f'),
          // 缺制品 → 下拉里「不可用」。
          '0.2.5': {},
          '0.2.0': artifact(`${BRIDGE}-0.2.0.zip`, 'f2'),
          '0.1.0': {
            ...artifact(`${BRIDGE}-0.1.0.zip`, 'f1'),
            deprecated: true,
          },
        },
      },
    },
    alpha: {
      teamharness: {
        kind: 'plugin',
        latest: '0.3.0-alpha.1',
        versions: { '0.3.0-alpha.1': artifact('a3.zip', 'a3') },
      },
      [BRIDGE]: { kind: 'plugin', pluginId: 'qwen-code-bridge', latest: null },
    },
  };
}

function seedPackIndex(): MillforgePackIndex {
  return {
    skeletons: [
      { id: 'leader', file: 'skeletons/leader.md', budget: '200' },
      { id: 'worker', file: 'skeletons/worker.md', budget: '200' },
      { id: 'critic', file: 'skeletons/critic.md', budget: '150' },
    ],
    industry: [
      { id: 'software', file: 'industry/software.md' },
      { id: 'finance', file: 'industry/finance.md' },
    ],
    domain: [
      { id: 'frontend', file: 'domain/frontend.md', industry: 'software' },
      { id: 'backend', file: 'domain/backend.md', industry: 'software' },
      {
        id: 'risk-control',
        file: 'domain/risk-control.md',
        industry: 'finance',
      },
    ],
    fragments: [
      {
        id: 'core/baseline',
        file: 'fragments/core/baseline.md',
        applies_to: 'all',
      },
    ],
    teams: [
      {
        id: 'web-squad',
        name: 'Web 交付小队',
        industry: 'software',
        members: { leader: '1', workers: '2', critic: '1' },
        domains: 'frontend,backend',
        source: 'curated',
        experimental: 'false',
      },
      // experimental + llm 来源 → 选项后缀「 · 实验」。
      {
        id: 'risk-lab',
        name: '风控实验组',
        industry: 'finance',
        members: { leader: '1', workers: '1', critic: '0' },
        domains: 'risk-control',
        source: 'llm',
        experimental: 'true',
      },
      // 领域不属于所选行业 → 警告并清空 domains。
      {
        id: 'mismatch-squad',
        name: '领域不匹配示例',
        industry: 'finance',
        members: { leader: '1', workers: '3', critic: '0' },
        domains: 'frontend',
        source: 'curated',
        experimental: 'false',
      },
    ],
  };
}

/** `POST /millforge/import` 生成的包也用这份文件表。 */
export function seedPackFiles(): Record<string, string> {
  return {
    'skeletons/leader.md':
      '# Leader skeleton\n你是团队负责人，负责拆解与验收。\n',
    'skeletons/worker.md': '# Worker skeleton\n你是执行成员，按任务卡交付。\n',
    'skeletons/critic.md': '# Critic skeleton\n你是评审，只提问题不改代码。\n',
    'industry/software.md': '# 软件行业\n',
    'industry/finance.md': '# 金融行业\n',
    'domain/frontend.md': '# 前端领域\n',
    'domain/backend.md': '# 后端领域\n',
    'domain/risk-control.md': '# 风控领域\n',
    'fragments/core/baseline.md': '# 基线片段\n',
  };
}

export function importedPackIndex(): MillforgePackIndex {
  return seedPackIndex();
}

function seedPacks(bootMs: number): MillforgePack[] {
  return [
    {
      pack: 'millforge',
      meta: {
        url: `https://github.com/${MILLFORGE_REPO}.git`,
        ref: 'main',
        commit: 'abcdef1234567',
        imported_at: new Date(bootMs - 7 * DAY).toISOString(),
      },
      index: seedPackIndex(),
      parse_error: null,
    },
    // INDEX 解析失败的包：选项带「（INDEX 解析失败）」，不会被自动选中。
    {
      pack: 'broken-pack',
      meta: {
        url: 'https://example.test/broken-pack.git',
        ref: 'main',
        commit: '0123456789abc',
        imported_at: new Date(bootMs - 30 * DAY).toISOString(),
      },
      index: null,
      parse_error: 'INDEX.yaml: line 12: mapping values are not allowed here',
    },
  ];
}

export function seedMillforge(
  bootMs: number,
  empty: boolean,
): CatalogSlice['millforge'] {
  const source = {
    kind: 'github',
    repo: MILLFORGE_REPO,
    custom_url: '',
    resolved_url: resolveSourceUrl('github', MILLFORGE_REPO, ''),
  };
  if (empty) {
    return {
      source,
      packs: [],
      packFiles: {},
      builds: {},
      injections: [],
      index: {},
      indexSupported: true,
      connectorReachable: true,
      nextBuildId: 1,
      nextInjectionId: 1,
    };
  }
  return {
    source,
    packs: seedPacks(bootMs),
    packFiles: { millforge: seedPackFiles() },
    builds: {},
    // 一成一败的历史记录；prev_sha256 对应 resources.soulBackups['alpha-lead']。
    injections: [
      {
        id: 'i-1',
        at: new Date(bootMs - DAY).toISOString(),
        build_id: 'b-seed-0001',
        team: 'alpha',
        partial: true,
        souls: [
          {
            worker: 'alpha-lead',
            role_id: 'lead-role',
            status: 'ok',
            verified: true,
            mode: 'overwrite',
            prev_sha256: sha256('old soul'),
          },
          {
            worker: 'coder',
            role_id: 'worker-role',
            status: 'error',
            error: 'soul write failed: worker coder returned HTTP 502',
            mode: 'apply',
          },
        ],
        created: [],
        core_skill: { status: 'skipped' },
      },
    ],
    index: seedIndex(),
    indexSupported: true,
    connectorReachable: true,
    nextBuildId: 1,
    nextInjectionId: 2,
  };
}
