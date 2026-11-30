import type { MockContext } from '../../../context';
import type { GatewayConsumer } from '../../../state/slices/models';
import type { AddressEntry, SystemSlice } from '../../../state/slices/system';
import type { Ctx, JsonObject } from '../../../types';

import { json, param, readJson } from '../../../http/respond';
import { isRecord } from '../../../types';
import { asString, modelsOf, upstreamNotFound } from './shared';

/** 源 `models/probe/route.ts` 的 `PROVIDER_BASES`。 */
const PROVIDER_BASES: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  azure: 'https://{resource}.openai.azure.com',
  claude: 'https://api.anthropic.com/v1',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  deepseek: 'https://api.deepseek.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  groq: 'https://api.groq.com/openai/v1',
  grok: 'https://api.x.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://localhost:11434/v1',
  vllm: 'http://localhost:8000/v1',
  moonshot: 'https://api.moonshot.cn/v1',
  baichuan: 'https://api.baichuan-ai.com/v1',
  yi: 'https://api.lingyiwanwu.com/v1',
  zhipuai: 'https://open.bigmodel.cn/api/paas/v4',
  baidu: 'https://qianfan.baidubce.com/v2',
  hunyuan: 'https://api.hunyuan.cloud.tencent.com/v1',
  stepfun: 'https://api.stepfun.com/v1',
  minimax: 'https://api.minimax.chat/v1',
  spark: 'https://spark-api-open.xf-yun.com/v1',
  mistral: 'https://api.mistral.ai/v1',
  cohere: 'https://api.cohere.com/v1',
  doubao: 'https://ark.cn-beijing.volces.com/api/v3',
  'together-ai': 'https://api.together.xyz/v1',
  github: 'https://models.inference.ai.azure.com',
  bedrock: 'https://bedrock-runtime.{region}.amazonaws.com',
  vertex: 'https://{region}-aiplatform.googleapis.com/v1',
  cloudflare: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/run',
  coze: 'https://api.coze.cn/v1',
};

const BLOCKED_HOST_SUFFIXES = [
  '.svc',
  '.svc.cluster.local',
  '.cluster.local',
  '.local',
];

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every((part) => /^\d+$/.test(part))) {
    return false;
  }
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  if (a === 10 || a === 127 || a === 0 || a >= 224) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return a === 169 && b === 254;
}

function isPrivateIpv6(hostname: string): boolean {
  if (hostname === '::' || hostname === '::1') return true;
  if (hostname.startsWith('fe80:')) return true;
  if (hostname.startsWith('fc') || hostname.startsWith('fd')) return true;
  if (hostname.startsWith('::ffff:')) return isPrivateIpv4(hostname.slice(7));
  return false;
}

function isInternalHostname(hostname: string): boolean {
  if (hostname === 'localhost') return true;
  if (isPrivateIpv4(hostname) || isPrivateIpv6(hostname)) return true;
  return BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

/** 源 `validateModelProbeBaseUrl`：返回拒绝原因；放行时返回 undefined。 */
function probeUrlRejection(ctx: MockContext, raw: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return 'URL 格式无效';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '仅支持 http/https 协议';
  }
  const hostname = parsed.hostname.toLowerCase().replaceAll(/^\[|\]$/g, '');
  if (!isInternalHostname(hostname)) return undefined;
  const { allowHosts, allowPrivateNetwork } = modelsOf(ctx).probe;
  const allowed = allowHosts.map((host) => host.trim().toLowerCase());
  if (allowed.includes(hostname) || allowPrivateNetwork) return undefined;
  return '不允许探测内网或本地地址；如确需探测局域网模型服务（vLLM/Ollama 等），请设置 MODEL_PROBE_ALLOW_PRIVATE_NETWORK=1 或 MODEL_PROBE_ALLOW_HOSTS';
}

