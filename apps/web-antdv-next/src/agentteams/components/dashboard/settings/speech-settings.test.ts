import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRequestForTests } from '@/core/request';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SpeechSettings from './speech-settings.vue';

const config = {
  baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  model: 'qwen3-asr-flash',
  apiKeyConfigured: false,
};
const fetchMock = vi.fn();

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find(
    (button) => button.textContent?.trim() === name,
  );
}

function mustButton(name: string): HTMLButtonElement {
  const found = buttonNamed(name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

/** 表单提交：jsdom 里点 submit 按钮会触发 form 的 submit 事件。 */
function clickSubmit(name: string) {
  mustButton(name).click();
}

function bodyOf(call: number): Record<string, unknown> {
  const init = fetchMock.mock.calls[call]?.[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body)) as Record<string, unknown>;
}

beforeEach(() => {
  __resetRequestForTests();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('speech settings form', () => {
  it('saves from the page and clears the password field after the server accepts it', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(config))
      .mockResolvedValueOnce(
        Response.json({ ...config, apiKeyConfigured: true }),
      );
    mountBody(SpeechSettings, { canManage: true });
    await settle();
    // Label 通过 for 关联到输入框。
    expect(must('label[for="speech-api-key"]').textContent).toBe(
      '百炼 API Key',
    );
    typeInto(must<HTMLInputElement>('#speech-api-key'), 'ui-private-key');
    await settle();
    clickSubmit('保存语音配置');
    await settle();
    expect(must('[role="status"]').textContent).toContain('已保存');
    expect(must<HTMLInputElement>('#speech-api-key').value).toBe('');
    expect(bodyOf(1)).toEqual({
      baseUrl: config.baseUrl,
      model: config.model,
      apiKey: 'ui-private-key',
    });
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe('/api/agentteams/speech/config/');
    expect(init.method).toBe('PUT');
    expect(document.body.textContent).toContain('API Key 已配置');
  });

  it('preserves the existing key on ordinary saves and offers explicit key removal', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ ...config, apiKeyConfigured: true }),
      )
      .mockResolvedValueOnce(
        Response.json({ ...config, apiKeyConfigured: true }),
      )
      .mockResolvedValueOnce(Response.json(config));
    mountBody(SpeechSettings, { canManage: true });
    await settle();
    must('#speech-api-key');
    clickSubmit('保存语音配置');
    await settle();
    must('[role="status"]');
    expect(bodyOf(1)).not.toHaveProperty('apiKey');
    userClick(mustButton('移除 API Key'));
    await settle();
    expect(mustButton('移除 API Key').disabled).toBe(true);
    expect(bodyOf(2)).toMatchObject({ clearApiKey: true });
  });

  it('does not expose the form or read credentials for non-administrators', async () => {
    mountBody(SpeechSettings, { canManage: false });
    await settle();
    expect(query('#speech-api-key')).toBeNull();
    expect(document.body.textContent).toContain(
      '请联系管理员配置百炼语音服务。',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prevents saving before configuration loads and supports retrying a failed read', async () => {
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ error: '存储不可用' }, { status: 503 }),
      )
      .mockResolvedValueOnce(Response.json(config));
    mountBody(SpeechSettings, { canManage: true });
    await settle();
    expect(must('[role="alert"]').textContent).toContain('存储不可用');
    expect(buttonNamed('保存语音配置')).toBeUndefined();
    userClick(mustButton('重新加载语音配置'));
    await settle();
    expect(query('#speech-api-key')).not.toBeNull();
    expect(query('[role="alert"]')).toBeNull();
  });

  it('editing a field after a save clears the saved hint', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(config))
      .mockResolvedValueOnce(Response.json(config));
    mountBody(SpeechSettings, { canManage: true });
    await settle();
    clickSubmit('保存语音配置');
    await settle();
    must('[role="status"]');
    typeInto(must<HTMLInputElement>('#speech-model'), 'other-model');
    await settle();
    expect(query('[role="status"]')).toBeNull();
    typeInto(must<HTMLInputElement>('#speech-model'), '  ');
    await settle();
    expect(mustButton('保存语音配置').disabled).toBe(true);
  });
});
