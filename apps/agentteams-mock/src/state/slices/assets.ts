import type { SeedEnv } from '../seed-env';
import type { AssetsSlice } from './assets/types';

import { seedAssetsSlice } from './assets/seed';

/**
 * 盘点 04 B–D 组：MCP 登记表与部署目录、技能中心、对象存储（桶级）。
 *
 * - `storage`：内存版 MinIO（`assets/object-store.ts`）。MCP 登记项、技能元数据与文件、
 *   Nacos 配置、内置技能都是里面的对象，所以桶浏览器与各业务接口看到的是同一份数据。
 * - `mcp`：部署目录（#9）要用的 Worker 接入关系、`trusted` 名单，以及连接测试的端点行为。
 * - `skills`：远端 Nacos 注册中心的内容与全量同步的版本缓存。
 *
 * 别的域要往桶里放对象（如 `POST /packages` 写 `agents/global/skills/**`）时，
 * 用 `assets/object-store.ts` 导出的 `putObject` / `getObject` / `listKeys`，不要直接改结构。
 */
export function seedAssets(env: SeedEnv): AssetsSlice {
  return seedAssetsSlice(env);
}

export type {
  BucketRecord,
  PresignGrant,
  StorageState,
  StoredObject,
} from './assets/object-store';
export type {
  AssetsSlice,
  McpEndpoint,
  McpServerConfig,
  McpState,
  NacosConfig,
  NacosRemoteSkill,
  SkillEntry,
  SkillsState,
} from './assets/types';
