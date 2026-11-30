import type { JsonObject } from '../types';

import { isRecord } from '../types';
import { matchRoute } from './request-log';

export type FaultAction =
  | 'delay'
  | 'drop'
  | 'hang'
  | 'lost-response'
  | 'status';

export interface FaultMatch {
  /** 路由名，可用 `*` 后缀通配（`matrix.*`、`*`）。 */
  route?: string;
  /** 路径前缀（去掉 base path 与尾斜杠之后），例如 `/api/agentteams/workers`。 */
  path?: string;
  method?: string;
  user_id?: string;
  room_id?: string;
}

export interface FaultRule {
  id: string;
  match: FaultMatch;
  action: FaultAction;
  status: number;
  body: unknown;
  delay_ms: number;
  /** 剩余可命中次数；null = 不限。 */
  times: null | number;
  for_ms: null | number;
  /** 真实时间（故障到期不走模拟时钟）。 */
  created_at: number;
  expires_at: null | number;
  hits: number;
}

export interface FaultProbe {
  method: string;
  path: string;
  room_id?: string;
  route: string;
  user_id?: string;
}

/** 常用预设（05 §9.2 + 盘点 01 的 E6 / E7 场景）。 */
const PRESETS: Record<string, { body: unknown; status: number }> = {
  '5xx': { status: 502, body: { error: 'Matrix request timeout' } },
  'bad-gateway': { status: 502, body: { error: 'Matrix request timeout' } },
  'server-error': {
    status: 500,
    body: { errcode: 'M_UNKNOWN', error: 'Internal server error' },
  },
  'rate-limit': {
    status: 429,
    body: {
      errcode: 'M_LIMIT_EXCEEDED',
      error: 'Too Many Requests',
      retry_after_ms: 2000,
    },
  },
  'unknown-token': {
    status: 401,
    body: {
      errcode: 'M_UNKNOWN_TOKEN',
      error: 'Invalid access token',
      soft_logout: false,
    },
  },
  unauthorized: { status: 401, body: { error: 'Unauthorized' } },
  'upstream-denied': { status: 401, body: { error: 'upstream denied' } },
  forbidden: {
    status: 403,
    body: { errcode: 'M_FORBIDDEN', error: 'User not in room' },
  },
  'not-found': {
    status: 404,
    body: { errcode: 'M_NOT_FOUND', error: 'Room not found' },
  },
  'invalid-filter': {
    status: 400,
    body: { errcode: 'M_UNKNOWN', error: 'Invalid filter' },
  },
};

export const FAULT_PRESETS = Object.keys(PRESETS);

const ACTIONS: readonly FaultAction[] = [
  'delay',
  'drop',
  'hang',
  'lost-response',
  'status',
];

function isAction(value: unknown): value is FaultAction {
  return (
    typeof value === 'string' && (ACTIONS as readonly string[]).includes(value)
  );
}

function optString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function optNumber(value: unknown): null | number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

export type FaultSpec = Omit<
  FaultRule,
  'created_at' | 'expires_at' | 'hits' | 'id'
>;

/**
 * 解析规则。接受两种写法：
 * - 05 §9.2：`{ match: { route, user_id?, room_id? }, action, status, body, delay_ms, times, for_ms }`
 * - 简写：`{ route | path, preset | action | status, body?, times?, for_ms?, delay_ms? }`
 *   其中 `action` 也可以直接写预设名（`unknown-token`、`5xx` …）。
 */
export function parseFaultSpec(raw: unknown): FaultSpec | string {
  if (!isRecord(raw)) return 'body must be a JSON object';
  const matchRaw: JsonObject = isRecord(raw.match) ? raw.match : raw;
  const match: FaultMatch = {};
  const route = optString(matchRaw.route);
  const path = optString(matchRaw.path);
  const method = optString(matchRaw.method);
  const userId = optString(matchRaw.user_id);
  const roomId = optString(matchRaw.room_id);
  if (route !== undefined) match.route = route;
  if (path !== undefined) match.path = path.replace(/\/+$/, '') || '/';
  if (method !== undefined) match.method = method.toUpperCase();
  if (userId !== undefined) match.user_id = userId;
  if (roomId !== undefined) match.room_id = roomId;
  if (match.route === undefined && match.path === undefined) {
    return 'match.route or match.path is required';
  }

  const presetName =
    optString(raw.preset) ??
    (typeof raw.action === 'string' && !isAction(raw.action)
      ? raw.action
      : undefined);
  let action: FaultAction = 'status';
  let status = 500;
  let body: unknown = { error: 'mock fault' };
  if (presetName !== undefined) {
    const preset = PRESETS[presetName];
    if (!preset) {
      return `unknown action/preset "${presetName}" (actions: ${ACTIONS.join(', ')}; presets: ${FAULT_PRESETS.join(', ')})`;
    }
    status = preset.status;
    body = preset.body;
  } else if (isAction(raw.action)) {
    action = raw.action;
  }
  if (typeof raw.status === 'number' && Number.isInteger(raw.status)) {
    if (raw.status < 200 || raw.status > 599) return 'status must be 200–599';
    status = raw.status;
  }
  if (raw.body !== undefined) body = raw.body;
  const delayMs = optNumber(raw.delay_ms) ?? 0;
  if (action === 'delay' && delayMs === 0) {
    return 'delay_ms is required for action "delay"';
  }
  return {
    match,
    action,
    status,
    body,
    delay_ms: delayMs,
    times: optNumber(raw.times),
    for_ms: optNumber(raw.for_ms),
  };
}

