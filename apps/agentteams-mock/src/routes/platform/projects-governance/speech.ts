import type { MockContext } from '../../../context';
import type { SpeechState } from '../../../state/slices/governance';
import type { Ctx } from '../../../types';

import { json, readJson } from '../../../http/respond';
import { isRecord } from '../../../types';
import { governanceOf } from './shared';

const SAMPLE_RATE = 16_000;
const WAV_HEADER_BYTES = 44;
/** 44 字节头 + 16 kHz × 2 字节 × 60 秒。 */
const MAX_SPEECH_BYTES = WAV_HEADER_BYTES + SAMPLE_RATE * 2 * 60;
const LANGUAGES = new Set(['auto', 'en', 'zh']);
const NO_STORE = { 'Cache-Control': 'no-store' };

function fail(c: Ctx, status: number, error: string): Response {
  return json(c, { error }, status);
}

/** 源 `validateSpeechWav`：固定 16 kHz、单声道、16 位 PCM。返回错误文案。 */
function wavError(bytes: Uint8Array): string | undefined {
  const length = bytes.byteLength;
  if (length <= WAV_HEADER_BYTES || length > MAX_SPEECH_BYTES) {
    return '录音为空或超过 60 秒';
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, length);
  const ascii = (offset: number, size: number): string =>
    String.fromCodePoint(...bytes.subarray(offset, offset + size));
  const dataBytes = length - WAV_HEADER_BYTES;
  const valid =
    ascii(0, 4) === 'RIFF' &&
    ascii(8, 8) === 'WAVEfmt ' &&
    ascii(36, 4) === 'data' &&
    view.getUint32(4, true) === length - 8 &&
    view.getUint32(16, true) === 16 &&
    view.getUint16(20, true) === 1 &&
    view.getUint16(22, true) === 1 &&
    view.getUint32(24, true) === SAMPLE_RATE &&
    view.getUint32(28, true) === SAMPLE_RATE * 2 &&
    view.getUint16(32, true) === 2 &&
    view.getUint16(34, true) === 16 &&
    view.getUint32(40, true) === dataBytes &&
    dataBytes % 2 === 0;
  return valid ? undefined : '录音格式必须为 16 kHz 单声道 PCM WAV';
}

// #73 —— 是否配了付费识别（任何已登录账号可读）。
function getStatus(ctx: MockContext, c: Ctx): Response {
  if (!ctx.identity(c)) return fail(c, 401, 'Unauthorized');
  const { apiKey } = governanceOf(ctx).speech;
  return json(c, { dashscopeAvailable: Boolean(apiKey) }, 200, NO_STORE);
}

/** 上游（百炼）一侧的结果：由 `speech.failure` 开关与 `fixedTranscript` 决定。 */
function upstreamResult(c: Ctx, speech: SpeechState): Response {
  if (speech.failure === 'rate-limit') {
    return fail(c, 429, '语音服务限流，请稍后重试');
  }
  if (speech.failure === 'upstream') {
    return fail(c, 502, '百炼语音识别失败，请管理员检查服务配置');
  }
  if (speech.failure === 'timeout') {
    return fail(c, 504, '语音识别超时，请重试');
  }
  const transcript = speech.fixedTranscript.trim();
  if (speech.failure === 'empty' || !transcript) {
    return fail(c, 422, '未识别到语音，请重试');
  }
  return json(c, { text: transcript }, 200, NO_STORE);
}

