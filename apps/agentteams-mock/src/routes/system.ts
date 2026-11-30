import type { MockContext } from '../context';
import type {
  AddressEntry,
  AddressMode,
  BackendAuth,
  BackendName,
  BackendSlots,
  SystemSlice,
} from '../state/slices/system';
import type { Ctx, JsonObject } from '../types';

import { bearerToken, json, query, readJson, text } from '../http/respond';
import {
  BACKEND_NAMES,
  EMBEDDED_DEFAULTS,
  REQUIRED_BACKENDS,
} from '../state/slices/system';
import { isRecord } from '../types';

const NO_STORE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const REDACTED = '***';
const SLOTS = ['internal', 'external'] as const;
type Slot = (typeof SLOTS)[number];

const HAS_SCHEME = /^[a-z][\d+.a-z-]*:\/\//i;

function isBackendName(name: string): name is BackendName {
  return (BACKEND_NAMES as readonly string[]).includes(name);
}

function isHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 源 `normalizeHttpUrl`：去首尾空白与尾斜杠，协议名小写。 */
function normalizeHttpUrl(value: string): string {
  const raw = value.trim();
  if (!raw) return '';
  const match = /^([a-z][\d+.a-z-]*):\/\//i.exec(raw);
  if (match) {
    const scheme = (match[1] ?? '').toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') return raw;
    const rest = raw.slice(match[0].length).replace(/\/+$/, '');
    return `${scheme}://${rest}`;
  }
  return raw.replace(/\/+$/, '');
}

/** 源 `isAddressLike`：http(s) URL，或不带协议的 `host[:port][/path]`。 */
function isAddressLike(value: string): boolean {
  const raw = value.trim();
  if (!raw) return false;
  if (HAS_SCHEME.test(raw)) return isHttpUrl(normalizeHttpUrl(raw));
  if (/\s/.test(raw)) return false;
  try {
    return new URL(`http://${raw}`).hostname !== '';
  } catch {
    return false;
  }
}

