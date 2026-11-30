import type { NacosConfig } from '@/lib/skill-center-types';

import type { Ref } from 'vue';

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
import * as nacosHooks from '@/hooks/use-nacos-config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import NacosConfigDialog from './nacos-config-dialog.vue';

// 原版 `nacos-config-dialog.test.tsx` 的 1 个用例 + 转写时补的表单规则用例
// （hooks 换成替身，只看表单本身）。保存 / 同步之后界面是否反映服务端新状态，
// 用真实 hooks + 假服务端在 `../resource-center-section.test.ts` 里验。

const config: NacosConfig = {
  registryUrl: 'nacos://nacos.example.com:8848/team-a',
  namespace: 'team-a',
  alias: '团队 Nacos',
  protocol: 'https',
  apiPrefix: '/',
  mode: 'services',
  username: 'admin',
  password: 'secret',
};

const updateMock = vi.hoisted(() => vi.fn());
const syncMock = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-nacos-config', async () => {
  const { ref } = await import('vue');
  const data = ref<unknown>(null);
  const isUpdateError = ref(false);
  const updateError = ref<Error | null>(null);
  const isUpdating = ref(false);
  const isSyncing = ref(false);
  return {
    useNacosConfig: () => ({ data }),
    useUpdateNacosConfig: () => ({
      mutateAsync: updateMock,
      isPending: isUpdating,
      isError: isUpdateError,
      error: updateError,
    }),
    useNacosSync: () => ({ mutateAsync: syncMock, isPending: isSyncing }),
    __state: { data, isSyncing, isUpdateError, isUpdating, updateError },
  };
});

