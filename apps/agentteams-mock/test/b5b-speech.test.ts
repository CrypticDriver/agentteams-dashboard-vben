import type { MockAppInstance } from '../src/app';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Client, createTestApp, loginAs } from './helpers';

const SPEECH = '/api/agentteams/speech/';
const CONFIG = '/api/agentteams/speech/config/';
const BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const MODEL = 'qwen3-asr-flash';
const MAX_BYTES = 44 + 16_000 * 2 * 60;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => mock.ctx.reset());

/** 与源 `encodeSpeechWav` 同构的 16 kHz 单声道 16 位 PCM WAV。 */
function wav(dataBytes = 3200): Uint8Array {
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, value: string): void => {
    for (let index = 0; index < value.length; index += 1) {
      bytes[offset + index] = value.codePointAt(index) ?? 0;
    }
  };
  ascii(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  return bytes;
}

interface Outcome {
  body: unknown;
  headers: Headers;
  status: number;
}

interface TranscribeOptions {
  audio?: Uint8Array;
  contentLength?: string;
  contentType?: string;
  search?: string;
}

async function transcribe(
  client: Client,
  options: TranscribeOptions = {},
): Promise<Outcome> {
  const headers: Record<string, string> = {
    cookie: `at_dash_sess=${client.cookie('at_dash_sess') ?? ''}`,
    'content-type': options.contentType ?? 'audio/wav',
  };
  if (options.contentLength) {
    headers['content-length'] = options.contentLength;
  }
  const response = await mock.app.request(`${SPEECH}${options.search ?? ''}`, {
    method: 'POST',
    headers,
    body: options.audio,
  });
  const body: unknown = await response.json();
  return { status: response.status, headers: response.headers, body };
}

const saveKey = (apiKey = 'sk-test') =>
  admin.put(CONFIG, { body: { baseUrl: BASE_URL, model: MODEL, apiKey } });

const patchSpeech = (speech: Record<string, unknown>) =>
  admin.call('PATCH', '/__mock/state/governance/', { body: { speech } });

