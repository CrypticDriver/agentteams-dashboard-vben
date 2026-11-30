import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import McpServerDialog from './mcp-server-dialog.vue';

const mutations = await vi.hoisted(async () => {
  const { ref: hoistedRef } = await import('vue');
  return {
    create: vi.fn(),
    createPending: hoistedRef(false),
    test: vi.fn(),
    testPending: hoistedRef(false),
    update: vi.fn(),
    updatePending: hoistedRef(false),
  };
});

// 只验证表单控件形态（枚举走 Select、名称/URL 保持自由输入），不需要真拨号。
vi.mock('@/hooks/use-agentteams-mcps', () => ({
  useCreateMcpServer: () => ({
    mutateAsync: mutations.create,
    isPending: mutations.createPending,
  }),
  useUpdateMcpServer: () => ({
    mutateAsync: mutations.update,
    isPending: mutations.updatePending,
  }),
  useTestMcpServer: () => ({
    mutateAsync: mutations.test,
    isPending: mutations.testPending,
  }),
}));

interface ServerProp {
  description?: string;
  headers?: Record<string, string>;
  name: string;
  timeout?: number;
  transport: 'sse' | 'streaminghttp';
  type?: string;
  url: string;
}

const wrappers: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  mutations.create.mockReset().mockResolvedValue({});
  mutations.update.mockReset().mockResolvedValue({});
  mutations.test
    .mockReset()
    .mockResolvedValue({ success: true, message: 'OK' });
  mutations.createPending.value = false;
  mutations.updatePending.value = false;
  mutations.testPending.value = false;
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

async function renderDialog(server?: ServerProp) {
  const open = ref(true);
  const openChanges: boolean[] = [];
  const onSuccess = vi.fn();
  const errorHandler = vi.fn();
  const host: Component = {
    components: { McpServerDialog },
    setup: () => ({
      onOpenChange(next: boolean) {
        openChanges.push(next);
      },
      onSuccess,
      open,
      server,
    }),
    template: `<McpServerDialog :open="open" :server="server" @update:open="onOpenChange" @success="onSuccess" />`,
  };
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { config: { errorHandler } },
    }),
  );
  await settle();
  return { errorHandler, onSuccess, openChanges };
}

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

/** testing-library `getByLabelText`：按 label 文案找到它 `for` 指向的控件。 */
function byLabel<T extends HTMLElement = HTMLElement>(name: RegExp): T {
  const label = queryAll<HTMLLabelElement>('label').find((el) =>
    name.test(clean(el)),
  );
  const target = label?.htmlFor
    ? document.querySelector<T>(`#${label.htmlFor}`)
    : null;
  if (!target) throw new Error(`找不到标签对应的控件：${name}`);
  return target;
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => clean(el) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function option(name: string): HTMLElement {
  const found = queryAll('[role="option"]').find((el) => clean(el) === name);
  if (!found) throw new Error(`找不到选项：${name}`);
  return found;
}

async function choose(label: RegExp, name: string): Promise<void> {
  userClick(byLabel(label));
  await settle();
  userClick(option(name));
  await settle();
}

function errorsShown(): string[] {
  return queryAll('form p.text-sm.text-destructive').map((el) => clean(el));
}

function headerRows(): Array<[HTMLInputElement, HTMLInputElement]> {
  const keys = queryAll<HTMLInputElement>('input[placeholder="Header 名称"]');
  const values = queryAll<HTMLInputElement>('input[placeholder="值"]');
  return keys.map((key, i) => [key, values[i] as HTMLInputElement]);
}

async function fillRequired(name = 'qa-mcp', url = 'http://example.test/mcp') {
  typeInto(byLabel<HTMLInputElement>(/服务器名称/), name);
  typeInto(byLabel<HTMLInputElement>(/服务端点 URL/), url);
  await settle(0);
}

async function submit(): Promise<void> {
  button('保存').click();
  await settle();
}

describe('McpServerDialog 字段控件形态', () => {
  it('传输方式 / 服务器类型是可选择的 Select（不是裸 Input）', async () => {
    await renderDialog();

    for (const label of [/^传输方式 \*/, /^服务器类型/]) {
      const trigger = byLabel(label);
      expect(trigger.tagName).toBe('BUTTON');
      expect(trigger.getAttribute('role')).toBe('combobox');
    }
  });

  it('传输方式候选为 SSE / Streamable HTTP', async () => {
    await renderDialog();
    userClick(byLabel(/^传输方式 \*/));
    await settle();

    expect(option('SSE')).toBeTruthy();
    expect(option('Streamable HTTP (推荐)')).toBeTruthy();
  });

  it('uses selected type and transport for testing and saving', async () => {
    await renderDialog();
    await fillRequired();
    await choose(/^服务器类型/, 'Streamable HTTP 代理');
    await choose(/^传输方式 \*/, 'Streamable HTTP (推荐)');
    button('测试').click();
    await settle();
    expect(mutations.test).toHaveBeenCalledWith(
      expect.objectContaining({ transport: 'streaminghttp' }),
    );
    await submit();
    expect(mutations.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'qa-mcp',
        type: 'streamable-http-proxy',
        transport: 'streaminghttp',
      }),
    );
  });

  it('名称 / URL / 超时保持自由输入', async () => {
    await renderDialog();

    expect(byLabel(/服务器名称/).tagName).toBe('INPUT');
    expect(byLabel(/服务端点 URL/).tagName).toBe('INPUT');
    expect(byLabel(/超时/).tagName).toBe('INPUT');
  });
});