const state = (
  nacosHooks as unknown as {
    __state: {
      data: Ref<NacosConfig | null | undefined>;
      isSyncing: Ref<boolean>;
      isUpdateError: Ref<boolean>;
      isUpdating: Ref<boolean>;
      updateError: Ref<Error | null>;
    };
  }
).__state;

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('[role="dialog"] button').find(
    (el) => clean(el) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function field(placeholder: string): HTMLInputElement {
  return must<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
}

function displayValues(): string[] {
  return queryAll<HTMLInputElement>('[role="dialog"] input').map(
    (el) => el.value,
  );
}

function triggers(): HTMLElement[] {
  return queryAll('[role="dialog"] [role="combobox"]');
}

async function choose(index: number, name: string): Promise<void> {
  const trigger = triggers()[index];
  if (!trigger) throw new Error(`找不到第 ${index} 个下拉`);
  userClick(trigger);
  await settle();
  const option = queryAll('[role="option"]').find((el) => clean(el) === name);
  if (!option) throw new Error(`找不到选项：${name}`);
  userClick(option);
  await settle();
}

describe('NacosConfigDialog', () => {
  beforeEach(() => {
    state.data.value = config;
    state.isSyncing.value = false;
    state.isUpdateError.value = false;
    state.isUpdating.value = false;
    state.updateError.value = null;
    updateMock.mockReset();
    updateMock.mockResolvedValue(config);
    syncMock.mockReset();
    syncMock.mockResolvedValue({ synced: 0 });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders saved configuration when opened', async () => {
    mountBody(NacosConfigDialog, { open: true });
    await settle();

    expect(displayValues()).toContain(config.registryUrl);
    expect(displayValues()).toContain(config.alias);
    expect(displayValues()).toContain(config.namespace);
    expect(displayValues()).toContain(config.apiPrefix);
    expect(displayValues()).toContain(config.username);
    expect(displayValues()).toContain(config.password);
  });

  it('关闭时不渲染；标题、字段说明与下拉当前值照原版', async () => {
    const wrapper = mountBody(NacosConfigDialog, { open: false });
    await settle();
    expect(query('[role="dialog"]')).toBeNull();

    await wrapper.setProps({ open: true });
    await settle();
    expect(clean(must('[data-slot="dialog-title"]'))).toBe(
      'Nacos 注册中心配置',
    );
    const text = clean(must('[role="dialog"]'));
    expect(text).toContain('注册中心 URL *');
    expect(text).toContain('格式：nacos://host:port/namespace');
    expect(text).toContain('列表中使用简短别名代替长 URL');
    expect(text).toContain('默认 /nacos，某些部署为 /');
    expect(text).toContain('用户名（可选）');
    expect(text).toContain('密码（可选）');
    expect(triggers().map((el) => clean(el))).toEqual([
      'HTTPS',
      '服务发现 (Nacos 2.x)',
    ]);
    expect(field('********').type).toBe('password');
  });

  it('未配置过：字段取默认值，「同步」禁用、「保存」因 URL 为空禁用', async () => {
    state.data.value = null;
    mountBody(NacosConfigDialog, { open: true });
    await settle();

    expect(field('nacos://host:port/namespace').value).toBe('');
    expect(field('例如：公司 Nacos').value).toBe('');
    expect(field('public').value).toBe('public');
    expect(field('/nacos').value).toBe('/nacos');
    expect(field('nacos').value).toBe('');
    expect(field('********').value).toBe('');
    expect(triggers().map((el) => clean(el))).toEqual([
      'HTTP',
      '服务发现 (Nacos 2.x)',
    ]);
    expect(button('同步').disabled).toBe(true);
    expect(button('保存').disabled).toBe(true);

    typeInto(field('nacos://host:port/namespace'), 'nacos://n1:8848/public');
    await settle(0);
    expect(button('保存').disabled).toBe(false);
    expect(button('同步').disabled).toBe(true);
  });

  it('保存：提交全部字段，空的别名 / 用户名 / 密码不带；成功后弹窗不关', async () => {
    state.data.value = null;
    const wrapper = mountBody(NacosConfigDialog, { open: true });
    await settle();

    typeInto(field('nacos://host:port/namespace'), 'nacos://n1:8848/dev');
    typeInto(field('public'), 'dev');
    await choose(0, 'HTTPS');
    await settle(0);
    userClick(button('保存'));
    await settle();

    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock).toHaveBeenCalledWith({
      registryUrl: 'nacos://n1:8848/dev',
      namespace: 'dev',
      alias: undefined,
      protocol: 'https',
      apiPrefix: '/nacos',
      mode: 'services',
      username: undefined,
      password: undefined,
    });
    expect(wrapper.emitted('update:open')).toBeUndefined();
    expect(query('[role="dialog"]')).not.toBeNull();
  });

  it('模式切到 Skill 注册中心后「API 路径前缀」一栏消失，提交时仍带原值', async () => {
    mountBody(NacosConfigDialog, { open: true });
    await settle();
    expect(query('input[placeholder="/nacos"]')).not.toBeNull();

    await choose(1, 'Skill 注册中心 (Nacos 3.2+)');
    expect(query('input[placeholder="/nacos"]')).toBeNull();

    userClick(button('保存'));
    await settle();
    expect(updateMock).toHaveBeenCalledWith({
      registryUrl: config.registryUrl,
      namespace: 'team-a',
      alias: '团队 Nacos',
      protocol: 'https',
      apiPrefix: '/',
      mode: 'skills',
      username: 'admin',
      password: 'secret',
    });
  });

  it('保存中：按钮显示「保存中...」并禁用；保存失败显示错误框', async () => {
    mountBody(NacosConfigDialog, { open: true });
    await settle();

    state.isUpdating.value = true;
    await settle(0);
    expect(button('保存中...').disabled).toBe(true);

    state.isUpdating.value = false;
    state.isUpdateError.value = true;
    state.updateError.value = new Error('更新 Nacos 配置失败: 400 bad url');
    await settle(0);
    expect(clean(must('[role="dialog"]'))).toContain(
      '更新 Nacos 配置失败: 400 bad url',
    );

    state.updateError.value = null;
    await settle(0);
    expect(clean(must('[role="dialog"]'))).toContain('保存失败');
  });

  it('同步：点击调用同步；同步中按钮禁用且图标转动', async () => {
    mountBody(NacosConfigDialog, { open: true });
    await settle();

    expect(button('同步').disabled).toBe(false);
    userClick(button('同步'));
    await settle();
    expect(syncMock).toHaveBeenCalledTimes(1);

    state.isSyncing.value = true;
    await settle(0);
    expect(button('同步').disabled).toBe(true);
    expect(button('同步').querySelector('svg.animate-spin')).not.toBeNull();
  });

  it('上次同步状态：成功 / 失败徽标与时间，失败原因单独成框', async () => {
    state.data.value = {
      ...config,
      lastSyncAt: '2026-11-30T08:00:00.000Z',
      lastSyncStatus: 'success',
    };
    mountBody(NacosConfigDialog, { open: true });
    await settle();
    let text = clean(must('[role="dialog"]'));
    expect(text).toContain('上次同步成功');
    expect(text).toContain(
      new Date('2026-11-30T08:00:00.000Z').toLocaleString('zh-CN'),
    );
    expect(query('[role="dialog"] p.whitespace-pre-line')).toBeNull();

    state.data.value = {
      ...config,
      lastSyncStatus: 'error',
      lastSyncError: '连接超时\n请检查网络',
    };
    await settle();
    text = clean(must('[role="dialog"]'));
    expect(text).toContain('上次同步失败');
    expect(must('[role="dialog"] p.whitespace-pre-line').textContent).toBe(
      '连接超时\n请检查网络',
    );
  });

  it('取消 / 关闭按钮只发 update:open(false)，不调用保存', async () => {
    const wrapper = mountBody(NacosConfigDialog, { open: true });
    await settle();

    userClick(button('取消'));
    await settle(0);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('服务端配置变了（键里的任一字段）表单按新值重建；没变则保留未保存的输入', async () => {
    mountBody(NacosConfigDialog, { open: true });
    await settle();

    typeInto(field('例如：公司 Nacos'), '草稿别名');
    await settle(0);
    state.data.value = { ...config, lastSyncStatus: 'success' };
    await settle();
    expect(field('例如：公司 Nacos').value).toBe('草稿别名');

    state.data.value = { ...config, alias: '新别名' };
    await settle();
    expect(field('例如：公司 Nacos').value).toBe('新别名');
  });
});