describe('#75 / #76 语音服务配置', () => {
  it('种子：默认地址与模型，未配 Key；Key 本身不回显', async () => {
    const reply = await admin.get(CONFIG);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({
      baseUrl: BASE_URL,
      model: MODEL,
      apiKeyConfigured: false,
    });
  });

  it('保存后读回；#73 立即变为可用；末尾斜杠与空白被规整', async () => {
    const before = await admin.get(SPEECH);
    expect(before.body).toEqual({ dashscopeAvailable: false });
    const saved = await admin.put(CONFIG, {
      body: {
        baseUrl: ' https://asr.example.com/v1/ ',
        model: ' paraformer-v2 ',
        apiKey: ' sk-new ',
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    const view = {
      baseUrl: 'https://asr.example.com/v1',
      model: 'paraformer-v2',
      apiKeyConfigured: true,
    };
    expect(saved.body).toEqual(view);
    const read = await admin.get(CONFIG);
    expect(read.body).toEqual(view);
    expect(mock.ctx.state.governance.speech.apiKey).toBe('sk-new');
    const after = await admin.get(SPEECH);
    expect(after.body).toEqual({ dashscopeAvailable: true });
  });

  it('不带 apiKey 保存：沿用已存的 Key；clearApiKey 清空', async () => {
    await saveKey('sk-keep');
    const kept = await admin.put(CONFIG, {
      body: { baseUrl: BASE_URL, model: 'other-model' },
    });
    expect(kept.body).toEqual({
      baseUrl: BASE_URL,
      model: 'other-model',
      apiKeyConfigured: true,
    });
    expect(mock.ctx.state.governance.speech.apiKey).toBe('sk-keep');
    const cleared = await admin.put(CONFIG, {
      body: { baseUrl: BASE_URL, model: MODEL, clearApiKey: true },
    });
    expect(cleared.body).toEqual({
      baseUrl: BASE_URL,
      model: MODEL,
      apiKeyConfigured: false,
    });
    const status = await admin.get(SPEECH);
    expect(status.body).toEqual({ dashscopeAvailable: false });
  });

  it('换主机必须重填 Key 或显式清除；同主机换路径不用', async () => {
    await saveKey();
    const other = 'https://asr.example.com/v1';
    const refused = await admin.put(CONFIG, {
      body: { baseUrl: other, model: MODEL },
    });
    expect(refused.status).toBe(400);
    expect(refused.body).toEqual({
      error: '修改服务主机时，请重新填写对应的 API Key',
    });
    expect(mock.ctx.state.governance.speech.baseUrl).toBe(BASE_URL);
    const samePath = await admin.put(CONFIG, {
      body: { baseUrl: 'https://dashscope.aliyuncs.com/v2', model: MODEL },
    });
    expect(samePath.status).toBe(200);
    const refilled = await admin.put(CONFIG, {
      body: { baseUrl: other, model: MODEL, apiKey: 'sk-other' },
    });
    expect(refilled.status).toBe(200);
    const cleared = await admin.put(CONFIG, {
      body: { baseUrl: BASE_URL, model: MODEL, clearApiKey: true },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toEqual({
      baseUrl: BASE_URL,
      model: MODEL,
      apiKeyConfigured: false,
    });
  });

  it('请求体不合法 → 400', async () => {
    const invalid = '请填写有效的服务地址、模型和 API Key';
    const badUrl = '服务地址须为 HTTPS，不能包含账号、密码或查询参数';
    const cases: [unknown, string][] = [
      ['{oops', invalid],
      [{ model: MODEL }, invalid],
      [{ baseUrl: BASE_URL }, invalid],
      [{ baseUrl: BASE_URL, model: '   ' }, invalid],
      [{ baseUrl: BASE_URL, model: 'm'.repeat(129) }, invalid],
      [{ baseUrl: BASE_URL, model: MODEL, apiKey: 42 }, invalid],
      [{ baseUrl: BASE_URL, model: MODEL, apiKey: 'k'.repeat(4097) }, invalid],
      [{ baseUrl: BASE_URL, model: MODEL, clearApiKey: 'yes' }, invalid],
      [{ baseUrl: 'not a url', model: MODEL }, badUrl],
      [{ baseUrl: 'http://asr.example.com/v1', model: MODEL }, badUrl],
      [{ baseUrl: 'https://u:p@asr.example.com/v1', model: MODEL }, badUrl],
      [{ baseUrl: 'https://asr.example.com/v1?k=1', model: MODEL }, badUrl],
      [{ baseUrl: 'https://asr.example.com/v1#frag', model: MODEL }, badUrl],
    ];
    const replies = await Promise.all(
      cases.map(([body]) =>
        admin.put(CONFIG, {
          body,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    expect(replies.map((reply) => reply.status)).toEqual(cases.map(() => 400));
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map(([, error]) => ({ error })),
    );
    expect(mock.ctx.state.governance.speech.baseUrl).toBe(BASE_URL);
  });

  it('等级 2 / 1 读写都 403；未登录 401', async () => {
    const denied = { error: '仅管理员可配置语音服务' };
    const operator = await loginAs(mock.app, 'operator');
    const read = await operator.get(CONFIG);
    expect(read.status).toBe(403);
    expect(read.body).toEqual(denied);
    const viewer = await loginAs(mock.app, 'viewer');
    const write = await viewer.put(CONFIG, {
      body: { baseUrl: BASE_URL, model: MODEL, apiKey: 'sk-x' },
    });
    expect(write.status).toBe(403);
    expect(write.body).toEqual(denied);
    expect(mock.ctx.state.governance.speech.apiKey).toBe('');
    const anonymous = await new Client(mock.app).get(CONFIG);
    expect(anonymous.status).toBe(401);
  });
});

describe('#73 语音能力探测', () => {
  it('任何已登录账号可读；未登录 401', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const reply = await viewer.get(SPEECH);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({ dashscopeAvailable: false });
    const anonymous = await new Client(mock.app).get(SPEECH);
    expect(anonymous.status).toBe(401);
  });

  it('开关直接写 Key 也生效', async () => {
    await patchSpeech({ apiKey: 'sk-switch' });
    const reply = await admin.get(SPEECH);
    expect(reply.body).toEqual({ dashscopeAvailable: true });
  });
});

describe('#74 付费语音识别', () => {
  it('配好 Key 后提交合法 WAV → 200 文本', async () => {
    await saveKey();
    const reply = await transcribe(admin, { audio: wav() });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(reply.headers.get('cache-control')).toBe('no-store');
    expect(reply.body).toEqual({ text: '帮我看一下登录任务的进度' });
  });

  it('等级 2 可用；language 取 zh / en / auto；content-type 可带参数', async () => {
    await saveKey();
    const operator = await loginAs(mock.app, 'operator');
    const statuses: number[] = [];
    for (const search of ['?language=zh', '?language=en', '?language=auto']) {
      const reply = await transcribe(operator, {
        audio: wav(),
        search,
        contentType: 'audio/wav; codecs=1',
      });
      statuses.push(reply.status);
    }
    expect(statuses).toEqual([200, 200, 200]);
  });

  it('fixedTranscript 开关决定识别文本（去掉首尾空白）', async () => {
    await saveKey();
    await patchSpeech({ fixedTranscript: '  重启 coder  ' });
    const reply = await transcribe(admin, { audio: wav() });
    expect(reply.body).toEqual({ text: '重启 coder' });
  });

  it('检查顺序：等级 1 先 403，再看是否配置（503）', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const denied = await transcribe(viewer, { audio: wav() });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ error: '当前账号无权使用付费语音识别' });
    const unconfigured = await transcribe(admin, { audio: wav() });
    expect(unconfigured.status).toBe(503);
    expect(unconfigured.body).toEqual({
      error: '管理员尚未配置百炼语音识别，请使用本地免费识别',
    });
    await saveKey();
    const still = await transcribe(viewer, { audio: wav() });
    expect(still.status).toBe(403);
    const anonymous = await new Client(mock.app).post(SPEECH, { body: {} });
    expect(anonymous.status).toBe(401);
  });

  it('语言 / 类型 / 大小 / 缺体', async () => {
    await saveKey();
    const language = await transcribe(admin, {
      audio: wav(),
      search: '?language=fr',
    });
    expect(language.status).toBe(400);
    expect(language.body).toEqual({ error: '不支持的识别语言' });
    const type = await transcribe(admin, {
      audio: wav(),
      contentType: 'audio/mpeg',
    });
    expect(type.status).toBe(415);
    expect(type.body).toEqual({ error: '请提交 WAV 录音' });
    const declared = await transcribe(admin, {
      audio: wav(),
      contentLength: String(MAX_BYTES + 1),
    });
    expect(declared.status).toBe(413);
    expect(declared.body).toEqual({ error: '录音超过 60 秒限制' });
    const actual = await transcribe(admin, { audio: wav(MAX_BYTES - 42) });
    expect(actual.status).toBe(413);
    expect(actual.body).toEqual({ error: '录音超过 60 秒限制' });
    const missing = await transcribe(admin);
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: '缺少录音' });
  });

  it('wAV 校验：只有头 / 头字段不对 / 数据长度为奇数', async () => {
    await saveKey();
    const empty = await transcribe(admin, { audio: wav(0) });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: '录音为空或超过 60 秒' });
    const format = { error: '录音格式必须为 16 kHz 单声道 PCM WAV' };
    const stereo = wav();
    new DataView(stereo.buffer).setUint16(22, 2, true);
    const rate = wav();
    new DataView(rate.buffer).setUint32(24, 44_100, true);
    const magic = wav();
    magic[0] = 0;
    const replies = [
      await transcribe(admin, { audio: stereo }),
      await transcribe(admin, { audio: rate }),
      await transcribe(admin, { audio: magic }),
      await transcribe(admin, { audio: wav(3201) }),
    ];
    expect(replies.map((reply) => reply.status)).toEqual([400, 400, 400, 400]);
    expect(replies.map((reply) => reply.body)).toEqual([
      format,
      format,
      format,
      format,
    ]);
  });

  it('上游故障开关：限流 429 / 失败 502 / 超时 504 / 没识别到 422', async () => {
    await saveKey();
    const cases = [
      { failure: 'rate-limit', status: 429, error: '语音服务限流，请稍后重试' },
      {
        failure: 'upstream',
        status: 502,
        error: '百炼语音识别失败，请管理员检查服务配置',
      },
      { failure: 'timeout', status: 504, error: '语音识别超时，请重试' },
      { failure: 'empty', status: 422, error: '未识别到语音，请重试' },
    ];
    const replies: Outcome[] = [];
    for (const { failure } of cases) {
      await patchSpeech({ failure });
      replies.push(await transcribe(admin, { audio: wav() }));
    }
    expect(replies.map((reply) => reply.status)).toEqual(
      cases.map((item) => item.status),
    );
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map((item) => ({ error: item.error })),
    );
    await patchSpeech({ failure: null, fixedTranscript: '   ' });
    const blank = await transcribe(admin, { audio: wav() });
    expect(blank.status).toBe(422);
  });

  it('空种子：未配置 → 503', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    const again = await loginAs(mock.app, 'admin');
    const reply = await transcribe(again, { audio: wav() });
    expect(reply.status).toBe(503);
  });
});
