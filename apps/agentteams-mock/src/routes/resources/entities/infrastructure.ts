import type { MockContext } from '../../../context';
import type {
  AddressEntry,
  AddressMode,
  BackendName,
  SystemSlice,
} from '../../../state/slices/system';
import type { JsonObject } from '../../../types';

import { json } from '../../../http/respond';
import { EMBEDDED_DEFAULTS } from '../../../state/slices/system';

type Reach = 'auth' | 'down' | 'noroute' | 'ok';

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

/** 与 routes/system.ts 的 `backendCandidates` 同一套规则（那边是私有函数）。 */
function candidates(system: SystemSlice, name: BackendName): string[] {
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

/** 源 `pickBackendUrl`：选举缓存优先，否则第一个候选；都没有 = 未配置。 */
function pick(system: SystemSlice, name: BackendName): string {
  return system.backends.working[name] ?? candidates(system, name)[0] ?? '';
}

/**
 * 探测结果按主机名模拟（与 README「后端地址探测」同一套约定）：
 * 含 `down` 或解析不出主机 → 连不上；含 `auth` → 401；含 `noroute` → 404。
 */
function reach(system: SystemSlice, url: string): Reach {
  const host = hostOf(url);
  const controllerDown =
    !system.controller.healthy && url === system.controller.url;
  if (host === '' || host.includes('down') || controllerDown) return 'down';
  if (host.includes('noroute')) return 'noroute';
  if (host.includes('auth')) return 'auth';
  return 'ok';
}

const UNCONFIGURED: JsonObject = { configured: false, state: 'unconfigured' };

function unreachable(endpoint: string): JsonObject {
  return {
    configured: true,
    endpoint,
    state: 'unreachable',
    error: 'fetch failed',
  };
}

/** 源 `checkHigressGateway`：匿名 POST /v1/chat/completions，401/403 也算数据面可达，404 不算。 */
function gatewayStatus(system: SystemSlice, endpoint: string): JsonObject {
  if (endpoint === '') return UNCONFIGURED;
  const result = reach(system, endpoint);
  if (result === 'down') return unreachable(endpoint);
  if (result === 'noroute') {
    return {
      configured: true,
      endpoint,
      state: 'unreachable',
      httpStatus: 404,
      error: 'AI route /v1/chat/completions not proxied (HTTP 404)',
    };
  }
  // 没带 key 的探测请求：正常网关回 401。
  return { configured: true, endpoint, state: 'reachable', httpStatus: 401 };
}

/** 源 `checkExternalService`：GET /，任何 HTTP 应答都算可达。 */
function consoleStatus(system: SystemSlice, endpoint: string): JsonObject {
  if (endpoint === '') return UNCONFIGURED;
  const result = reach(system, endpoint);
  if (result === 'down') return unreachable(endpoint);
  let httpStatus = 200;
  if (result === 'auth') httpStatus = 401;
  else if (result === 'noroute') httpStatus = 404;
  return { configured: true, endpoint, state: 'reachable', httpStatus };
}

/**
 * 盘点 03 §10 `GET /infrastructure`：BFF 本地聚合的平台组件健康。
 * 永远 200；没有权限门；每次请求按当前的后端地址配置重新解析。
 */
export function registerInfrastructure(ctx: MockContext): void {
  const { state } = ctx;

  ctx.api.get(
    '/api/agentteams/infrastructure',
    (c) => {
      const { system } = state;
      const external = system.deployment.higressAdapterMode === 'external';
      const withDefault = (name: BackendName): string =>
        pick(system, name) || (EMBEDDED_DEFAULTS[name] ?? '');
      /**
       * external 模式下没有内置缺省。夹具的 `envDefaults` 预填了内置拓扑的地址，
       * 那不算「配置过」—— 只有与内置缺省不同的地址才算。
       */
      const higressEndpoint = (name: BackendName): string => {
        if (!external) return withDefault(name);
        const fromConfig = system.backends.config?.backends[name];
        const picked = pick(system, name);
        if (!fromConfig && picked === EMBEDDED_DEFAULTS[name]) return '';
        return picked;
      };

      const controllerUp =
        system.controller.healthy &&
        reach(system, withDefault('controller')) === 'ok';
      const minio = withDefault('minio');
      const matrix = withDefault('matrix');
      const gateway = gatewayStatus(system, higressEndpoint('higress-gateway'));
      const sglang = pick(system, 'sglang');
      const inCluster = system.deployment.mode === 'k8s';

      return json(c, {
        controller: {
          healthy: controllerUp,
          version: controllerUp
            ? system.controller.version || 'unknown'
            : 'unknown',
        },
        // 只有跑在集群里才读得到 ServiceAccount 凭据。
        kubernetes: inCluster
          ? { healthy: true, version: 'v1.31.0' }
          : { healthy: false, version: 'unknown' },
        minio: {
          healthy: reach(system, minio) === 'ok',
          endpoint: minio,
          buckets: [],
        },
        matrix: { healthy: reach(system, matrix) === 'ok', homeserver: matrix },
        higress: {
          mode: external ? 'external' : 'direct',
          gateway,
          console: consoleStatus(system, higressEndpoint('higress-console')),
          healthy: gateway.state === 'reachable',
        },
        sglang: {
          healthy: sglang !== '' && reach(system, sglang) === 'ok',
          endpoint: sglang,
        },
      });
    },
    { name: 'system.infrastructure' },
  );
}
