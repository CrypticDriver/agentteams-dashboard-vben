import type { VueWrapper } from '@vue/test-utils';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerQwenCodeBridgeCard from './worker-qwen-code-bridge-card.vue';

const api = vi.hoisted(() => ({
  getMillforgeIndex: vi.fn(),
  getWorkerPlugins: vi.fn(),
  installWorkerPlugin: vi.fn(),
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/lib/agentteams-api', () => ({ agentteamsApi: api }));
vi.mock('@/core/toast', () => ({ toast: toastMock }));

function zip(version: string): string {
  return `qwenpaw-qwencode-bridge-${version}.zip`;
}

function entry(version: string) {
  return { artifacts: [{ name: zip(version), sha256: `sha-${version}` }] };
}

function indexOf(
  channel: string,
  latest: null | string,
  versions: Record<string, unknown>,
) {
  return {
    schema: 1,
    channel,
    modules: {
      'qwenpaw-qwencode-bridge': {
        kind: 'plugin',
        pluginId: 'qwen-code-bridge',
        latest,
        versions,
      },
    },
    source: 'github',
    repo: 'LUOSENGWA/Millforge',
    fetched_at: '2026-11-08T01:30:00Z',
  };
}

const STABLE_INDEX = indexOf('stable', '0.3.0', {
  '0.3.0': entry('0.3.0'),
  '0.2.0': entry('0.2.0'),
  '0.1.0': entry('0.1.0'),
});

const BETA_INDEX = indexOf('beta', '0.4.0-beta.1', {
  '0.4.0-beta.1': entry('0.4.0-beta.1'),
});

interface Server {
  indexes: Record<string, unknown>;
  installed: null | string;
}

let server: Server;

function installServer(installed: null | string = null): void {
  server = {
    indexes: { stable: STABLE_INDEX, beta: BETA_INDEX },
    installed,
  };
  api.getMillforgeIndex.mockImplementation(
    async (queryArg: { channel: string }) => {
      const found = server.indexes[queryArg.channel];
      if (!found) return indexOf(queryArg.channel, null, {});
      return found;
    },
  );
  api.getWorkerPlugins.mockImplementation(async () =>
    server.installed
      ? [
          { id: 'other-plugin', version: '9.9.9' },
          { id: 'qwen-code-bridge', version: server.installed },
        ]
      : [{ id: 'other-plugin', version: '9.9.9' }],
  );
  api.installWorkerPlugin.mockImplementation(
    async (_worker: string, body: { version: string }) => {
      server.installed = body.version;
      return { installed: true, loaded: true };
    },
  );
}

function render(props: Record<string, unknown> = {}): VueWrapper {
  return mountBody(WorkerQwenCodeBridgeCard, {
    workerName: 'w1',
    runtime: 'qwenpaw',
    ...props,
  });
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function hasText(matcher: RegExp | string): boolean {
  return queryAll('*').some((el) => {
    const text = ownText(el);
    if (text === '') return false;
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

async function findText(matcher: RegExp | string): Promise<void> {
  await vi.waitFor(() => expect(hasText(matcher)).toBe(true));
}

function nameOf(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function queryButton(matcher: RegExp | string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find((item) => {
    const name = nameOf(item);
    return typeof matcher === 'string' ? name === matcher : matcher.test(name);
  });
}

async function findButton(
  matcher: RegExp | string,
): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const found = queryButton(matcher);
    if (!found) throw new Error(`找不到按钮：${matcher}`);
    return found;
  });
}

function status(): string {
  return nameOf(must('[aria-label="桥安装状态"]'));
}

async function findStatus(text: string): Promise<void> {
  await vi.waitFor(() => expect(status()).toBe(text));
}

function trigger(label: string): HTMLButtonElement {
  return must<HTMLButtonElement>(`[role="combobox"][aria-label="${label}"]`);
}

async function openSelect(label: string): Promise<HTMLElement[]> {
  userClick(trigger(label));
  await settle();
  return queryAll('[role="option"]');
}

async function pick(label: string, value: string): Promise<void> {
  const options = await openSelect(label);
  const found = options.find((item) => item.dataset.value === value);
  if (!found) throw new Error(`找不到选项：${value}`);
  userClick(found);
  await settle();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

beforeEach(() => {
  api.getMillforgeIndex.mockReset();
  api.getWorkerPlugins.mockReset();
  api.installWorkerPlugin.mockReset();
  toastMock.success.mockReset();
  toastMock.error.mockReset();
  installServer();
});

afterEach(() => {
  cleanup();
});

describe('桥卡片：安装后实际生效', { timeout: 20_000 }, () => {
  it('首次安装：请求体只含 8 个字段 → 重读已装列表 → 状态变已是最新、安装栏消失，重新打开仍是已是最新', async () => {
    const wrapper = render();
    await findStatus('未装');
    expect(api.getWorkerPlugins).toHaveBeenCalledTimes(1);

    userClick(await findButton('安装 0.3.0'));
    await findStatus('已是最新');

    expect(api.installWorkerPlugin).toHaveBeenCalledTimes(1);
    expect(api.installWorkerPlugin.mock.calls[0]).toEqual([
      'w1',
      {
        module: 'qwenpaw-qwencode-bridge',
        source: 'github',
        repo: 'LUOSENGWA/Millforge',
        ref: 'main',
        channel: 'stable',
        version: '0.3.0',
        artifact: zip('0.3.0'),
        sha256: 'sha-0.3.0',
      },
    ]);
    await vi.waitFor(() =>
      expect(api.getWorkerPlugins).toHaveBeenCalledTimes(2),
    );
    expect(api.getWorkerPlugins.mock.calls).toEqual([['w1'], ['w1']]);
    expect(api.getMillforgeIndex).toHaveBeenCalledTimes(1);
    expect(toastMock.success.mock.calls).toEqual([
      ['QwenPaw × QwenCode 桥已安装 0.3.0'],
    ]);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(wrapper.emitted('changed')).toEqual([[]]);
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
    expect(query('[aria-label="目标版本"]')).toBeNull();

    cleanup();
    render();
    await findStatus('已是最新');
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
  });

  it('更新：已装 0.2.0 → 更新 0.3.0，提示"已更新到"，重读后已是最新', async () => {
    installServer('0.2.0');
    const wrapper = render();
    await findStatus('可更新');
    expect(must('[aria-label="桥安装状态"]').className).toContain(
      'border-transparent bg-status-waiting/15 text-status-waiting',
    );

    userClick(await findButton('更新 0.3.0'));
    await findStatus('已是最新');
    expect(must('[aria-label="桥安装状态"]').className).toContain(
      'border-transparent bg-status-done/15 text-status-done',
    );
    expect(api.installWorkerPlugin.mock.calls[0]?.[1]).toMatchObject({
      channel: 'stable',
      version: '0.3.0',
      artifact: zip('0.3.0'),
      sha256: 'sha-0.3.0',
    });
    expect(toastMock.success.mock.calls).toEqual([
      ['QwenPaw × QwenCode 桥已更新到 0.3.0'],
    ]);
    expect(wrapper.emitted('changed')).toEqual([[]]);
  });

  it('显式降级：下拉里当前版本标"当前"且禁用，选更低版本后按钮变降级，写入后下拉与按钮跟随新已装版本', async () => {
    installServer('0.2.0');
    render();
    await findStatus('可更新');
    await findButton('更新 0.3.0');
    await settle();
    expect(nameOf(trigger('目标版本'))).toBe('0.3.0');

    const options = await openSelect('目标版本');
    expect(options.map((item) => nameOf(item))).toEqual([
      '0.3.0',
      '0.2.0 · 当前',
      '0.1.0',
    ]);
    expect(options.map((item) => item.getAttribute('aria-disabled'))).toEqual([
      null,
      'true',
      null,
    ]);
    expect(options.every((item) => item.className.includes('text-xs'))).toBe(
      true,
    );

    const current = options[1];
    if (!current) throw new Error('缺少当前版本选项');
    userClick(current);
    await settle();
    expect(nameOf(trigger('目标版本'))).toBe('0.3.0');
    expect(queryAll('[role="option"]')).toHaveLength(3);

    const lower = options[2];
    if (!lower) throw new Error('缺少 0.1.0 选项');
    userClick(lower);
    await settle();
    expect(nameOf(trigger('目标版本'))).toBe('0.1.0');
    userClick(await findButton('降级 0.1.0'));

    await vi.waitFor(() =>
      expect(toastMock.success.mock.calls).toEqual([
        ['QwenPaw × QwenCode 桥已降级到 0.1.0'],
      ]),
    );
    expect(api.installWorkerPlugin.mock.calls[0]).toEqual([
      'w1',
      {
        module: 'qwenpaw-qwencode-bridge',
        source: 'github',
        repo: 'LUOSENGWA/Millforge',
        ref: 'main',
        channel: 'stable',
        version: '0.1.0',
        artifact: zip('0.1.0'),
        sha256: 'sha-0.1.0',
      },
    ]);
    await findStatus('可更新');
    await findButton('更新 0.3.0');
    expect(nameOf(trigger('目标版本'))).toBe('0.3.0');
    const after = await openSelect('目标版本');
    expect(after.map((item) => nameOf(item))).toEqual([
      '0.3.0',
      '0.2.0',
      '0.1.0 · 当前',
    ]);
  });

  it('切到 beta 频道：按新频道重拉索引，安装请求体的 channel 与版本取自该频道', async () => {
    render();
    await findStatus('未装');
    await settle();
    expect(nameOf(trigger('发布频道'))).toBe('stable');

    const options = await openSelect('发布频道');
    expect(options.map((item) => item.dataset.value)).toEqual([
      'stable',
      'beta',
      'alpha',
    ]);
    const beta = options[1];
    if (!beta) throw new Error('缺少 beta 选项');
    userClick(beta);
    await settle();

    expect(nameOf(trigger('发布频道'))).toBe('beta');
    expect(api.getMillforgeIndex.mock.calls.map(([arg]) => arg)).toEqual([
      {
        source: 'github',
        repo: 'LUOSENGWA/Millforge',
        ref: 'main',
        channel: 'stable',
      },
      {
        source: 'github',
        repo: 'LUOSENGWA/Millforge',
        ref: 'main',
        channel: 'beta',
      },
    ]);
    expect(api.getWorkerPlugins).toHaveBeenCalledTimes(1);

    userClick(await findButton('安装 0.4.0-beta.1'));
    await findStatus('已是最新');
    expect(api.installWorkerPlugin.mock.calls[0]).toEqual([
      'w1',
      {
        module: 'qwenpaw-qwencode-bridge',
        source: 'github',
        repo: 'LUOSENGWA/Millforge',
        ref: 'main',
        channel: 'beta',
        version: '0.4.0-beta.1',
        artifact: zip('0.4.0-beta.1'),
        sha256: 'sha-0.4.0-beta.1',
      },
    ]);
  });

  it('切频道会重置已选版本并清掉上次的安装报错', async () => {
    installServer('0.2.0');
    api.installWorkerPlugin.mockRejectedValueOnce(
      new ApiError('offline', 502, '/install'),
    );
    render();
    await findStatus('可更新');
    await findButton('更新 0.3.0');
    await pick('目标版本', '0.1.0');
    userClick(await findButton('降级 0.1.0'));
    await findText('目标离线或不可达，稍后重试（offline）');

    await pick('发布频道', 'beta');
    await findButton('更新 0.4.0-beta.1');
    expect(hasText(/目标离线或不可达/)).toBe(false);

    await pick('发布频道', 'stable');
    await findButton('更新 0.3.0');
    expect(nameOf(trigger('目标版本'))).toBe('0.3.0');
  });

  it('写成功但重读已装列表失败：保留本次安装版本，不报错', async () => {
    render();
    await findStatus('未装');
    api.getWorkerPlugins.mockRejectedValueOnce(
      new ApiError('bad gateway', 502, '/plugins'),
    );
    userClick(await findButton('安装 0.3.0'));
    await findStatus('已是最新');
    await vi.waitFor(() =>
      expect(api.getWorkerPlugins).toHaveBeenCalledTimes(2),
    );
    await settle();
    expect(status()).toBe('已是最新');
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(hasText(/已装版本读取失败/)).toBe(false);
  });

  it('写成功但重读的列表里没有桥插件：回落到本次安装版本', async () => {
    api.installWorkerPlugin.mockImplementation(async () => ({
      installed: true,
      loaded: false,
    }));
    render();
    await findStatus('未装');
    userClick(await findButton('安装 0.3.0'));
    await vi.waitFor(() =>
      expect(api.getWorkerPlugins).toHaveBeenCalledTimes(2),
    );
    await settle();
    expect(status()).toBe('已是最新');
  });

  it('重读到的已装版本与请求的不同：以重读结果为准', async () => {
    api.installWorkerPlugin.mockImplementation(async () => {
      server.installed = '0.2.0';
      return { installed: true, loaded: true };
    });
    render();
    await findStatus('未装');
    userClick(await findButton('安装 0.3.0'));
    await findStatus('可更新');
    expect(await findButton('更新 0.3.0')).toBeTruthy();
  });

  it.each([
    [
      409,
      'sha mismatch',
      '版本校验失败（sha256 不匹配）——索引与制品不一致，请刷新后重试（sha mismatch）',
    ],
    [502, 'offline', '目标离线或不可达，稍后重试（offline）'],
    [404, 'missing', '版本在索引中不存在，请刷新索引（missing）'],
    [400, 'runner', '该模块不可安装（runner 类型或非 zip 制品）（runner）'],
    [503, 'k8s', '当前部署形态不支持安装该模块（需本地 docker 模式）（k8s）'],
    [403, 'denied', '当前角色无权在该 Worker 安装插件（denied）'],
    [500, 'boom', '安装失败（boom）'],
    [500, '', '安装失败'],
  ])(
    '安装失败 %i（%s）：行内报错 + toast 同文案，状态与已装版本不变，不通知父级，按钮恢复可点',
    async (code, message, text) => {
      api.installWorkerPlugin.mockRejectedValue(
        new ApiError(message, code, '/install'),
      );
      const wrapper = render();
      await findStatus('未装');
      userClick(await findButton('安装 0.3.0'));

      await findText(text);
      const line = queryAll('p.text-destructive')[0];
      expect(line?.className).toBe(
        'flex items-start gap-2 text-xs text-destructive',
      );
      expect(toastMock.error.mock.calls).toEqual([[text]]);
      expect(toastMock.success).not.toHaveBeenCalled();
      expect(wrapper.emitted('changed')).toBeUndefined();
      expect(status()).toBe('未装');
      expect(api.getWorkerPlugins).toHaveBeenCalledTimes(1);
      const again = await findButton('安装 0.3.0');
      expect(again.disabled).toBe(false);
      expect(again.getAttribute('aria-busy')).toBe('false');

      api.installWorkerPlugin.mockImplementation(
        async (_worker: string, body: { version: string }) => {
          server.installed = body.version;
          return { installed: true, loaded: true };
        },
      );
      userClick(again);
      await findStatus('已是最新');
      expect(hasText(text)).toBe(false);
    },
  );

  it('安装抛出非 ApiError：按状态 0 处理，文案为"安装失败（原始消息）"', async () => {
    api.installWorkerPlugin.mockRejectedValue(new Error('socket hang up'));
    render();
    await findStatus('未装');
    userClick(await findButton('安装 0.3.0'));
    await findText('安装失败（socket hang up）');
    expect(toastMock.error.mock.calls).toEqual([
      ['安装失败（socket hang up）'],
    ]);
  });

  it('安装途中卸载：返回后不提示、不通知父级、不再重读', async () => {
    const pending = deferred<{ installed: boolean }>();
    api.installWorkerPlugin.mockReturnValue(pending.promise);
    const wrapper = render();
    await findStatus('未装');
    userClick(await findButton('安装 0.3.0'));
    await settle();
    wrapper.unmount();
    pending.resolve({ installed: true });
    await settle();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(wrapper.emitted('changed')).toBeUndefined();
    expect(api.getWorkerPlugins).toHaveBeenCalledTimes(1);
  });
});

describe('桥卡片：只读/禁用条件与状态展示', { timeout: 20_000 }, () => {
  it('安装进行中：频道、版本下拉、刷新、安装按钮全部禁用，aria-busy=true；重复点击不再发请求', async () => {
    const pending = deferred<{ installed: boolean }>();
    api.installWorkerPlugin.mockReturnValue(pending.promise);
    render();
    await findStatus('未装');
    const install = await findButton('安装 0.3.0');
    expect(install.disabled).toBe(false);
    expect(install.getAttribute('aria-busy')).toBe('false');
    expect(install.className).toContain('h-11 w-full text-sm sm:w-auto');
    expect(install.querySelector('svg')?.getAttribute('class')).not.toContain(
      'animate-spin',
    );

    userClick(install);
    await settle();
    const busy = await findButton('安装 0.3.0');
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.querySelector('svg')?.getAttribute('class')).toContain(
      'animate-spin',
    );
    expect(trigger('发布频道').disabled).toBe(true);
    expect(trigger('目标版本').disabled).toBe(true);
    const refreshDuring = await findButton('刷新');
    expect(refreshDuring.disabled).toBe(true);

    userClick(busy);
    await settle();
    expect(api.installWorkerPlugin).toHaveBeenCalledTimes(1);

    userClick(trigger('发布频道'));
    await settle();
    expect(queryAll('[role="option"]')).toHaveLength(0);

    pending.resolve({ installed: true });
    await findStatus('已是最新');
    expect(trigger('发布频道').disabled).toBe(false);
    const refreshAfter = await findButton('刷新');
    expect(refreshAfter.disabled).toBe(false);
  });

  it('索引加载中：显示"索引加载中"，没有状态徽标与安装栏，刷新禁用，频道仍可切', async () => {
    const pending = deferred<unknown>();
    api.getMillforgeIndex.mockReturnValueOnce(pending.promise);
    render();
    await settle();
    expect(hasText('索引加载中')).toBe(true);
    expect(query('[aria-label="桥安装状态"]')).toBeNull();
    expect(query('[aria-label="目标版本"]')).toBeNull();
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
    const refreshDuring = await findButton('刷新');
    expect(refreshDuring.disabled).toBe(true);
    expect(trigger('发布频道').disabled).toBe(false);

    pending.resolve(STABLE_INDEX);
    await findStatus('未装');
    expect(hasText('索引加载中')).toBe(false);
    const refreshAfter = await findButton('刷新');
    expect(refreshAfter.disabled).toBe(false);
  });

  it('刷新：按当前频道重拉索引，不重读已装列表', async () => {
    render();
    await findStatus('未装');
    server.indexes.stable = indexOf('stable', '0.3.1', {
      '0.3.1': entry('0.3.1'),
      '0.3.0': entry('0.3.0'),
    });
    userClick(await findButton('刷新'));
    await findButton('安装 0.3.1');
    expect(api.getMillforgeIndex).toHaveBeenCalledTimes(2);
    expect(api.getMillforgeIndex.mock.calls[1]?.[0]).toEqual({
      source: 'github',
      repo: 'LUOSENGWA/Millforge',
      ref: 'main',
      channel: 'stable',
    });
    expect(api.getWorkerPlugins).toHaveBeenCalledTimes(1);
  });

  it('切频道过程中旧频道的索引晚到：丢弃旧响应，以最后一次频道为准', async () => {
    const slow = deferred<unknown>();
    api.getMillforgeIndex.mockReturnValueOnce(slow.promise);
    render();
    await settle();
    await pick('发布频道', 'beta');
    await findButton('安装 0.4.0-beta.1');

    slow.resolve(STABLE_INDEX);
    await settle();
    expect(queryButton('安装 0.4.0-beta.1')).toBeTruthy();
    expect(queryButton('安装 0.3.0')).toBeUndefined();
  });

  it('索引失败：红色提示含错误详情与重试按钮，没有安装栏；状态徽标按"暂无版本"显示', async () => {
    api.getMillforgeIndex.mockRejectedValueOnce(
      new ApiError('上游不可达', 502, '/millforge/index'),
    );
    render();
    await findText('索引获取失败 · 重试');
    const alert = must('[role="alert"]');
    expect(alert.className).toContain('p-2');
    expect(must('[data-slot="alert-description"]').className).toContain(
      'text-xs',
    );
    expect(nameOf(must('[data-slot="alert-description"]'))).toContain(
      '上游不可达',
    );
    expect(status()).toBe('该频道暂无版本');
    expect(hasText('该频道暂无可用版本。')).toBe(true);
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
    const retry = await findButton('重试');
    expect(retry.disabled).toBe(false);
    expect(retry.className).toContain('px-3 text-xs');

    userClick(retry);
    await findStatus('未装');
    expect(query('[role="alert"]')).toBeNull();
  });

  it('索引抛出非 ApiError：详情回落为原始消息', async () => {
    api.getMillforgeIndex.mockRejectedValueOnce(new Error('network down'));
    render();
    await findText('索引获取失败 · 重试');
    expect(nameOf(must('[data-slot="alert-description"]'))).toBe(
      'network down',
    );
  });

  it('已装高于索引最新：徽标显示"已装 x"，说明行给出两个版本，不出安装栏', async () => {
    installServer('0.4.0');
    render();
    await findStatus('已装 0.4.0');
    expect(must('[aria-label="桥安装状态"]').className).toContain(
      'border-transparent bg-status-info/15 text-status-info',
    );
    expect(hasText('该频道无更新（已装 0.4.0 高于索引最新 0.3.0）。')).toBe(
      true,
    );
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
    expect(query('[aria-label="目标版本"]')).toBeNull();
  });

  it('该频道暂无版本：未装与已装两种说明文案', async () => {
    render();
    await findStatus('未装');
    await pick('发布频道', 'alpha');
    await findStatus('该频道暂无版本');
    expect(must('[aria-label="桥安装状态"]').className).toContain(
      'border-transparent bg-muted text-muted-foreground',
    );
    expect(hasText('该频道暂无可用版本。')).toBe(true);

    cleanup();
    installServer('0.2.0');
    render();
    await findStatus('可更新');
    await pick('发布频道', 'alpha');
    await findStatus('该频道暂无版本');
    expect(hasText('该频道暂无可用版本（已装 0.2.0）。')).toBe(true);
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
  });

  it('缺制品的版本：下拉里标"不可用"并禁用，默认选中首个可装版本；弃用版本不列出', async () => {
    server.indexes.stable = indexOf('stable', '0.5.0', {
      '0.5.0': { artifacts: [] },
      '0.4.0': { ...entry('0.4.0'), deprecated: true },
      '0.3.0': entry('0.3.0'),
    });
    render();
    await findStatus('未装');
    await findButton('安装 0.3.0');
    const options = await openSelect('目标版本');
    expect(options.map((item) => nameOf(item))).toEqual([
      '0.5.0 · 不可用',
      '0.3.0',
    ]);
    expect(options[0]?.getAttribute('aria-disabled')).toBe('true');
    const broken = options[0];
    if (!broken) throw new Error('缺少不可用选项');
    userClick(broken);
    await settle();
    expect(queryButton('安装 0.3.0')).toBeTruthy();
  });

  it('已装列表读取失败：403 与 404 同为"未提供插件列表"，其余给出失败原因；都按未装处理', async () => {
    api.getWorkerPlugins.mockRejectedValue(
      new ApiError('forbidden', 403, '/plugins'),
    );
    render();
    await findText('该 Worker 未提供插件列表（无法检测已装版本）');
    await findStatus('未装');

    cleanup();
    api.getWorkerPlugins.mockRejectedValue(new Error('network down'));
    render();
    await findText('已装版本读取失败：network down');
    await findStatus('未装');
    expect(await findButton('安装 0.3.0')).toBeTruthy();
  });

  it('workerName 变化：按新 Worker 重读已装列表，索引不重拉', async () => {
    const wrapper = render();
    await findStatus('未装');
    server.installed = '0.3.0';
    await wrapper.setProps({ workerName: 'w2' });
    await findStatus('已是最新');
    expect(api.getWorkerPlugins.mock.calls).toEqual([['w1'], ['w2']]);
    expect(api.getMillforgeIndex).toHaveBeenCalledTimes(1);
  });

  it('卡片骨架：无障碍名、模块键与各行样式', async () => {
    render();
    await findStatus('未装');
    const card = must('[aria-label="QwenPaw × QwenCode 桥"]');
    expect(card.dataset.slot).toBe('card');
    expect(card.className).toContain('gap-0 py-0');
    expect(must('[data-slot="card-content"]').className).toContain(
      'space-y-2 p-2.5',
    );
    expect(hasText('qwenpaw-qwencode-bridge')).toBe(true);
    expect(hasText('频道')).toBe(true);
    expect(trigger('发布频道').className).toContain('min-w-28 text-xs');
    expect(trigger('发布频道').dataset.size).toBe('sm');
    expect(trigger('目标版本').className).toContain('w-full text-xs sm:flex-1');
    expect(must('[aria-label="桥安装状态"]').className).toContain(
      'text-xs border-transparent bg-muted text-muted-foreground',
    );
    for (const icon of queryAll('[data-slot="card"] svg')) {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
    }
  });
});
