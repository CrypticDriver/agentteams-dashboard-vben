import {
  cleanup,
  mountBody,
  must,
  queryAll,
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

const BRIDGE_ZIP = 'qwenpaw-qwencode-bridge-0.3.0.zip';

function indexOf(latest: null | string, versions: Record<string, unknown>) {
  return {
    schema: 1,
    channel: 'stable',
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

const STABLE_INDEX = indexOf('0.3.0', {
  '0.3.0': { artifacts: [{ name: BRIDGE_ZIP, sha256: 'sha-0.3.0' }] },
  '0.2.0': {
    artifacts: [
      { name: 'qwenpaw-qwencode-bridge-0.2.0.zip', sha256: 'sha-0.2.0' },
    ],
  },
});

const EMPTY_INDEX = indexOf(null, {});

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

function buttonName(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function queryButton(matcher: RegExp | string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find((item) => {
    const name = buttonName(item);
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

describe('WorkerQwenCodeBridgeCard（QwenPaw × QwenCode 桥）', () => {
  beforeEach(() => {
    api.getMillforgeIndex.mockReset().mockResolvedValue(STABLE_INDEX);
    api.getWorkerPlugins.mockReset().mockResolvedValue([]);
    api.installWorkerPlugin
      .mockReset()
      .mockResolvedValue({ installed: true, loaded: true });
    toastMock.success.mockReset();
    toastMock.error.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('非 qwenpaw 运行时整段不渲染，也不发索引/插件请求', () => {
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'openclaw',
    });
    const container = must('[data-v-app]');
    expect(container.children).toHaveLength(0);
    expect(container.textContent).toBe('');
    expect(api.getMillforgeIndex).not.toHaveBeenCalled();
    expect(api.getWorkerPlugins).not.toHaveBeenCalled();
  });

  it('未装：按 stable 拉索引，展示未装并安装默认最新版本', async () => {
    const wrapper = mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    await findText('未装');
    expect(api.getMillforgeIndex).toHaveBeenCalledWith({
      source: 'github',
      repo: 'LUOSENGWA/Millforge',
      ref: 'main',
      channel: 'stable',
    });
    expect(api.getWorkerPlugins).toHaveBeenCalledWith('w1');

    const install = queryButton(/安装 0\.3\.0/);
    if (!install) throw new Error('找不到按钮：安装 0.3.0');
    userClick(install);

    await vi.waitFor(() =>
      expect(api.installWorkerPlugin).toHaveBeenCalledWith('w1', {
        module: 'qwenpaw-qwencode-bridge',
        source: 'github',
        repo: 'LUOSENGWA/Millforge',
        ref: 'main',
        channel: 'stable',
        version: '0.3.0',
        artifact: BRIDGE_ZIP,
        sha256: 'sha-0.3.0',
      }),
    );
    await vi.waitFor(() => expect(toastMock.success).toHaveBeenCalled());
    expect(wrapper.emitted('changed')).toBeTruthy();
    await findText('已是最新');
  });

  it('已装且与索引一致：显示已是最新，不出安装按钮', async () => {
    api.getWorkerPlugins.mockResolvedValue([
      { id: 'qwen-code-bridge', version: '0.3.0' },
    ]);
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    await findText('已是最新');
    expect(queryButton(/安装/)).toBeUndefined();
    expect(queryButton(/更新/)).toBeUndefined();
  });

  it('已装低于索引最新：显示可更新，按钮为更新', async () => {
    api.getWorkerPlugins.mockResolvedValue([
      { id: 'qwen-code-bridge', version: '0.2.0' },
    ]);
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    await findText('可更新');
    expect(await findButton(/更新 0\.3\.0/)).toBeTruthy();
  });

  it('该频道暂无版本：显示占位状态，不出安装按钮', async () => {
    api.getMillforgeIndex.mockResolvedValue(EMPTY_INDEX);
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    await findText('该频道暂无版本');
    expect(queryButton(/安装|更新|降级/)).toBeUndefined();
  });

  it('索引失败：显示「索引获取失败 · 重试」，重试后恢复', async () => {
    api.getMillforgeIndex
      .mockRejectedValueOnce(
        new ApiError('上游不可达', 502, '/millforge/index'),
      )
      .mockResolvedValue(STABLE_INDEX);
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    await findText('索引获取失败 · 重试');
    const retry = queryButton('重试');
    if (!retry) throw new Error('找不到按钮：重试');
    userClick(retry);

    await findText('未装');
    expect(api.getMillforgeIndex).toHaveBeenCalledTimes(2);
  });

  it('安装失败 409：展示 sha 校验失败文案并 toast', async () => {
    api.installWorkerPlugin.mockRejectedValue(
      new ApiError('sha mismatch', 409, '/install'),
    );
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    userClick(await findButton(/安装 0\.3\.0/));

    await findText(/sha256 不匹配/);
    expect(toastMock.error).toHaveBeenCalled();
    expect(hasText('未装')).toBe(true);
  });

  it('插件列表不可用（404）时提示无法检测已装版本，仍可安装', async () => {
    api.getWorkerPlugins.mockRejectedValue(
      new ApiError('not found', 404, '/plugins'),
    );
    mountBody(WorkerQwenCodeBridgeCard, {
      workerName: 'w1',
      runtime: 'qwenpaw',
    });

    await findText(/未提供插件列表/);
    expect(await findButton(/安装 0\.3\.0/)).toBeTruthy();
  });
});