function addressUrl(entry: AddressEntry | undefined): string {
  if (entry === undefined) return '';
  return typeof entry === 'string' ? entry : entry.url;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

interface Probe {
  ok: boolean;
  httpOk: boolean;
  status: number;
  ms: null | number;
  error?: string;
}

interface ProbeRow {
  url: string;
  ok: boolean;
  httpOk: boolean;
  ms: null | number;
  detail: string;
  resolvedFrom?: string;
}

/**
 * 探测结果是模拟的（规则写在 README「后端地址探测」）：
 * 主机名含 `down` → 不可达；含 `auth` → 已连通但 401；含 `slow` → 900ms；其余 200。
 * Controller 被置为不健康时，它的地址同样不可达。延迟由 URL 决定，保证可复现。
 */
function simulateProbe(system: SystemSlice, url: string): Probe {
  const host = hostOf(url);
  const controllerDown =
    !system.controller.healthy && url === system.controller.url;
  if (host === '' || host.includes('down') || controllerDown) {
    return {
      ok: false,
      httpOk: false,
      status: 0,
      ms: null,
      error: '连接失败: fetch failed',
    };
  }
  let hash = 0;
  for (const ch of url) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  const ms = host.includes('slow') ? 900 : 5 + (hash % 40);
  if (host.includes('auth')) {
    return { ok: true, httpOk: false, status: 401, ms };
  }
  return { ok: true, httpOk: true, status: 200, ms };
}

function toProbeRow(
  url: string,
  probe: Probe,
  resolvedFrom?: string,
): ProbeRow {
  const resolved = resolvedFrom && resolvedFrom !== url ? { resolvedFrom } : {};
  if (probe.ok) {
    let detail = `已连通，HTTP ${probe.status}（状态异常）`;
    if (probe.httpOk) detail = `HTTP ${probe.status}，正常`;
    else if (probe.status === 401 || probe.status === 403) {
      detail = `已连通，HTTP ${probe.status}（需鉴权）`;
    }
    return {
      url,
      ok: true,
      httpOk: probe.httpOk,
      ms: probe.ms,
      detail,
      ...resolved,
    };
  }
  return {
    url,
    ok: false,
    httpOk: false,
    ms: null,
    detail: probe.error ?? '不可达',
    ...resolved,
  };
}

/** 源 `resolveBackendUrl`：不带协议的输入先试 http，再试 https；都不通则留 https 并告警。 */
function resolveBackendUrl(
  system: SystemSlice,
  input: string,
): { changed: boolean; url: string; warning?: 'scheme_unresolved' } {
  const raw = input.trim();
  if (HAS_SCHEME.test(raw))
    return { url: normalizeHttpUrl(raw), changed: false };
  const bare = raw.replace(/\/+$/, '');
  if (simulateProbe(system, `http://${bare}`).ok) {
    return { url: `http://${bare}`, changed: true };
  }
  return {
    url: `https://${bare}`,
    changed: true,
    warning: 'scheme_unresolved',
  };
}

/** 源 `backendCandidates`：按地址模式排出某个后端的候选地址。 */
function backendCandidates(system: SystemSlice, name: BackendName): string[] {
  const config = system.backends.config;
  const mode: AddressMode = config?.addressMode ?? 'auto';
  const slots = config?.backends[name];
  const out: string[] = [];
  const internal = addressUrl(slots?.internal);
  const external = addressUrl(slots?.external);
  if (mode !== 'wan' && internal) out.push(internal);
  if (mode !== 'lan' && external) out.push(external);
  const fallback = system.backends.envDefaults[name];
  if (fallback && (out.length === 0 || mode === 'auto')) out.push(fallback);
  return [...new Set(out)];
}

/** 源 `selectAndMark`：最快者胜出，带迟滞（差距不够大就保持当前地址）。 */
function selectAndMark(
  system: SystemSlice,
  name: BackendName,
  rows: ProbeRow[],
): null | string {
  const eligible = rows.filter((r) => r.ok && r.httpOk && r.ms !== null);
  let best = eligible[0];
  if (!best) return null;
  for (const row of eligible) {
    if ((row.ms ?? 0) < (best.ms ?? 0)) best = row;
  }
  const current = system.backends.working[name];
  const currentRow = current
    ? eligible.find((r) => r.url === current)
    : undefined;
  if (currentRow && best.url !== currentRow.url) {
    const gap = (currentRow.ms ?? 0) - (best.ms ?? 0);
    if (gap <= Math.max(100, 0.3 * (currentRow.ms ?? 0))) return currentRow.url;
  }
  system.backends.working[name] = best.url;
  return best.url;
}

function refreshEffective(
  system: SystemSlice,
  names: BackendName[],
): {
  effective: Partial<Record<BackendName, string>>;
  switched: Partial<Record<BackendName, boolean>>;
} {
  const effective: Partial<Record<BackendName, string>> = {};
  const switched: Partial<Record<BackendName, boolean>> = {};
  for (const name of names) {
    const candidates = backendCandidates(system, name);
    if (candidates.length === 0) continue;
    const previous = system.backends.working[name] ?? null;
    const rows = candidates.map((url) =>
      toProbeRow(url, simulateProbe(system, url)),
    );
    const picked = selectAndMark(system, name, rows);
    if (picked) {
      effective[name] = picked;
      if (previous && previous !== picked) switched[name] = true;
    }
  }
  return { effective, switched };
}

function parseAuth(
  raw: Record<string, unknown>,
): string | { auth: BackendAuth } {
  const type =
    typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  if (type === 'basic') {
    const username =
      typeof raw.username === 'string' ? raw.username.trim() : '';
    if (!username) return 'auth.username is required for basic auth';
    const password =
      typeof raw.password === 'string' ? raw.password.trim() : '';
    return { auth: { type: 'basic', username, password } };
  }
  if (type === 'bearer') {
    const token = typeof raw.token === 'string' ? raw.token.trim() : '';
    return { auth: { type: 'bearer', token } };
  }
  return 'auth.type must be "basic" or "bearer"';
}

/** 源 `parseSlot`：返回条目、错误文案，或 undefined（该槽位没填）。 */
function parseSlot(
  candidate: unknown,
): undefined | { entry: AddressEntry } | { error: string } {
  if (candidate === undefined || candidate === null || candidate === '') {
    return undefined;
  }
  if (typeof candidate === 'string') {
    return isAddressLike(candidate)
      ? { entry: normalizeHttpUrl(candidate) }
      : { error: 'must be an http(s) URL' };
  }
  if (!isRecord(candidate))
    return { error: 'must be a string or { url, auth }' };
  const rawUrl = typeof candidate.url === 'string' ? candidate.url : '';
  if (!isAddressLike(rawUrl)) return { error: 'url must be an http(s) URL' };
  const url = normalizeHttpUrl(rawUrl);
  if (candidate.auth === undefined || candidate.auth === null) {
    return { entry: { url } };
  }
  if (!isRecord(candidate.auth)) return { error: 'auth must be an object' };
  const auth = parseAuth(candidate.auth);
  return typeof auth === 'string'
    ? { error: auth }
    : { entry: { url, auth: auth.auth } };
}

function parseBackendsPayload(
  raw: unknown,
): Partial<Record<BackendName, BackendSlots>> | string {
  if (!isRecord(raw)) return 'backends must be an object';
  const out: Partial<Record<BackendName, BackendSlots>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isBackendName(key)) return `unknown backend "${key}"`;
    if (!isRecord(value)) return `backend "${key}" must be an object`;
    const slots: BackendSlots = {};
    for (const slot of SLOTS) {
      const parsed = parseSlot(value[slot]);
      if (!parsed) continue;
      if ('error' in parsed) return `backend "${key}" ${slot} ${parsed.error}`;
      slots[slot] = parsed.entry;
    }
    if (slots.internal || slots.external) out[key] = slots;
  }
  return out;
}

