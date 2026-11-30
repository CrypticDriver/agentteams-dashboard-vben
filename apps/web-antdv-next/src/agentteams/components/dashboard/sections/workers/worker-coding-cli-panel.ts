import type {
  CodingCliId,
  CodingCliProbeItem,
  SettingsObject,
  SettingsValue,
} from '@/lib/coding-cli-presets';

import { CODING_CLI_IDS, isRedacted } from '@/lib/coding-cli-presets';

export type LoadState = 'error' | 'loading' | 'ready' | 'unavailable';

export interface PanelMessage {
  kind: 'err' | 'ok';
  text: string;
}

export interface RedactedField {
  has_value: boolean;
  path: string[];
}

export const CLI_LABEL: Record<CodingCliId, string> = {
  'qwen-code': 'Qwen Code',
  opencode: 'OpenCode',
  qoder: 'Qoder',
};

export const SENTINEL = '***';
export const POLL_MS = 1500;
export const POLL_MAX_MS = 5 * 60 * 1000;
export const READ_ONLY_TEXT = '当前角色仅可查看，不能修改编码 CLI';

export function httpDetail(
  status: number,
  body: null | { error?: string; message?: string },
): string {
  if (status === 503) {
    return '当前部署模式不支持容器内安装与配置（embedded 才可执行）';
  }
  if (status === 502) return '无法在该 Worker 容器内执行管理命令';
  if (typeof body?.message === 'string' && body.message) return body.message;
  if (typeof body?.error === 'string' && body.error) return body.error;
  return `HTTP ${status}`;
}

export async function readError(res: Response): Promise<string> {
  let body: null | { error?: string; message?: string } = null;
  try {
    body = (await res.json()) as { error?: string; message?: string };
  } catch {
    /* non-JSON */
  }
  return httpDetail(res.status, body);
}

function ingestProbeItem(
  item: unknown,
  into: Map<string, CodingCliProbeItem>,
): void {
  if (!item || typeof item !== 'object') return;
  const o = item as Record<string, unknown>;
  const auth = o.auth as undefined | { configured?: boolean };
  let id = '';
  if (typeof o.id === 'string') id = o.id;
  else if (typeof o.name === 'string') id = o.name;
  if (!id) return;
  into.set(id, {
    id: id as CodingCliId,
    installed: o.installed === true,
    version: typeof o.version === 'string' ? o.version : undefined,
    auth_configured:
      auth?.configured === true ||
      o.auth_configured === true ||
      o.authConfigured === true,
  });
}

export function normalizeProbe(body: unknown): CodingCliProbeItem[] {
  const byId = new Map<string, CodingCliProbeItem>();
  if (Array.isArray(body)) {
    for (const item of body) ingestProbeItem(item, byId);
  } else if (body && typeof body === 'object') {
    const o = body as Record<string, unknown>;
    if (Array.isArray(o.clis)) {
      for (const item of o.clis) ingestProbeItem(item, byId);
    } else if (Array.isArray(o.items)) {
      for (const item of o.items) ingestProbeItem(item, byId);
    } else {
      for (const [k, v] of Object.entries(o)) {
        if (v && typeof v === 'object') {
          ingestProbeItem({ id: k, ...(v as object) }, byId);
        }
      }
    }
  }
  return CODING_CLI_IDS.map((id) => {
    const found = byId.get(id);
    return {
      id,
      installed: found?.installed === true,
      version: found?.version,
      auth_configured: found?.auth_configured === true,
    };
  });
}

export function getModelName(settings: SettingsObject): string {
  const model = settings.model;
  if (typeof model === 'string') return model;
  if (
    model &&
    typeof model === 'object' &&
    !Array.isArray(model) &&
    !isRedacted(model)
  ) {
    const name = model.name;
    if (typeof name === 'string') return name;
  }
  return '';
}

export function getVoiceModel(settings: SettingsObject): string {
  const value = settings.voiceModel;
  return typeof value === 'string' ? value : '';
}

export function collectRedacted(
  obj: SettingsObject,
  path: string[] = [],
): RedactedField[] {
  const out: RedactedField[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const next = [...path, key];
    if (isRedacted(value)) {
      out.push({ path: next, has_value: value.has_value });
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out.push(...collectRedacted(value, next));
    }
  }
  return out;
}

export function assignPath(
  target: SettingsObject,
  path: string[],
  value: SettingsValue,
): void {
  let cursor = target;
  for (const key of path.slice(0, -1)) {
    const child = cursor[key];
    if (
      !child ||
      typeof child !== 'object' ||
      Array.isArray(child) ||
      isRedacted(child)
    ) {
      cursor[key] = {};
    }
    cursor = cursor[key] as SettingsObject;
  }
  cursor[String(path.at(-1))] = value;
}

export function mergePatch(
  target: SettingsObject,
  patch: SettingsObject,
): void {
  for (const [key, value] of Object.entries(patch)) {
    const current = target[key];
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      !isRedacted(value) &&
      current &&
      typeof current === 'object' &&
      !Array.isArray(current) &&
      !isRedacted(current)
    ) {
      mergePatch(current, value);
    } else {
      target[key] = value;
    }
  }
}

export function hasRedactedPlaceholder(value: SettingsValue): boolean {
  if (isRedacted(value)) return true;
  if (Array.isArray(value)) {
    return value.some((item) => hasRedactedPlaceholder(item));
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some((item) => hasRedactedPlaceholder(item));
  }
  return false;
}

export function previewJson(settings: SettingsObject): string {
  return JSON.stringify(
    settings,
    (_key, value: unknown) => {
      if (isRedacted(value)) return value.has_value ? '***' : null;
      return value;
    },
    2,
  );
}

export function unwrapSettings(json: unknown): SettingsObject {
  const value =
    json && typeof json === 'object'
      ? ((json as SettingsObject).settings ?? json)
      : {};
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as SettingsObject)
    : {};
}

export interface SettingsDraft {
  cli: CodingCliId;
  jsonPatch: string;
  modelName: string;
  secrets: Record<string, string>;
  settings: SettingsObject;
  voiceModel: string;
}

export function buildSettingsDiff(
  draft: SettingsDraft,
): { diff: null; error: string } | { diff: SettingsObject; error: null } {
  const { cli, jsonPatch, modelName, secrets, settings, voiceModel } = draft;
  const diff: SettingsObject = {};
  if (modelName !== getModelName(settings)) {
    assignPath(diff, ['model', 'name'], modelName);
  }
  if (cli === 'qwen-code') {
    const currentVoice = getVoiceModel(settings);
    if (voiceModel.trim() === '') {
      if (currentVoice) assignPath(diff, ['voiceModel'], '');
    } else if (voiceModel !== currentVoice) {
      assignPath(diff, ['voiceModel'], voiceModel);
    }
  }
  for (const field of collectRedacted(settings)) {
    const key = field.path.join('.');
    const typed = (secrets[key] ?? '').trim();
    if (typed) assignPath(diff, field.path, typed);
    else if (field.has_value) assignPath(diff, field.path, SENTINEL);
  }
  const patchText = jsonPatch.trim();
  if (patchText) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(patchText) as unknown;
    } catch {
      return { diff: null, error: '补丁不是合法 JSON' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { diff: null, error: '补丁须为 JSON 对象' };
    }
    if (hasRedactedPlaceholder(parsed as SettingsObject)) {
      return {
        diff: null,
        error: '补丁不能包含脱敏占位，请填写真实密钥或留空由密钥栏保留',
      };
    }
    mergePatch(diff, parsed as SettingsObject);
  }
  return { diff, error: null };
}