describe('McpServerDialog 新建', () => {
  it('标题、占位、默认值与隐藏域', async () => {
    await renderDialog();
    expect(clean(must('[role="dialog"] h2'))).toBe('添加 MCP 服务器');
    expect(must('[aria-label="MCP 目录配置说明"]')).toBeTruthy();
    expect(must('[aria-label="传输方式说明"]')).toBeTruthy();
    expect(must('[aria-label="自定义请求头说明"]')).toBeTruthy();
    expect(queryAll('form label').map((el) => clean(el))).toEqual([
      '服务器名称 *',
      '服务器类型',
      '超时 (ms)',
      '服务端点 URL *',
      '传输方式 *',
      '自定义请求头',
      '描述（可选）',
    ]);

    const name = byLabel<HTMLInputElement>(/服务器名称/);
    expect(name.disabled).toBe(false);
    expect(name.placeholder).toBe('my-mcp-server');
    expect(name.name).toBe('name');
    expect(byLabel<HTMLInputElement>(/服务端点 URL/).placeholder).toBe(
      'https://example.com/mcp',
    );
    const timeout = byLabel<HTMLInputElement>(/超时/);
    expect(timeout.type).toBe('number');
    expect(timeout.placeholder).toBe('5000');
    const description = byLabel<HTMLTextAreaElement>(/描述/);
    expect(description.tagName).toBe('TEXTAREA');
    expect(description.placeholder).toBe('MCP 服务器用途描述...');
    expect(description.rows).toBe(2);

    expect(clean(byLabel(/^服务器类型/))).toBe('选择类型');
    expect(clean(byLabel(/^传输方式 \*/))).toBe('SSE');
    expect(
      must<HTMLInputElement>('input[type="hidden"][name="type"]').value,
    ).toBe('');
    const transportValue = must<HTMLInputElement>('#transport-value');
    expect(transportValue.name).toBe('transport');
    expect(transportValue.value).toBe('sse');

    expect(headerRows()).toEqual([]);
    expect(button('保存').type).toBe('submit');
    expect(button('保存').disabled).toBe(false);
    expect(button('取消').type).toBe('button');
    expect(button('测试').type).toBe('button');
  });

  it('服务器类型候选三项，选中后隐藏域同步', async () => {
    await renderDialog();
    userClick(byLabel(/^服务器类型/));
    await settle();
    expect(
      queryAll('[role="option"]').map((el) => [el.dataset.value, clean(el)]),
    ).toEqual([
      ['streamable-http-proxy', 'Streamable HTTP 代理'],
      ['sse-proxy', 'SSE 代理'],
      ['rest-to-mcp', 'REST to MCP'],
    ]);
    userClick(option('REST to MCP'));
    await settle();
    expect(clean(byLabel(/^服务器类型/))).toBe('REST to MCP');
    expect(
      must<HTMLInputElement>('input[type="hidden"][name="type"]').value,
    ).toBe('rest-to-mcp');
  });

  it('必填校验：提交前不提示；空提交两条必填文案并聚焦名称；提交后逐字重校验', async () => {
    const { onSuccess, openChanges } = await renderDialog();
    const name = byLabel<HTMLInputElement>(/服务器名称/);
    const url = byLabel<HTMLInputElement>(/服务端点 URL/);

    typeInto(name, '-bad');
    typeInto(url, 'ftp://x');
    await settle(0);
    expect(errorsShown()).toEqual([]);
    typeInto(name, '');
    typeInto(url, '');
    await settle(0);

    await submit();
    expect(errorsShown()).toEqual(['请输入服务器名称', '请输入服务端点 URL']);
    expect(document.activeElement).toBe(name);
    expect(mutations.create).not.toHaveBeenCalled();

    typeInto(name, '-bad');
    await settle(0);
    expect(errorsShown()).toEqual([
      '仅允许字母、数字、点、下划线、连字符',
      '请输入服务端点 URL',
    ]);
    typeInto(name, '中文');
    await settle(0);
    expect(errorsShown()[0]).toBe('仅允许字母、数字、点、下划线、连字符');
    typeInto(name, 'a.b_c-1');
    await settle(0);
    expect(errorsShown()).toEqual(['请输入服务端点 URL']);

    await submit();
    expect(document.activeElement).toBe(url);
    typeInto(url, 'ftp://x');
    await settle(0);
    expect(errorsShown()).toEqual(['须为有效的 HTTP(S) 地址']);
    typeInto(url, 'http://');
    await settle(0);
    expect(errorsShown()).toEqual(['须为有效的 HTTP(S) 地址']);
    await submit();
    expect(mutations.create).not.toHaveBeenCalled();

    typeInto(url, 'https://mcp.example.com/x');
    await settle(0);
    expect(errorsShown()).toEqual([]);
    await submit();
    expect(mutations.create).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(openChanges).toEqual([false]);
  });

  it('可选项全留空时的请求体：type 空串、timeout NaN、description 空串、无 headers', async () => {
    const { onSuccess, openChanges } = await renderDialog();
    await fillRequired('c1-probe', 'https://mcp.example.com/probe');
    await submit();
    expect(mutations.create.mock.calls).toEqual([
      [
        {
          name: 'c1-probe',
          url: 'https://mcp.example.com/probe',
          transport: 'sse',
          type: '',
          timeout: Number.NaN,
          description: '',
          headers: undefined,
        },
      ],
    ]);
    // NaN 经 JSON.stringify 即 null（与原版 valueAsNumber 一致）
    expect(JSON.stringify(mutations.create.mock.calls[0]?.[0])).toBe(
      '{"name":"c1-probe","url":"https://mcp.example.com/probe","transport":"sse","type":"","timeout":null,"description":""}',
    );
    expect(mutations.update).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(openChanges).toEqual([false]);
  });

  it('超时、描述、请求头进入请求体：键去空白、空键行丢弃、移除行同时删值', async () => {
    await renderDialog();
    await fillRequired();
    typeInto(byLabel<HTMLInputElement>(/超时/), '4500');
    typeInto(byLabel<HTMLTextAreaElement>(/描述/), '说明');

    button('添加').click();
    button('添加').click();
    button('添加').click();
    await settle(0);
    expect(headerRows().length).toBe(3);

    typeInto(headerRows()[0]?.[0] as HTMLInputElement, ' X-API-Key ');
    await settle(0);
    typeInto(headerRows()[0]?.[1] as HTMLInputElement, 'k1');
    typeInto(headerRows()[1]?.[0] as HTMLInputElement, 'X-Drop');
    await settle(0);
    typeInto(headerRows()[1]?.[1] as HTMLInputElement, 'gone');
    await settle(0);
    expect(headerRows().map(([k, v]) => [k.value, v.value])).toEqual([
      [' X-API-Key ', 'k1'],
      ['X-Drop', 'gone'],
      ['', ''],
    ]);

    queryAll<HTMLButtonElement>('button')
      .filter((el) => clean(el) === '移除')[1]
      ?.click();
    await settle(0);
    expect(headerRows().map(([k, v]) => [k.value, v.value])).toEqual([
      [' X-API-Key ', 'k1'],
      ['', ''],
    ]);

    await submit();
    expect(mutations.create.mock.calls).toEqual([
      [
        {
          name: 'qa-mcp',
          url: 'http://example.test/mcp',
          transport: 'sse',
          type: '',
          timeout: 4500,
          description: '说明',
          headers: { 'X-API-Key': 'k1' },
        },
      ],
    ]);
  });

  it('原版行为（保留）：先填值后填名，值不跟随到新键；改名时值随旧键迁移', async () => {
    await renderDialog();
    await fillRequired();
    button('添加').click();
    await settle(0);
    typeInto(headerRows()[0]?.[1] as HTMLInputElement, 'typed-first');
    await settle(0);
    expect(headerRows()[0]?.[1].value).toBe('typed-first');
    typeInto(headerRows()[0]?.[0] as HTMLInputElement, 'A');
    await settle(0);
    expect(headerRows()[0]?.[1].value).toBe('');

    typeInto(headerRows()[0]?.[1] as HTMLInputElement, 'v');
    await settle(0);
    typeInto(headerRows()[0]?.[0] as HTMLInputElement, 'Authorization');
    await settle(0);
    expect(headerRows()[0]?.[1].value).toBe('v');

    await submit();
    expect(mutations.create.mock.calls[0]?.[0].headers).toEqual({
      Authorization: 'v',
    });
  });

  it('保存失败：不回调 success、弹窗不关、表单保留，异常不被吞', async () => {
    const failure = new Error('创建 MCP 服务器失败: 403 {"success":false}');
    mutations.create.mockRejectedValue(failure);
    const { errorHandler, onSuccess, openChanges } = await renderDialog();
    await fillRequired();
    await submit();
    expect(mutations.create).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(openChanges).toEqual([]);
    expect(byLabel<HTMLInputElement>(/服务器名称/).value).toBe('qa-mcp');
    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(errorHandler.mock.calls[0]?.[0]).toBe(failure);
    // 原版没有 toast / 行内错误
    expect(errorsShown()).toEqual([]);
    expect(query('.ant-message-notice')).toBeNull();
  });

  it('保存进行中：按钮禁用并显示「保存中...」', async () => {
    await renderDialog();
    mutations.createPending.value = true;
    await settle(0);
    expect(button('保存中...').disabled).toBe(true);
    mutations.createPending.value = false;
    mutations.updatePending.value = true;
    await settle(0);
    expect(button('保存中...').disabled).toBe(true);
    mutations.updatePending.value = false;
    await settle(0);
    expect(button('保存').disabled).toBe(false);
  });

  it('取消 / 右上角关闭：回传 open=false 并清空表单', async () => {
    const { onSuccess, openChanges } = await renderDialog();
    await fillRequired();
    button('添加').click();
    await settle(0);
    button('取消').click();
    await settle(0);
    expect(openChanges).toEqual([false]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(byLabel<HTMLInputElement>(/服务器名称/).value).toBe('');
    expect(byLabel<HTMLInputElement>(/服务端点 URL/).value).toBe('');
    expect(headerRows()).toEqual([]);

    must<HTMLButtonElement>(
      '[role="dialog"] [data-slot="dialog-close"]',
    ).click();
    await settle(0);
    expect(openChanges).toEqual([false, false]);
  });
});

describe('McpServerDialog 表单内「测试」', () => {
  it('URL 不是 http 开头：不发请求，直接提示', async () => {
    await renderDialog();
    button('测试').click();
    await settle(0);
    expect(mutations.test).not.toHaveBeenCalled();
    const result = must('form div.rounded.text-xs');
    expect(clean(result)).toBe('请输入有效的 HTTP(S) URL 后再测试');
    expect(result.className).toContain('bg-destructive/10 text-destructive');
    // 测试不触发表单校验
    expect(errorsShown()).toEqual([]);
  });

  it('超时留空用 8000，无请求头时不带 headers；成功结果带耗时', async () => {
    mutations.test.mockResolvedValue({
      success: true,
      message: '连接成功: github-mcp-server (协议 2025-03-26)',
      statusCode: 200,
      latencyMs: 132,
    });
    await renderDialog();
    await fillRequired();
    button('测试').click();
    await settle();
    expect(mutations.test.mock.calls).toEqual([
      [{ url: 'http://example.test/mcp', transport: 'sse', timeout: 8000 }],
    ]);
    const result = must('form div.rounded.text-xs');
    expect(result.className).toContain('bg-emerald-500/10 text-emerald-600');
    expect([...result.querySelectorAll('span')].map((el) => clean(el))).toEqual(
      ['连接成功: github-mcp-server (协议 2025-03-26)', '(132ms)'],
    );
    expect(mutations.create).not.toHaveBeenCalled();
  });

  it('带上表单里的超时与请求头；失败结果用警示色、无耗时则不显示括号', async () => {
    mutations.test.mockResolvedValue({
      success: false,
      message: '鉴权失败 (401)：请检查登记配置中的 Authorization 等请求头',
    });
    await renderDialog();
    await fillRequired();
    typeInto(byLabel<HTMLInputElement>(/超时/), '1200');
    button('添加').click();
    await settle(0);
    typeInto(headerRows()[0]?.[0] as HTMLInputElement, 'Authorization');
    await settle(0);
    typeInto(headerRows()[0]?.[1] as HTMLInputElement, 'Bearer t');
    await settle(0);
    button('测试').click();
    await settle();
    expect(mutations.test.mock.calls).toEqual([
      [
        {
          url: 'http://example.test/mcp',
          transport: 'sse',
          timeout: 1200,
          headers: { Authorization: 'Bearer t' },
        },
      ],
    ]);
    const result = must('form div.rounded.text-xs');
    expect(result.className).toContain('bg-destructive/10 text-destructive');
    expect([...result.querySelectorAll('span')].map((el) => clean(el))).toEqual(
      ['鉴权失败 (401)：请检查登记配置中的 Authorization 等请求头'],
    );
  });

  it('超时为 0 / 负数时回落到 8000', async () => {
    await renderDialog();
    await fillRequired();
    typeInto(byLabel<HTMLInputElement>(/超时/), '0');
    await settle(0);
    button('测试').click();
    await settle();
    typeInto(byLabel<HTMLInputElement>(/超时/), '-5');
    await settle(0);
    button('测试').click();
    await settle();
    expect(mutations.test.mock.calls.map((call) => call[0].timeout)).toEqual([
      8000, 8000,
    ]);
  });

  it('请求抛错：显示错误消息；非 Error 显示「测试请求失败」', async () => {
    mutations.test.mockRejectedValueOnce(
      new Error('MCP Server 地址不合法（需以 http:// 或 https:// 开头）'),
    );
    const { errorHandler } = await renderDialog();
    await fillRequired();
    button('测试').click();
    await settle();
    expect(clean(must('form div.rounded.text-xs'))).toBe(
      'MCP Server 地址不合法（需以 http:// 或 https:// 开头）',
    );

    mutations.test.mockRejectedValueOnce('boom');
    button('测试').click();
    await settle();
    expect(clean(must('form div.rounded.text-xs'))).toBe('测试请求失败');
    expect(errorHandler).not.toHaveBeenCalled();
  });

  it('测试进行中：按钮禁用', async () => {
    await renderDialog();
    mutations.testPending.value = true;
    await settle(0);
    expect(button('测试').disabled).toBe(true);
    expect(button('测试').querySelector('svg.animate-spin')).toBeTruthy();
  });
});

describe('McpServerDialog 编辑', () => {
  const server: ServerProp = {
    name: 'qa mcp/旧名',
    url: 'http://example.test/mcp',
    transport: 'streaminghttp',
    type: 'sse-proxy',
    timeout: 4500,
    headers: { Authorization: 'Bearer old', 'X-Trace': '1' },
    description: 'Existing MCP',
  };

  it('回填全部字段；名称禁用且不带必填星号', async () => {
    await renderDialog(server);
    expect(clean(must('[role="dialog"] h2'))).toBe('编辑 MCP 服务器');
    expect(clean(must('label[for="name"]'))).toBe('服务器名称');
    const name = byLabel<HTMLInputElement>(/服务器名称/);
    expect(name.value).toBe('qa mcp/旧名');
    expect(name.disabled).toBe(true);
    expect(byLabel<HTMLInputElement>(/服务端点 URL/).value).toBe(
      'http://example.test/mcp',
    );
    expect(byLabel<HTMLInputElement>(/超时/).value).toBe('4500');
    expect(byLabel<HTMLTextAreaElement>(/描述/).value).toBe('Existing MCP');
    expect(clean(byLabel(/^服务器类型/))).toBe('SSE 代理');
    expect(clean(byLabel(/^传输方式 \*/))).toBe('Streamable HTTP (推荐)');
    expect(must<HTMLInputElement>('#transport-value').value).toBe(
      'streaminghttp',
    );
    expect(headerRows().map(([k, v]) => [k.value, v.value])).toEqual([
      ['Authorization', 'Bearer old'],
      ['X-Trace', '1'],
    ]);
  });

  it('保存走 update：name 在外层、其余在 data；编辑态不校验名称字符集', async () => {
    const { onSuccess, openChanges } = await renderDialog(server);
    typeInto(byLabel<HTMLTextAreaElement>(/描述/), 'Edited MCP');
    typeInto(
      byLabel<HTMLInputElement>(/服务端点 URL/),
      'https://new.example/mcp',
    );
    await settle(0);
    await submit();
    expect(errorsShown()).toEqual([]);
    expect(mutations.create).not.toHaveBeenCalled();
    expect(mutations.update.mock.calls).toEqual([
      [
        {
          name: 'qa mcp/旧名',
          data: {
            url: 'https://new.example/mcp',
            transport: 'streaminghttp',
            type: 'sse-proxy',
            timeout: 4500,
            headers: { Authorization: 'Bearer old', 'X-Trace': '1' },
            description: 'Edited MCP',
          },
        },
      ],
    ]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(openChanges).toEqual([false]);
  });

  it('清空超时与全部请求头后保存：timeout NaN、headers undefined', async () => {
    await renderDialog(server);
    typeInto(byLabel<HTMLInputElement>(/超时/), '');
    await settle(0);
    for (const _ of [0, 1]) {
      queryAll<HTMLButtonElement>('button')
        .find((el) => clean(el) === '移除')
        ?.click();
      await settle(0);
    }
    expect(headerRows()).toEqual([]);
    await submit();
    const sent = mutations.update.mock.calls[0]?.[0];
    expect(sent.data.timeout).toBeNaN();
    expect(sent.data.headers).toBeUndefined();
    expect(JSON.stringify(sent.data)).toBe(
      '{"url":"http://example.test/mcp","transport":"streaminghttp","type":"sse-proxy","timeout":null,"description":"Existing MCP"}',
    );
  });

  it('更新失败：弹窗不关', async () => {
    mutations.update.mockRejectedValue(new Error('更新 MCP 服务器失败: 403 '));
    const { errorHandler, onSuccess, openChanges } = await renderDialog(server);
    await submit();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(openChanges).toEqual([]);
    expect(errorHandler).toHaveBeenCalledTimes(1);
  });
});