/** 源 `mergeAddressEntry`：秘密字段留空或回传 `***` 时沿用旧值；凭据不完整则降级为纯 URL。 */
function mergeAddressEntry(
  oldEntry: AddressEntry | undefined,
  next: AddressEntry | undefined,
): AddressEntry | undefined {
  if (next === undefined) return undefined;
  if (typeof next === 'string') return isHttpUrl(next) ? next : undefined;
  if (!isHttpUrl(next.url)) return undefined;
  const auth = next.auth;
  if (!auth) return next.url;
  const oldAuth = typeof oldEntry === 'object' ? oldEntry.auth : undefined;
  if (auth.type === 'basic') {
    const username =
      auth.username || (oldAuth?.type === 'basic' ? oldAuth.username : '');
    let password = auth.password;
    if ((!password || password === REDACTED) && oldAuth?.type === 'basic') {
      password = oldAuth.password;
    }
    return username && password && password !== REDACTED
      ? { url: next.url, auth: { type: 'basic', username, password } }
      : next.url;
  }
  let token = auth.token;
  if ((!token || token === REDACTED) && oldAuth?.type === 'bearer') {
    token = oldAuth.token;
  }
  return token && token !== REDACTED
    ? { url: next.url, auth: { type: 'bearer', token } }
    : next.url;
}

function redactEntry(
  entry: AddressEntry | undefined,
): AddressEntry | undefined {
  if (entry === undefined || typeof entry === 'string') return entry;
  if (!entry.auth) return { url: entry.url };
  return entry.auth.type === 'basic'
    ? {
        url: entry.url,
        auth: {
          type: 'basic',
          username: entry.auth.username,
          password: REDACTED,
        },
      }
    : { url: entry.url, auth: { type: 'bearer', token: REDACTED } };
}

interface ResolveWarning {
  backend: BackendName;
  slot: Slot;
  input: string;
  url: string;
  warning: 'scheme_unresolved';
}

