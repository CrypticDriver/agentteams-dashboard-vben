import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '../_shared/test-helpers';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './index';

const components = { Tabs, TabsContent, TabsList, TabsTrigger };

function tab(value: string): HTMLButtonElement {
  return must<HTMLButtonElement>(`[data-testid="tab-${value}"]`);
}

function panel(value: string): HTMLElement | null {
  return query(`[data-testid="panel-${value}"]`);
}

const BODY = `
  <TabsList class="w-full">
    <TabsTrigger value="overview" data-testid="tab-overview">概览</TabsTrigger>
    <TabsTrigger value="logs" data-testid="tab-logs">日志</TabsTrigger>
    <TabsTrigger value="off" data-testid="tab-off" disabled>禁用</TabsTrigger>
    <TabsTrigger value="yaml" data-testid="tab-yaml">YAML</TabsTrigger>
  </TabsList>
  <TabsContent value="overview" data-testid="panel-overview">概览内容</TabsContent>
  <TabsContent value="logs" data-testid="panel-logs" class="mt-4">日志内容</TabsContent>
  <TabsContent value="off" data-testid="panel-off">禁用内容</TabsContent>
  <TabsContent value="yaml" data-testid="panel-yaml">YAML 内容</TabsContent>`;

afterEach(cleanup);

describe('Tabs', () => {
  it('defaultValue：只渲染激活面板，data-state / aria 正确', async () => {
    mountHost({
      components,
      template: `<Tabs default-value="overview" class="w-full">${BODY}</Tabs>`,
    });
    await settle(0);

    const root = must('[data-slot="tabs"]');
    expect(root.className).toContain('flex-col');
    expect(root.className).toContain('w-full');
    expect(root.dataset.orientation).toBe('horizontal');
    const list = must('[role="tablist"]');
    expect(list.dataset.slot).toBe('tabs-list');
    expect(list.className).toContain('w-full');
    expect(list.className).not.toContain('w-fit');
    expect(queryAll('[role="tab"]')).toHaveLength(4);

    expect(tab('overview').getAttribute('type')).toBe('button');
    expect(tab('overview').dataset.state).toBe('active');
    expect(tab('overview').getAttribute('aria-selected')).toBe('true');
    expect(tab('overview').tabIndex).toBe(0);
    expect(tab('logs').dataset.state).toBe('inactive');
    expect(tab('logs').getAttribute('aria-selected')).toBe('false');
    expect(tab('logs').tabIndex).toBe(-1);

    const active = panel('overview');
    expect(active?.getAttribute('role')).toBe('tabpanel');
    expect(active?.dataset.state).toBe('active');
    expect(active?.getAttribute('aria-labelledby')).toBe(tab('overview').id);
    expect(tab('overview').getAttribute('aria-controls')).toBe(active?.id);
    expect(panel('logs')).toBeNull();
  });

  it('点击切换（非受控）', async () => {
    mountHost({
      components,
      template: `<Tabs default-value="overview">${BODY}</Tabs>`,
    });
    await settle(0);
    userClick(tab('logs'));
    await settle(0);

    expect(tab('logs').dataset.state).toBe('active');
    expect(tab('overview').dataset.state).toBe('inactive');
    expect(panel('overview')).toBeNull();
    expect(panel('logs')?.textContent).toBe('日志内容');
    expect(panel('logs')?.className).toContain('mt-4');
  });

  it('v-model:value 受控：点击 → update:value；外部改值 → 切换', async () => {
    const value = ref('overview');
    const changes: string[] = [];
    mountHost({
      components,
      setup: () => ({
        onChange(next: string) {
          changes.push(next);
          value.value = next;
        },
        value,
      }),
      template: `<Tabs :value="value" @update:value="onChange">${BODY}</Tabs>`,
    });
    await settle(0);
    userClick(tab('yaml'));
    await settle(0);
    expect(changes).toEqual(['yaml']);
    expect(panel('yaml')).not.toBeNull();

    // 点当前项不重复通知
    userClick(tab('yaml'));
    await settle(0);
    expect(changes).toEqual(['yaml']);

    value.value = 'logs';
    await settle(0);
    expect(tab('logs').dataset.state).toBe('active');
    expect(panel('yaml')).toBeNull();
  });

  it('disabled 的 tab 点了不切换', async () => {
    mountHost({
      components,
      template: `<Tabs default-value="overview">${BODY}</Tabs>`,
    });
    await settle(0);
    expect(tab('off').disabled).toBe(true);
    userClick(tab('off'));
    await settle(0);

    expect(tab('overview').dataset.state).toBe('active');
    expect(panel('off')).toBeNull();
  });

  it('方向键在 tab 间移动并切换，跳过 disabled，首尾循环', async () => {
    mountHost({
      components,
      template: `<Tabs default-value="logs">${BODY}</Tabs>`,
    });
    await settle(0);
    tab('logs').focus();
    keydown(tab('logs'), 'ArrowRight');
    await settle(0);
    expect(document.activeElement).toBe(tab('yaml'));
    expect(tab('yaml').dataset.state).toBe('active');

    keydown(tab('yaml'), 'ArrowRight');
    await settle(0);
    expect(tab('overview').dataset.state).toBe('active');

    keydown(tab('overview'), 'End');
    await settle(0);
    expect(tab('yaml').dataset.state).toBe('active');
  });

  it('forceMount：非激活面板保留在 DOM 里并 hidden', async () => {
    mountHost({
      components,
      template: `
          <Tabs default-value="a">
            <TabsList>
              <TabsTrigger value="a">A</TabsTrigger>
              <TabsTrigger value="b">B</TabsTrigger>
            </TabsList>
            <TabsContent value="a" data-testid="panel-a">A</TabsContent>
            <TabsContent value="b" data-testid="panel-b" force-mount>B</TabsContent>
          </Tabs>`,
    });
    await settle(0);
    expect(panel('b')?.hidden).toBe(true);
    expect(panel('b')?.dataset.state).toBe('inactive');
  });
});