/** 源 `buildProbe`：算出要探测的 URL；算不出来时返回 undefined。 */
function probeTarget(
  type: string,
  protocol: string,
  baseUrl: string,
): string | undefined {
  if (protocol !== 'openai/v1') {
    if (type === 'claude') return 'https://api.anthropic.com/v1/messages';
    if (type === 'gemini') {
      return 'https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent';
    }
  }
  const base = (baseUrl || PROVIDER_BASES[type])?.replace(/\/$/, '');
  return base ? `${base}/models` : undefined;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** 盘点 04 §4.2 的探测规则（按 token 前缀与目标主机名决定结果，不真的发请求）。 */
function probeOutcome(token: string, target: string): JsonObject {
  if (token.startsWith('sk-bad')) {
    return {
      success: false,
      message: '认证失败 (HTTP 401)，请检查 API Key 是否正确',
      latencyMs: 212,
    };
  }
  if (token.startsWith('sk-timeout')) {
    return {
      success: false,
      message: '连接超时 (15s)，请检查网络或 API 端点地址',
      latencyMs: 15_000,
    };
  }
  if (hostOf(target).includes('unreachable')) {
    return {
      success: false,
      message: '连接失败: connect ECONNREFUSED',
      latencyMs: 35,
    };
  }
  return { success: true, message: '连接成功 (HTTP 200)', latencyMs: 148 };
}

function addressUrl(entry: AddressEntry | undefined): string {
  if (entry === undefined) return '';
  return (typeof entry === 'string' ? entry : entry.url).trim();
}

/**
 * 源 `pickBackendUrl('sglang')`：setup 页保存的地址（内网 / 外网槽位，按地址模式）优先，
 * 环境变量兜底；选举缓存里的地址仍是候选时用它。
 */
function sglangUrl(system: SystemSlice, envUrl: string): string {
  const config = system.backends.config;
  const mode = config?.addressMode ?? 'auto';
  const slots = config?.backends.sglang;
  const candidates: string[] = [];
  const add = (url: string) => {
    if (url && !candidates.includes(url)) candidates.push(url);
  };
  if (mode !== 'wan') add(addressUrl(slots?.internal));
  if (mode !== 'lan') add(addressUrl(slots?.external));
  if (candidates.length === 0 || mode === 'auto') {
    add((system.backends.envDefaults.sglang ?? envUrl).trim());
  }
  const working = system.backends.working.sglang;
  if (working && candidates.includes(working)) return working;
  return candidates[0] ?? '';
}

function publicConsumer(consumer: GatewayConsumer): JsonObject {
  return {
    name: consumer.name,
    consumer_id: consumer.consumer_id,
    status: consumer.status,
  };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function findConsumer(
  ctx: MockContext,
  id: string,
): GatewayConsumer | undefined {
  return modelsOf(ctx).gateway.consumers.find(
    (item) => item.consumer_id === id || item.name === id,
  );
}

/** 把 consumer 加进 / 移出每条 AI 路由的 `authConfig.allowedConsumers`。 */
function setRouteAccess(ctx: MockContext, name: string, allowed: boolean) {
  for (const route of ctx.state.higress.routes) {
    const auth = isRecord(route.authConfig) ? route.authConfig : undefined;
    const current = stringList(auth?.allowedConsumers);
    if (allowed) {
      if (current.includes(name)) continue;
      route.authConfig = {
        enabled: true,
        allowedCredentialTypes: ['key-auth'],
        ...auth,
        allowedConsumers: [...current, name],
      };
    } else if (auth && current.includes(name)) {
      auth.allowedConsumers = current.filter((item) => item !== name);
    }
  }
}

function proxied(
  ctx: MockContext,
  handler: (c: Ctx) => Promise<Response> | Response,
) {
  return (c: Ctx) => ctx.controllerDown(c) ?? handler(c);
}

/** 盘点 04 A 组（#1–#8）：模型探测、SGLang 模型、模型访问表、网关路由与 consumer。 */
export function registerModels(ctx: MockContext): void {
  const { api } = ctx;

  // #1 —— BFF 自己去探外部 LLM；没有等级门槛。
  api.post(
    '/api/agentteams/models/probe',
    async (c) => {
      const body = await readJson(c);
      if (!isRecord(body)) {
        return json(c, { success: false, message: '请求体格式错误' }, 400);
      }
      // 源用解构默认值：只有字段缺省（undefined）才落到默认。
      const type = body.type === undefined ? 'openai' : asString(body.type);
      const protocol =
        body.protocol === undefined ? 'openai/v1' : asString(body.protocol);
      const token = asString(body.token).trim();
      const baseUrl = asString(body.baseUrl).trim();
      if (!token) {
        return json(c, { success: false, message: '请先输入 API Key' }, 400);
      }
      if (baseUrl) {
        const reason = probeUrlRejection(ctx, baseUrl);
        if (reason) {
          return json(
            c,
            { success: false, message: `Base URL rejected: ${reason}` },
            400,
          );
        }
      }
      const target = probeTarget(type, protocol, baseUrl);
      if (!target) {
        return json(
          c,
          {
            success: false,
            message: `不支持的提供商类型: ${type}，请提供自定义 Base URL`,
          },
          400,
        );
      }
      return json(c, probeOutcome(token, target));
    },
    { name: 'models.probe' },
  );

  // #2 —— BFF 直连 SGLang 的 /v1/models。
  api.get(
    '/api/agentteams/sglang-models',
    (c) => {
      const sglang = modelsOf(ctx).sglang;
      const url = sglangUrl(ctx.state.system, sglang.envUrl);
      if (!url) return json(c, { enabled: false, models: [] });
      if (
        sglang.failure === 'unreachable' ||
        hostOf(url).includes('unreachable')
      ) {
        return json(
          c,
          { enabled: true, models: [], error: 'fetch failed' },
          503,
        );
      }
      if (sglang.failure === 'http') {
        return json(
          c,
          {
            enabled: true,
            models: [],
            error: `SGLang responded with HTTP ${sglang.httpStatus}`,
          },
          502,
        );
      }
      const models = [...new Set(sglang.models.filter((id) => id.length > 0))];
      return json(c, { enabled: true, models });
    },
    { name: 'models.sglang.list' },
  );

  // #3
  api.get(
    '/api/agentteams/model-access-tables',
    proxied(ctx, (c) => {
      const tables = modelsOf(ctx).modelAccessTables;
      return tables.supported ? json(c, tables.tables) : upstreamNotFound(c);
    }),
    { name: 'models.accessTables.list', audit: 'proxy' },
  );

  // #4 —— 由 Higress 的 AI 路由实时派生，和模型页看到的是同一份。
  api.get(
    '/api/agentteams/gateway/ai-routes',
    proxied(ctx, (c) => {
      const mode = modelsOf(ctx).gateway.aiRoutesMode;
      if (mode === 'unsupported') return upstreamNotFound(c);
      if (mode === 'forbidden') {
        return json(c, { message: 'forbidden: insufficient permission' }, 403);
      }
      const routes = ctx.state.higress.routes.map((route) => ({
        name: route.name,
        upstreams: (Array.isArray(route.upstreams) ? route.upstreams : [])
          .filter((upstream): upstream is JsonObject => isRecord(upstream))
          .map((upstream) => ({
            provider: upstream.provider,
            weight: upstream.weight,
          })),
        allowedConsumers: stringList(
          isRecord(route.authConfig)
            ? route.authConfig.allowedConsumers
            : undefined,
        ),
      }));
      return json(c, { routes });
    }),
    { name: 'gateway.aiRoutes.list', audit: 'proxy' },
  );

  // #5
  api.get(
    '/api/agentteams/gateway/consumers',
    proxied(ctx, (c) =>
      json(c, modelsOf(ctx).gateway.consumers.map(publicConsumer)),
    ),
    { name: 'gateway.consumers.list', audit: 'proxy' },
  );

  // #6
  api.post(
    '/api/agentteams/gateway/consumers',
    async (c) => {
      const denied =
        ctx.rbac.levelOnly(c, 'create', 'gateway.consumer', 'new') ??
        ctx.controllerDown(c);
      if (denied) return denied;
      const body = await readJson(c);
      const name = isRecord(body) ? asString(body.name).trim() : '';
      if (!name) return json(c, { message: 'name is required' }, 400);
      const gateway = modelsOf(ctx).gateway;
      if (gateway.consumers.some((item) => item.name === name)) {
        return json(c, { message: 'consumer already exists' }, 409);
      }
      let apiKey = isRecord(body) ? asString(body.credential_key) : '';
      if (!apiKey) {
        apiKey = `sk-mock-consumer-${String(gateway.nextKeyId).padStart(4, '0')}`;
        gateway.nextKeyId += 1;
      }
      const consumer: GatewayConsumer = {
        name,
        consumer_id: `c-${name}`,
        api_key: apiKey,
        status: 'created',
      };
      gateway.consumers.push(consumer);
      return json(c, { ...publicConsumer(consumer), api_key: apiKey }, 201);
    },
    { name: 'gateway.consumers.create', audit: 'proxy' },
  );

  // #8 —— 先于 #7 注册只是为了和源目录顺序一致；两条路径不冲突。
  api.post(
    '/api/agentteams/gateway/consumers/:id/bind',
    (c) => {
      const id = param(c, 'id');
      const denied =
        ctx.rbac.levelOnly(c, 'update', 'gateway.consumer', id) ??
        ctx.controllerDown(c);
      if (denied) return denied;
      const consumer = findConsumer(ctx, id);
      if (!consumer) return json(c, { message: 'consumer not found' }, 404);
      consumer.status = 'bound';
      setRouteAccess(ctx, consumer.name, true);
      return json(c, publicConsumer(consumer));
    },
    { name: 'gateway.consumers.bind', audit: 'proxy' },
  );

  // #7
  api.delete(
    '/api/agentteams/gateway/consumers/:id',
    (c) => {
      const id = param(c, 'id');
      const denied =
        ctx.rbac.levelOnly(c, 'delete', 'gateway.consumer', id) ??
        ctx.controllerDown(c);
      if (denied) return denied;
      const consumer = findConsumer(ctx, id);
      if (!consumer) return json(c, { message: 'consumer not found' }, 404);
      const gateway = modelsOf(ctx).gateway;
      gateway.consumers = gateway.consumers.filter((item) => item !== consumer);
      setRouteAccess(ctx, consumer.name, false);
      return c.body(null, 204);
    },
    { name: 'gateway.consumers.delete', audit: 'proxy' },
  );
}
