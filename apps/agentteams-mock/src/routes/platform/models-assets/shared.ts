import type { MockContext } from '../../../context';
import type { AssetsSlice } from '../../../state/slices/assets';
import type { StorageState } from '../../../state/slices/assets/object-store';
import type { ModelsSlice } from '../../../state/slices/models';
import type { Ctx } from '../../../types';

import { json, text } from '../../../http/respond';

/** 源 `SKILL_NAME_PATTERN` / `MCP_NAME_PATTERN`（两处同一个正则）。 */
const NAME_PATTERN = /^[A-Za-z0-9][\w.-]*$/;

/** 源 `isValidNameSegment`：非空、不是 `.` / `..`、不含斜杠、符合命名正则。 */
export function isValidName(name: string): boolean {
  if (!name || name === '.' || name === '..') return false;
  if (name.includes('/') || name.includes('\\')) return false;
  return NAME_PATTERN.test(name);
}

export function assetsOf(ctx: MockContext): AssetsSlice {
  return ctx.state.assets;
}

export function modelsOf(ctx: MockContext): ModelsSlice {
  return ctx.state.models;
}

export function storageOf(ctx: MockContext): StorageState {
  return ctx.state.assets.storage;
}

/** 源 `getMinioBucket()` 为空时 MCP / 技能路由的统一回答。 */
export function minioUnconfigured(c: Ctx): Response {
  return json(c, { error: 'MinIO 未配置' }, 503);
}

/**
 * 旧 Controller 没有某个端点时的回答：Go mux 的纯文本 404，
 * `proxyToAgentTeams` 对非 JSON 的上游响应原样透传（含 content-type）。
 */
export function upstreamNotFound(c: Ctx): Response {
  return text(c, '404 page not found\n', 404);
}

export function isoNow(ctx: MockContext): string {
  return new Date(ctx.clock.now()).toISOString();
}

export function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
