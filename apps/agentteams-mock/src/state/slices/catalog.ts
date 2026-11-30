import type { SeedEnv } from '../seed-env';
import type { CatalogSlice } from './catalog/types';

import { seedMillforge } from './catalog/seed-millforge';

/**
 * 盘点 03 §9.2–9.5：agentspecs（Nacos Agent 目录）与 millforge
 * （发布索引、source、packs、builds、injections）。
 *
 * 开关都在本 slice 里，用 `PATCH /__mock/state/catalog` 切：
 * `agentspecs.nacosConfigured`、`agentspecs.note`、`millforge.connectorReachable`、
 * `millforge.indexSupported`。
 */
export function seedCatalog(env: SeedEnv): CatalogSlice {
  const empty = env.options.seed === 'empty';
  const from = 'github.com/example/repo';
  return {
    agentspecs: {
      nacosConfigured: true,
      note: '',
      items: empty
        ? []
        : [
            {
              name: 'zk-steward',
              description: '知识库管家',
              version: '0.0.1',
              from,
              scope: 'PUBLIC',
            },
            // version 为空 →「该模板缺少版本信息，仅预填名称」。
            {
              name: 'draft-agent',
              description: '尚未发布版本的模板',
              version: '',
              from,
              scope: 'PUBLIC',
            },
          ],
      detail: empty
        ? {}
        : {
            'zk-steward@0.0.1': {
              name: 'zk-steward',
              image: 'hiclaw/worker-agent:latest',
              runtime: 'openclaw',
              soul: '## 你的身份\n结构优先',
              description: '知识库管家',
              version: '0.0.1',
              from,
            },
          },
    },
    millforge: seedMillforge(env.bootMs, empty),
  };
}

export type {
  AgentSpecMapping,
  AgentSpecSummary,
  CatalogSlice,
  MillforgeBuild,
  MillforgeInjectEntry,
  MillforgeInjection,
  MillforgeModuleEntry,
  MillforgePack,
  MillforgePackIndex,
  MillforgeRole,
  MillforgeSource,
} from './catalog/types';