/** 元数据地址永远不允许探测（源 `isTestTargetAllowed` 的固定部分；白名单环境变量不模拟）。 */
function isTestTargetAllowed(url: string): boolean {
  const host = hostOf(url);
  if (host === '') return false;
  return !(
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  );
}

/**
 * `/api/agentteams/{healthz,status,version,mode,cluster-status,setup/**}`
 * （盘点 03 §10 的路由表，契约以源 route.ts 为准）。
 *
 * 登录守卫由管线自动套用：`mode`、`healthz`、`setup/backends*` 是公开路径，其余需要身份。
 */
export function register(ctx: MockContext): void {
  const { api, state } = ctx;

  const kubeMode = (): string =>
    state.system.deployment.mode === 'embedded' ? 'embedded' : 'incluster';

  api.get(
    '/api/agentteams/mode',
    (c) => {
      const deployment = state.system.deployment;
      const stateless = deployment.authMode === 'stateless';
      return json(c, {
        mode: deployment.mode,
        source: deployment.source,
        authMode: stateless ? 'stateless' : 'stateful',
        ...(stateless
          ? { defaultHomeservers: deployment.defaultHomeservers }
          : {}),
      });
    },
    { name: 'system.mode' },
  );

  api.get(
    '/api/agentteams/healthz',
    (c) => {
      const headers = {
        'cache-control': NO_STORE,
        pragma: 'no-cache',
        expires: '0',
      };
      const down = ctx.controllerDown(c);
      if (down) {
        for (const [key, value] of Object.entries(headers)) {
          down.headers.set(key, value);
        }
        return down;
      }
      return text(c, 'ok', 200, headers);
    },
    { name: 'system.healthz' },
  );

  api.get(
    '/api/agentteams/status',
    (c) => {
      if (!state.system.controller.healthy) {
        return json(
          c,
          { status: 'unhealthy', controllerUrl: state.system.controller.url },
          502,
        );
      }
      return text(c, 'ok', 200, { 'content-type': 'text/plain' });
    },
    { name: 'system.status' },
  );

  api.get(
    '/api/agentteams/version',
    (c) =>
      ctx.controllerDown(c) ??
      json(c, {
        controller: state.system.controller.version,
        kubeMode: kubeMode(),
      }),
    { name: 'system.version' },
  );

  /** 资源 slice 里有对应集合时按它实时计数（B4 接入后自动生效），否则用 system.cluster。 */
  const countOf = (key: string, fallback: number): number => {
    // 先放宽成 unknown：B4 把 slice 换成具体接口之后这里照样能编译。
    // workers / teams 在 resources slice，humans 在 people slice（旧位置 resources.humans 也认）。
    const slices: unknown[] = [state.people, state.resources];
    for (const slice of slices) {
      const collection = isRecord(slice) ? slice[key] : undefined;
      if (Array.isArray(collection)) return collection.length;
      if (isRecord(collection)) return Object.keys(collection).length;
    }
    return fallback;
  };

  api.get(
    '/api/agentteams/cluster-status',
    (c) =>
      ctx.controllerDown(c) ??
      json(c, {
        kubeMode: kubeMode(),
        totalWorkers: countOf('workers', state.system.cluster.totalWorkers),
        totalTeams: countOf('teams', state.system.cluster.totalTeams),
        totalHumans: countOf('humans', state.system.cluster.totalHumans),
      }),
    { name: 'system.cluster-status' },
  );

  // ---------------------------------------------------------------- setup

  /** 上游非 2xx 时，源把上游响应体的文本包成 `{ error: <text> }` 并沿用状态码。 */
  const wrapUpstream = async (c: Ctx, upstream: Response): Promise<Response> =>
    json(c, { error: await upstream.text() }, upstream.status);

  api.get(
    '/api/agentteams/setup/status',
    async (c) => {
      const down = ctx.controllerDown(c);
      if (down) return wrapUpstream(c, down);
      const setup = state.system.setup;
      if (setup.statusMode === 'degraded') {
        return json(c, { setupRequired: false, degraded: true });
      }
      if (setup.statusMode === 'error') {
        return json(c, { error: 'internal server error' }, 500);
      }
      return json(c, { setupRequired: setup.setupRequired });
    },
    { name: 'system.setup.status' },
  );

  api.post(
    '/api/agentteams/setup',
    async (c) => {
      const down = ctx.controllerDown(c);
      if (down) return wrapUpstream(c, down);
      const setup = state.system.setup;
      if (setup.submitMode === 'error') {
        return json(c, { error: 'failed to save setup' }, 500);
      }
      const body = await readJson(c);
      const fields: JsonObject = isRecord(body) ? body : {};
      const provider =
        typeof fields.llmProvider === 'string' ? fields.llmProvider : '';
      const apiKey =
        typeof fields.llmApiKey === 'string' ? fields.llmApiKey : '';
      if (!provider || !apiKey) {
        // Controller 的校验错误（文本体），经源路由包成 { error }。
        return json(
          c,
          { error: 'llmProvider and llmApiKey are required' },
          400,
        );
      }
      setup.submissions.push({
        llmProvider: provider,
        hasApiKey: true,
        ...(typeof fields.openaiBaseUrl === 'string' && fields.openaiBaseUrl
          ? { openaiBaseUrl: fields.openaiBaseUrl }
          : {}),
      });
      setup.setupRequired = false;
      return json(c, { success: true });
    },
    { name: 'system.setup.submit' },
  );

  // ------------------------------------------------------- setup/backends

  const tokenValid = (token: string | undefined): boolean =>
    token !== undefined && token === state.system.backends.setupToken;

  api.get(
    '/api/agentteams/setup/backends',
    (c) => {
      const system = state.system;
      const config = system.backends.config;
      const perBackend: Record<
        string,
        { candidates: string[]; configured: boolean }
      > = {};
      let configured = true;
      for (const name of BACKEND_NAMES) {
        const candidates = backendCandidates(system, name);
        perBackend[name] = { configured: candidates.length > 0, candidates };
        if (REQUIRED_BACKENDS.includes(name) && candidates.length === 0) {
          configured = false;
        }
      }

      let healthy: null | Record<string, boolean> = null;
      if (!configured) {
        healthy = {};
        for (const name of BACKEND_NAMES) {
          const url = EMBEDDED_DEFAULTS[name];
          if (url) healthy[name] = simulateProbe(system, url).httpOk;
        }
      }

      const session = ctx.session(c);
      const enforced = system.backends.setupTokenEnforced;
      const candidateToken = bearerToken(c) ?? query(c, 'token');
      const authorized = !enforced || !!session || tokenValid(candidateToken);
      const embedded = { defaults: EMBEDDED_DEFAULTS, healthy };
      if (!authorized) {
        return json(c, { configured, setupTokenRequired: enforced, embedded });
      }

      const entries: Partial<Record<BackendName, BackendSlots>> = {};
      const legacy: Record<string, { external?: string; internal?: string }> =
        {};
      for (const name of BACKEND_NAMES) {
        const slots = config?.backends[name];
        if (!slots) continue;
        const redacted: BackendSlots = {};
        for (const slot of SLOTS) {
          const entry = redactEntry(slots[slot]);
          if (entry) redacted[slot] = entry;
        }
        if (redacted.internal || redacted.external) entries[name] = redacted;
        const internal = addressUrl(slots.internal);
        const external = addressUrl(slots.external);
        if (internal || external) {
          legacy[name] = {
            ...(internal ? { internal } : {}),
            ...(external ? { external } : {}),
          };
        }
      }

      const effective: Partial<Record<BackendName, string>> = {};
      for (const name of BACKEND_NAMES) {
        const url =
          system.backends.working[name] ?? perBackend[name]?.candidates[0];
        if (url) effective[name] = url;
      }

      return json(c, {
        configured,
        setupTokenRequired: enforced,
        backends: perBackend,
        embedded,
        entries,
        ...(session && config
          ? { config: legacy, addressMode: config.addressMode ?? 'auto' }
          : {}),
        effective,
      });
    },
    { name: 'system.setup.backends.get' },
  );

  api.post(
    '/api/agentteams/setup/backends',
    async (c) => {
      const system = state.system;
      const raw = await readJson(c);
      const body: JsonObject = isRecord(raw) ? raw : {};
      const rawMode = body.addressMode;
      const addressMode: AddressMode | undefined =
        rawMode === 'lan' || rawMode === 'wan' || rawMode === 'auto'
          ? rawMode
          : undefined;
      const parsed = parseBackendsPayload(body.backends);
      if (typeof parsed === 'string') return json(c, { error: parsed }, 400);
      const names = Object.keys(parsed).filter((name) => isBackendName(name));
      if (names.length === 0) {
        return json(c, { error: 'at least one address is required' }, 400);
      }

      const session = ctx.session(c);
      let mode: 'first-launch' | 'update' = 'update';
      if (session) {
        if (system.deployment.sharedMode && (session.level ?? 1) < 3) {
          return json(
            c,
            { error: 'shared-mode: only admin (L1) may save backend config' },
            403,
          );
        }
      } else {
        if (system.backends.setupTokenEnforced) {
          const token = typeof body.token === 'string' ? body.token : undefined;
          if (!token) return json(c, { error: 'token-required' }, 403);
          if (!tokenValid(token))
            return json(c, { error: 'invalid-token' }, 403);
        }
        mode = system.backends.config ? 'update' : 'first-launch';
      }

      // 协议补全（不带协议的输入）→ 逐槽位合并（秘密沿用）→ 落库。
      const existing = system.backends.config?.backends ?? {};
      const merged: Partial<Record<BackendName, BackendSlots>> = {
        ...existing,
      };
      const resolved: Partial<
        Record<BackendName, { external?: string; internal?: string }>
      > = {};
      const warnings: ResolveWarning[] = [];
      const saved: BackendName[] = [];
      for (const name of names) {
        const sent = parsed[name];
        if (!sent) continue;
        const slots: BackendSlots = {};
        const urls: { external?: string; internal?: string } = {};
        for (const slot of SLOTS) {
          const item = sent[slot];
          if (item === undefined) continue;
          const input = addressUrl(item);
          const result = resolveBackendUrl(system, input);
          if (!isHttpUrl(result.url)) continue;
          if (result.warning) {
            warnings.push({
              backend: name,
              slot,
              input,
              url: result.url,
              warning: result.warning,
            });
          }
          const entry = mergeAddressEntry(
            existing[name]?.[slot],
            typeof item === 'string'
              ? result.url
              : { ...item, url: result.url },
          );
          if (entry) slots[slot] = entry;
          urls[slot] = result.url;
        }
        if (slots.internal || slots.external) {
          merged[name] = slots;
          resolved[name] = urls;
          saved.push(name);
        } else {
          Reflect.deleteProperty(merged, name);
        }
      }
      system.backends.config = {
        backends: merged,
        addressMode:
          addressMode ?? system.backends.config?.addressMode ?? 'auto',
      };

      const { effective, switched } = refreshEffective(system, saved);
      return json(c, {
        ok: true,
        mode,
        effective,
        switched,
        resolved,
        ...(warnings.length > 0 ? { warnings } : {}),
      });
    },
    { name: 'system.setup.backends.save' },
  );

  api.post(
    '/api/agentteams/setup/backends/test',
    async (c) => {
      const system = state.system;
      const rawText = await c.req.text();
      let raw: unknown;
      try {
        raw = rawText.trim() === '' ? null : (JSON.parse(rawText) as unknown);
      } catch {
        raw = null;
      }
      // 源 `parseDrafts`：body 为空 → 测已保存的地址；不是对象 → invalid-request。
      if (raw !== null && typeof raw !== 'object') {
        return json(c, { ok: false, error: 'invalid-request' }, 400);
      }
      const body: JsonObject = isRecord(raw) ? raw : {};
      const rawBackends = body.backends;
      if (
        rawBackends !== undefined &&
        rawBackends !== null &&
        typeof rawBackends !== 'object'
      ) {
        return json(c, { ok: false, error: 'invalid-request' }, 400);
      }
      const drafts: Partial<Record<BackendName, string[]>> = {};
      if (isRecord(rawBackends)) {
        for (const name of BACKEND_NAMES) {
          const entry = rawBackends[name];
          if (!isRecord(entry)) continue;
          const urls: string[] = [];
          for (const slot of SLOTS) {
            const value = entry[slot];
            let url = '';
            if (typeof value === 'string') url = value.trim();
            else if (isRecord(value) && typeof value.url === 'string') {
              url = value.url.trim();
            }
            if (url && isAddressLike(url)) urls.push(url);
          }
          if (urls.length > 0) drafts[name] = urls;
        }
      }

      if (!ctx.session(c) && system.backends.setupTokenEnforced) {
        const token = typeof body.token === 'string' ? body.token : undefined;
        if (!token) return json(c, { ok: false, error: 'token-required' }, 403);
        if (!tokenValid(token)) {
          return json(c, { ok: false, error: 'invalid-token' }, 403);
        }
      }

      for (const name of BACKEND_NAMES) {
        for (const url of drafts[name] ?? []) {
          const probeUrl = HAS_SCHEME.test(url) ? url : `http://${url}`;
          if (!isTestTargetAllowed(probeUrl)) {
            return json(c, { ok: false, error: 'host-not-allowed', url }, 403);
          }
        }
      }

      const targets: Partial<
        Record<BackendName, { from?: string; url: string }[]>
      > = {};
      for (const name of BACKEND_NAMES) {
        const rows: { from?: string; url: string }[] = [];
        for (const input of drafts[name] ?? []) {
          const result = resolveBackendUrl(system, input);
          if (!isHttpUrl(result.url)) continue;
          if (rows.some((row) => row.url === result.url)) continue;
          rows.push({
            url: result.url,
            ...(result.changed ? { from: input } : {}),
          });
        }
        if (rows.length > 0) {
          targets[name] = rows;
          continue;
        }
        const saved = backendCandidates(system, name);
        if (saved.length > 0) targets[name] = saved.map((url) => ({ url }));
      }
      const tested = BACKEND_NAMES.filter((name) => targets[name]);
      if (tested.length === 0) {
        return json(
          c,
          {
            ok: false,
            error: 'nothing-to-test',
            message: 'no addresses provided or configured',
          },
          400,
        );
      }
      for (const name of tested) {
        for (const row of targets[name] ?? []) {
          if (!isTestTargetAllowed(row.url)) {
            return json(
              c,
              { ok: false, error: 'host-not-allowed', url: row.url },
              403,
            );
          }
        }
      }

      const results: Partial<Record<BackendName, ProbeRow[]>> = {};
      const switched: Partial<Record<BackendName, boolean>> = {};
      let applied = false;
      for (const name of tested) {
        const rows = (targets[name] ?? []).map((row) =>
          toProbeRow(row.url, simulateProbe(system, row.url), row.from),
        );
        results[name] = rows;
        // 只有「测的正是已保存的那组地址」才改写生效地址（草稿测试不落选举缓存）。
        const slots = system.backends.config?.backends[name];
        const savedUrls = [
          addressUrl(slots?.internal),
          addressUrl(slots?.external),
        ].filter((url) => url !== '');
        const urls = rows.map((row) => row.url);
        if (
          savedUrls.length > 0 &&
          savedUrls.length === urls.length &&
          savedUrls.every((url) => urls.includes(url))
        ) {
          const previous = system.backends.working[name];
          const picked = selectAndMark(system, name, rows);
          applied = true;
          if (picked && previous && previous !== picked) switched[name] = true;
        }
      }

      const effective: Partial<Record<BackendName, string>> = {};
      for (const name of tested) {
        const url = system.backends.working[name];
        if (url) effective[name] = url;
      }
      return json(c, { ok: true, results, effective, applied, switched });
    },
    { name: 'system.setup.backends.test' },
  );
}
