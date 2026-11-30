import type {
  DashboardPluginApi,
  PluginManifest,
  PluginModule,
} from '@/lib/plugins/types';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { __resetRequestForTests } from '@/core/request';
import { pluginEventBus } from '@/lib/plugins/event-bus';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { pluginManager } from '@/lib/plugins/manager';
import {
  makePluginRecord,
  PLUGIN_REGISTRY_STORAGE_KEY,
  usePluginRegistry,
} from '@/lib/plugins/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginsTab from './plugins-tab.vue';

// 原版没有这个 tab 的测试；以下用例是转写时补的，用真实的 pluginManager 与
// 注册表，只把「取清单 / 加载远程模块」和 toast 换成替身，钉住的是操作之后
// 插件系统里的实际效果（贡献项、状态、持久化），不是按钮有没有调用到函数。

const loaderMock = vi.hoisted(() => ({
  fetchManifestJson: vi.fn(),
  loadUrlPluginModule: vi.fn(),
  hashString: vi.fn(() => 'hash'),
  resolveEntryUrl: vi.fn(
    (manifestUrl: string, entry: string) => `${manifestUrl}::${entry}`,
  ),
}));
vi.mock('@/lib/plugins/loader', () => loaderMock);

const toastMock = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));
vi.mock('@/core/toast', () => ({ toast: toastMock }));

const fetchMock = vi.fn();

function manifest(id: string, extra: Partial<PluginManifest> = {}) {
  return {
    id,
    name: `${id} 插件`,
    version: '1.2.0',
    entry: { dashboard: 'index.js' },
    ...extra,
  } satisfies PluginManifest;
}

function moduleFor(id: string, options: { fail?: boolean } = {}): PluginModule {
  return {
    activate: (api: DashboardPluginApi) => {
      if (options.fail) throw new Error(`${id} 启动失败`);
      api.registerMenuItem({
        id: `${id}-menu`,
        label: id,
        target: { type: 'section', sectionId: 'overview' },
      });
    },
    deactivate: () => {},
  };
}

async function registerBundled(id: string, options: { fail?: boolean } = {}) {
  usePluginRegistry.getState().upsertRecord(
    makePluginRecord(
      manifest(id, {
        description: `${id} 的说明`,
        extensionPoints: ['sidebar-menu'],
      }),
      {
        kind: 'bundled',
        load: () => Promise.resolve(moduleFor(id, options)),
      },
    ),
  );
  if (!options.fail) await pluginManager.activate(id);
}

function row(id: string): HTMLElement {
  return must(`[data-testid="plugin-row-${id}"]`);
}

function switchOf(id: string): HTMLButtonElement {
  const found = row(id).querySelector<HTMLButtonElement>(
    'button[role="switch"]',
  );
  if (!found) throw new Error(`找不到开关：${id}`);
  return found;
}

function titled(id: string, title: string): HTMLButtonElement | null {
  return row(id).querySelector<HTMLButtonElement>(`button[title="${title}"]`);
}