// #74 —— 付费识别。检查顺序与源一致：身份 → 等级 → 配置 → 语言 → 类型 → 大小 → WAV。
async function postTranscribe(ctx: MockContext, c: Ctx): Promise<Response> {
  const identity = ctx.identity(c);
  if (!identity) return fail(c, 401, 'Unauthorized');
  if ((identity.level ?? 0) < 2) {
    return fail(c, 403, '当前账号无权使用付费语音识别');
  }
  const speech = governanceOf(ctx).speech;
  if (!speech.apiKey) {
    return fail(c, 503, '管理员尚未配置百炼语音识别，请使用本地免费识别');
  }
  const language = c.req.query('language') || 'zh';
  if (!LANGUAGES.has(language)) return fail(c, 400, '不支持的识别语言');
  if (c.req.header('content-type')?.split(';')[0] !== 'audio/wav') {
    return fail(c, 415, '请提交 WAV 录音');
  }
  if (Number(c.req.header('content-length')) > MAX_SPEECH_BYTES) {
    return fail(c, 413, '录音超过 60 秒限制');
  }
  if (!c.req.raw.body) return fail(c, 400, '缺少录音');
  const audio = new Uint8Array(await c.req.arrayBuffer());
  if (audio.byteLength > MAX_SPEECH_BYTES) {
    return fail(c, 413, '录音超过 60 秒限制');
  }
  const invalid = wavError(audio);
  if (invalid) return fail(c, 400, invalid);
  return upstreamResult(c, speech);
}

// ------------------------------------------------------------- 语音服务配置

function adminDenied(ctx: MockContext, c: Ctx): Response | undefined {
  const identity = ctx.identity(c);
  if (!identity) return fail(c, 401, 'Unauthorized');
  if ((identity.level ?? 0) < 3) return fail(c, 403, '仅管理员可配置语音服务');
  return undefined;
}

/** API Key 只回「是否已配置」。 */
function configView(c: Ctx, speech: SpeechState): Response {
  return json(
    c,
    {
      baseUrl: speech.baseUrl,
      model: speech.model,
      apiKeyConfigured: Boolean(speech.apiKey),
    },
    200,
    NO_STORE,
  );
}

// #75
function getConfig(ctx: MockContext, c: Ctx): Response {
  const denied = adminDenied(ctx, c);
  if (denied) return denied;
  return configView(c, governanceOf(ctx).speech);
}

function endpointOf(baseUrl: string): undefined | URL {
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    return undefined;
  }
  const plain =
    url.protocol === 'https:' &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash;
  return plain ? url : undefined;
}

function originOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return '';
  }
}

// #76 —— 保存后 #73 / #74 立即按新配置走。
async function putConfig(ctx: MockContext, c: Ctx): Promise<Response> {
  const denied = adminDenied(ctx, c);
  if (denied) return denied;
  const body = await readJson(c);
  const { apiKey, baseUrl, clearApiKey, model } = isRecord(body) ? body : {};
  if (
    typeof baseUrl !== 'string' ||
    typeof model !== 'string' ||
    (apiKey !== undefined &&
      (typeof apiKey !== 'string' || apiKey.length > 4096)) ||
    (clearApiKey !== undefined && typeof clearApiKey !== 'boolean') ||
    !model.trim() ||
    model.length > 128
  ) {
    return fail(c, 400, '请填写有效的服务地址、模型和 API Key');
  }
  const url = endpointOf(baseUrl);
  if (!url) {
    return fail(c, 400, '服务地址须为 HTTPS，不能包含账号、密码或查询参数');
  }
  const speech = governanceOf(ctx).speech;
  const nextKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  // 换了主机却沿用旧 Key，等于把 Key 发给新主机：必须重填或显式清除。
  if (
    speech.apiKey &&
    originOf(speech.baseUrl) !== url.origin &&
    !nextKey &&
    clearApiKey !== true
  ) {
    return fail(c, 400, '修改服务主机时，请重新填写对应的 API Key');
  }
  speech.baseUrl = url.href.replace(/\/$/, '');
  speech.model = model.trim();
  speech.apiKey = clearApiKey === true ? '' : nextKey || speech.apiKey;
  return configView(c, speech);
}

/** J 组 #73–#76。 */
export function registerSpeech(ctx: MockContext): void {
  const { api } = ctx;
  api.get('/api/agentteams/speech', (c) => getStatus(ctx, c), {
    name: 'speech.status',
  });
  api.post('/api/agentteams/speech', (c) => postTranscribe(ctx, c), {
    name: 'speech.transcribe',
  });
  api.get('/api/agentteams/speech/config', (c) => getConfig(ctx, c), {
    name: 'speech.config.get',
  });
  api.put('/api/agentteams/speech/config', (c) => putConfig(ctx, c), {
    name: 'speech.config.put',
  });
}
