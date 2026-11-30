import { mount } from '@vue/test-utils';
import { h, nextTick } from 'vue';

import {
  cleanup,
  mountHost,
  query,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginErrorBoundary from './plugin-error-boundary.vue';

function Boom(): never {
  throw new Error('plugin render exploded');
}

function Ok() {
  return h('div', 'healthy content');
}

function bodyText(): string {
  return document.body.textContent ?? '';
}

describe('pluginErrorBoundary', () => {
  beforeEach(() => {
    // Error boundaries log via console.error; keep test output readable.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders children when there is no error', async () => {
    mountHost({
      components: { Ok, PluginErrorBoundary },
      template: `
        <PluginErrorBoundary plugin-id="demo">
          <Ok />
        </PluginErrorBoundary>`,
    });
    await settle(0);
    expect(bodyText()).toContain('healthy content');
  });

  it('renders a fallback card when the plugin throws, isolating the crash', async () => {
    mountHost({
      components: { Boom, PluginErrorBoundary },
      template: `
        <div data-testid="host-sibling">host still here</div>
        <PluginErrorBoundary plugin-id="demo" plugin-name="Demo Plugin">
          <Boom />
        </PluginErrorBoundary>`,
    });
    await settle(0);
    expect(bodyText()).toMatch(/Demo Plugin/);
    expect(bodyText()).toMatch(/渲染失败/);
    expect(bodyText()).toMatch(/plugin render exploded/);
    // 宿主里边界之外的内容不受影响。
    expect(query('[data-testid="host-sibling"]')?.textContent).toBe(
      'host still here',
    );
    expect(console.error).toHaveBeenCalledWith(
      '[plugins] 插件 demo 渲染出错:',
      expect.any(Error),
    );
  });

  it('tags the fallback with the plugin id for diagnostics', async () => {
    mountHost({
      components: { Boom, PluginErrorBoundary },
      template: `
        <PluginErrorBoundary plugin-id="broken-plugin">
          <Boom />
        </PluginErrorBoundary>`,
    });
    await settle(0);
    expect(query('[data-plugin-error="broken-plugin"]')).not.toBeNull();
    // 没给名字时回退显示插件 id。
    expect(bodyText()).toContain('插件「broken-plugin」渲染失败');
  });

  it('supports the inline variant', async () => {
    mountHost({
      components: { Boom, PluginErrorBoundary },
      template: `
        <PluginErrorBoundary plugin-id="demo" plugin-name="Demo" variant="inline">
          <Boom />
        </PluginErrorBoundary>`,
    });
    await settle(0);
    expect(bodyText()).toMatch(/加载失败/);
    expect(query('[data-plugin-error]')).toBeNull();
    expect(queryAll('button')).toHaveLength(0);
  });

  it('「重试」重新挂载插件内容；仍然出错则回到失败卡片', async () => {
    let attempts = 0;
    const Flaky = () => {
      attempts += 1;
      if (attempts === 1) throw new Error('first render failed');
      return h('div', { 'data-testid': 'child' }, 'recovered');
    };
    mountHost({
      components: { Flaky, PluginErrorBoundary },
      template: `
        <PluginErrorBoundary plugin-id="demo">
          <Flaky />
        </PluginErrorBoundary>`,
    });
    await settle(0);
    expect(bodyText()).toMatch(/first render failed/);

    queryAll('button')
      .find((el) => el.textContent?.trim() === '重试')
      ?.click();
    await settle(0);

    expect(query('[data-plugin-error]')).toBeNull();
    expect(query('[data-testid="child"]')?.textContent).toBe('recovered');
    expect(attempts).toBe(2);
  });

  it('事件回调里抛的错不会让边界翻到失败态（与 React 错误边界一致）', async () => {
    const errorHandler = vi.fn();
    const wrapper = mount(
      {
        components: { PluginErrorBoundary },
        setup: () => ({
          fail: () => {
            throw new Error('handler failed');
          },
        }),
        template: `
          <PluginErrorBoundary plugin-id="demo">
            <button data-testid="fail" @click="fail">fail</button>
          </PluginErrorBoundary>`,
      },
      { attachTo: document.body, global: { config: { errorHandler } } },
    );

    query('[data-testid="fail"]')?.click();
    await nextTick();

    expect(errorHandler).toHaveBeenCalledTimes(1);
    expect(query('[data-plugin-error]')).toBeNull();
    expect(query('[data-testid="fail"]')).not.toBeNull();
    wrapper.unmount();
  });
});