function buttonNamed(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function menuIds(): string[] {
  return useExtensionStore.getState().menuItems.map((r) => r.pluginId);
}

function persisted(): { disabledIds?: string[]; installedUrls?: string[] } {
  const raw = localStorage.getItem(PLUGIN_REGISTRY_STORAGE_KEY);
  const parsed = raw
    ? (JSON.parse(raw) as {
        state?: { disabledIds?: string[]; installedUrls?: string[] };
      })
    : {};
  return parsed.state ?? {};
}

beforeEach(() => {
  __resetRequestForTests();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  for (const fn of Object.values(toastMock)) fn.mockReset();
  loaderMock.fetchManifestJson.mockReset();
  loaderMock.loadUrlPluginModule.mockReset();
  pluginManager.resetForTests();
  usePluginRegistry.setState({
    records: {},
    installedUrls: [],
    disabledIds: [],
    ready: true,
  });
  useExtensionStore.getState().clear();
  pluginEventBus.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PluginsTab（设置 → 插件）', () => {
  it('列表：名称/版本/状态/来源/说明/扩展点；内置插件没有重新加载与卸载', async () => {
    await registerBundled('alpha');
    mountBody(PluginsTab);
    await settle();

    const text = row('alpha').textContent ?? '';
    expect(text).toContain('alpha 插件');
    expect(text).toContain('v1.2.0');
    expect(text).toContain('运行中');
    expect(text).toContain('内置');
    expect(text).toContain('alpha 的说明');
    expect(document.body.textContent).toContain('已安装插件（1）');
    expect(switchOf('alpha').getAttribute('aria-checked')).toBe('true');
    expect(switchOf('alpha').getAttribute('aria-label')).toBe(
      '启用插件 alpha 插件',
    );
    expect(titled('alpha', '下载 plugin.json')).not.toBeNull();
    expect(titled('alpha', '重新加载')).toBeNull();
    expect(titled('alpha', '卸载')).toBeNull();
  });

  it('未就绪时显示加载提示；就绪且为空显示「暂无插件」', async () => {
    usePluginRegistry.setState({ ready: false });
    mountBody(PluginsTab);
    await settle();
    expect(document.body.textContent).toContain('正在发现并加载插件…');
    expect(document.body.textContent).not.toContain('暂无插件');

    usePluginRegistry.getState().setReady(true);
    await settle();
    expect(document.body.textContent).not.toContain('正在发现并加载插件…');
    expect(document.body.textContent).toContain('暂无插件');
  });

  it('停用生效：贡献项被移除、状态变已停用、停用名单持久化；再启用后贡献项回来', async () => {
    await registerBundled('alpha');
    mountBody(PluginsTab);
    await settle();
    expect(menuIds()).toEqual(['alpha']);

    switchOf('alpha').click();
    await settle();

    expect(menuIds()).toEqual([]);
    expect(usePluginRegistry.getState().records.alpha?.status).toBe('disabled');
    expect(persisted().disabledIds).toEqual(['alpha']);
    expect(switchOf('alpha').getAttribute('aria-checked')).toBe('false');
    expect(row('alpha').textContent).toContain('已停用');
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '插件「alpha 插件」已停用',
    );

    switchOf('alpha').click();
    await settle();

    expect(menuIds()).toEqual(['alpha']);
    expect(usePluginRegistry.getState().records.alpha?.status).toBe('active');
    expect(persisted().disabledIds).toEqual([]);
    expect(switchOf('alpha').getAttribute('aria-checked')).toBe('true');
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '插件「alpha 插件」已启用',
    );
  });

  it('启用时激活失败：行内显示错误、状态为错误，开关恢复可用', async () => {
    await registerBundled('broken', { fail: true });
    usePluginRegistry.getState().setDisabled('broken', true);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    // 与原版一致：enable() 抛出的错误没有被 handleToggle 接住（原版是未处理的
    // Promise 拒绝），这里由应用级 errorHandler 收到。
    const errorHandler = vi.fn();
    const wrapper = mount(PluginsTab, {
      attachTo: document.body,
      global: { config: { errorHandler } },
    });
    await settle();

    switchOf('broken').click();
    await settle();

    expect(usePluginRegistry.getState().records.broken?.status).toBe('error');
    expect(row('broken').textContent).toContain('错误');
    expect(row('broken').textContent).toContain('broken 启动失败');
    expect(switchOf('broken').disabled).toBe(false);
    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(toastMock.success).not.toHaveBeenCalled();
    wrapper.unmount();
    errorLog.mockRestore();
  });

  it('从 URL 安装：插件激活、清单地址持久化、输入框清空；随后可卸载', async () => {
    const url = 'https://plugins.example/url-plugin/plugin.json';
    loaderMock.fetchManifestJson.mockResolvedValue(manifest('url-plugin'));
    loaderMock.loadUrlPluginModule.mockResolvedValue(moduleFor('url-plugin'));
    mountBody(PluginsTab);
    await settle();

    const install = buttonNamed('安装');
    expect(install.disabled).toBe(true);
    const input = must<HTMLInputElement>(
      'input[placeholder="https://example.com/my-plugin/plugin.json"]',
    );
    typeInto(input, `  ${url}  `);
    await settle();
    expect(install.disabled).toBe(false);
    install.click();
    await settle();

    expect(loaderMock.fetchManifestJson).toHaveBeenCalledWith(url);
    expect(usePluginRegistry.getState().records['url-plugin']?.status).toBe(
      'active',
    );
    expect(menuIds()).toEqual(['url-plugin']);
    expect(persisted().installedUrls).toEqual([url]);
    expect(input.value).toBe('');
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '插件「url-plugin 插件」安装成功',
    );
    expect(row('url-plugin').textContent).toContain('URL');

    // URL 插件有「重新加载」「卸载」。
    expect(titled('url-plugin', '重新加载')).not.toBeNull();
    titled('url-plugin', '卸载')?.click();
    await settle();

    expect(query('[data-testid="plugin-row-url-plugin"]')).toBeNull();
    expect(usePluginRegistry.getState().records['url-plugin']).toBeUndefined();
    expect(menuIds()).toEqual([]);
    expect(persisted().installedUrls).toEqual([]);
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '插件「url-plugin 插件」已卸载',
    );
  });

  it('从 URL 安装失败：提示错误原因，输入保留，不留下记录', async () => {
    loaderMock.fetchManifestJson.mockRejectedValue(
      new Error('获取 plugin.json 失败: HTTP 404 (https://x/plugin.json)'),
    );
    mountBody(PluginsTab);
    await settle();
    const input = must<HTMLInputElement>(
      'input[placeholder="https://example.com/my-plugin/plugin.json"]',
    );
    typeInto(input, 'https://x/plugin.json');
    await settle();
    buttonNamed('安装').click();
    await settle();

    expect(toastMock.error).toHaveBeenCalledWith(
      '获取 plugin.json 失败: HTTP 404 (https://x/plugin.json)',
    );
    expect(input.value).toBe('https://x/plugin.json');
    expect(usePluginRegistry.getState().records).toEqual({});
    expect(buttonNamed('安装').disabled).toBe(false);
  });

  it('重新加载：URL 插件重新走一遍加载与激活', async () => {
    loaderMock.fetchManifestJson.mockResolvedValue(manifest('url-plugin'));
    loaderMock.loadUrlPluginModule.mockResolvedValue(moduleFor('url-plugin'));
    await pluginManager.installFromUrl('https://p.example/u/plugin.json');
    mountBody(PluginsTab);
    await settle();
    expect(loaderMock.loadUrlPluginModule).toHaveBeenCalledTimes(1);

    titled('url-plugin', '重新加载')?.click();
    await settle();

    expect(loaderMock.loadUrlPluginModule).toHaveBeenCalledTimes(2);
    expect(usePluginRegistry.getState().records['url-plugin']?.status).toBe(
      'active',
    );
    expect(menuIds()).toEqual(['url-plugin']);
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '插件「url-plugin 插件」已重新加载',
    );
  });

  it('上传 zip：POST /api/dashboard/plugins 后按返回的 manifestUrl 安装（不写入持久化地址）；卸载走服务端删除', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ manifestUrl: '/plugins/zip-plugin/plugin.json' }),
    );
    loaderMock.fetchManifestJson.mockResolvedValue(manifest('zip-plugin'));
    loaderMock.loadUrlPluginModule.mockResolvedValue(moduleFor('zip-plugin'));
    mountBody(PluginsTab);
    await settle();

    const input = must<HTMLInputElement>('input[type="file"]');
    expect(input.getAttribute('accept')).toBe('.zip,application/zip');
    const file = new File(['zip-bytes'], 'zip-plugin.zip', {
      type: 'application/zip',
    });
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [uploadUrl, uploadInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(String(uploadUrl)).toContain('/api/dashboard/plugins');
    expect(uploadInit.method).toBe('POST');
    expect(uploadInit.credentials).toBe('same-origin');
    expect((uploadInit.body as FormData).get('file')).toBe(file);

    expect(loaderMock.fetchManifestJson).toHaveBeenCalledWith(
      '/plugins/zip-plugin/plugin.json',
    );
    expect(usePluginRegistry.getState().records['zip-plugin']?.status).toBe(
      'active',
    );
    expect(usePluginRegistry.getState().installedUrls).toEqual([]);
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '插件「zip-plugin 插件」上传并安装成功',
    );

    fetchMock.mockImplementation(async () => Response.json({ ok: true }));
    titled('zip-plugin', '卸载')?.click();
    await settle();

    const [deleteUrl, deleteInit] = fetchMock.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(String(deleteUrl)).toContain('/api/dashboard/plugins/zip-plugin');
    expect(deleteInit.method).toBe('DELETE');
    expect(usePluginRegistry.getState().records['zip-plugin']).toBeUndefined();
  });

  it('上传 zip 失败：服务端 error 原样提示；没有 manifestUrl 时提示缺失', async () => {
    mountBody(PluginsTab);
    await settle();
    const input = must<HTMLInputElement>('input[type="file"]');
    const pick = async () => {
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: [new File(['x'], 'p.zip')],
      });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };

    fetchMock.mockResolvedValueOnce(
      Response.json({ error: '插件包缺少 plugin.json' }, { status: 400 }),
    );
    await pick();
    expect(toastMock.error).toHaveBeenLastCalledWith('插件包缺少 plugin.json');

    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 502 }));
    await pick();
    expect(toastMock.error).toHaveBeenLastCalledWith('上传失败: HTTP 502');

    fetchMock.mockResolvedValueOnce(Response.json({}));
    await pick();
    expect(toastMock.error).toHaveBeenLastCalledWith(
      '服务端未返回 manifestUrl',
    );
    expect(loaderMock.fetchManifestJson).not.toHaveBeenCalled();
  });

  it('下载清单：生成 <id>-<version>.plugin.json 并提示', async () => {
    await registerBundled('alpha');
    // jsdom 没有实现这两个静态方法：用例内临时补上，结束时拿掉。
    const createObjectURL = vi.fn(() => 'blob:manifest');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    let downloaded = '';
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloaded = this.download;
      });
    mountBody(PluginsTab);
    await settle();

    titled('alpha', '下载 plugin.json')?.click();

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(downloaded).toBe('alpha-1.2.0.plugin.json');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:manifest');
    expect(document.querySelector('a[download]')).toBeNull();
    expect(toastMock.success).toHaveBeenLastCalledWith(
      '已下载「alpha 插件」的清单',
    );
    click.mockRestore();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });
});