interface Release {
  promise: Promise<void>;
  resolve: () => void;
  timer?: NodeJS.Timeout;
}

/**
 * 故障规则表。多条规则同时匹配时取最早创建的一条。
 * `hang` 规则被命中的请求会等到规则失效（到期 / 删除 / 清空 / reset）再继续走正常逻辑。
 */
export class FaultRegistry {
  private counter = 0;
  private readonly releases = new Map<string, Release>();
  private rules: FaultRule[] = [];

  add(spec: FaultSpec): FaultRule {
    const now = Date.now();
    const rule: FaultRule = {
      id: `f${++this.counter}`,
      ...spec,
      created_at: now,
      expires_at: spec.for_ms === null ? null : now + spec.for_ms,
      hits: 0,
    };
    this.rules.push(rule);
    let resolve: () => void = () => {};
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    const release: Release = { promise, resolve };
    if (spec.for_ms !== null) {
      // 到期由定时器主动触发，这样被 hang 住的请求不需要再有新请求来「踢」。
      release.timer = setTimeout(() => this.remove(rule.id), spec.for_ms);
      release.timer.unref();
    }
    this.releases.set(rule.id, release);
    return rule;
  }

  clear(): void {
    for (const rule of [...this.rules]) this.remove(rule.id);
  }

  /** 找到第一条匹配的规则并记一次命中。 */
  hit(probe: FaultProbe): FaultRule | undefined {
    const now = Date.now();
    for (const rule of [...this.rules]) {
      if (rule.expires_at !== null && now >= rule.expires_at) {
        this.remove(rule.id);
        continue;
      }
      if (rule.times !== null && rule.times <= 0) continue;
      if (!matches(rule.match, probe)) continue;
      rule.hits += 1;
      if (rule.times !== null) {
        rule.times -= 1;
        // hang 规则用完次数后仍留在表里（不再匹配新请求），直到到期或被删才放行已挂住的请求。
        if (rule.times <= 0 && rule.action !== 'hang') this.remove(rule.id);
      }
      return rule;
    }
    return undefined;
  }

  list(): FaultRule[] {
    return this.rules.map((rule) => ({ ...rule, match: { ...rule.match } }));
  }

  remove(id: string): boolean {
    const index = this.rules.findIndex((rule) => rule.id === id);
    const release = this.releases.get(id);
    if (release) {
      if (release.timer) clearTimeout(release.timer);
      release.resolve();
      this.releases.delete(id);
    }
    if (index === -1) return false;
    this.rules.splice(index, 1);
    return true;
  }

  /** reset 用：清空并让规则 id 从 f1 重新计。 */
  reset(): void {
    this.clear();
    this.counter = 0;
  }

  /** 等规则失效；请求被客户端中止时也返回。 */
  async waitRelease(rule: FaultRule, signal?: AbortSignal): Promise<void> {
    const release = this.releases.get(rule.id);
    if (!release) return;
    if (!signal) {
      await release.promise;
      return;
    }
    if (signal.aborted) return;
    await new Promise<void>((done) => {
      const onAbort = () => done();
      signal.addEventListener('abort', onAbort, { once: true });
      void release.promise.then(() => {
        signal.removeEventListener('abort', onAbort);
        done();
      });
    });
  }
}

function matches(match: FaultMatch, probe: FaultProbe): boolean {
  if (match.route !== undefined && !matchRoute(match.route, probe.route)) {
    return false;
  }
  // 路径前缀匹配；允许写不完整的前缀（`/api/matrix/sy`）。
  if (match.path !== undefined && !probe.path.startsWith(match.path)) {
    return false;
  }
  if (match.method !== undefined && match.method !== probe.method) return false;
  if (match.user_id !== undefined && match.user_id !== probe.user_id) {
    return false;
  }
  if (match.room_id !== undefined && match.room_id !== probe.room_id) {
    return false;
  }
  return true;
}
