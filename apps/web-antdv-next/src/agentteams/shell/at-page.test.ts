import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref, Teleport, Transition } from 'vue';

import {
  cleanup,
  mountBody,
  query,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AtPage from './at-page.vue';

const mocks = vi.hoisted(() => ({
  acquireRuntime: vi.fn<() => () => void>(),
  ensureThemeInstalled: vi.fn<() => void>(),
  ready: { value: false } as { value: boolean },
  release: vi.fn<() => void>(),
}));

vi.mock('@/core/runtime', () => ({
  acquireRuntime: mocks.acquireRuntime,
}));

vi.mock('@/components/theme/theme-provider', () => ({
  ensureThemeInstalled: mocks.ensureThemeInstalled,
}));

vi.mock('./entry-gate', () => ({
  useEntryGate: () => ({ ready: mocks.ready }),
}));

// 与真的一样：根是传送到 body 的 Teleport。
vi.mock('./entry-gate-view.vue', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  default: defineComponent({
    render: () =>
      h(Teleport, { to: 'body' }, [h('div', { 'data-testid': 'gate-view' })]),
  }),
}));

vi.mock('@/components/dashboard/agent-teams-dashboard.vue', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  default: defineComponent({
    props: { section: { required: true, type: String } },
    render() {
      return h('div', {
        'data-section': this.section,
        'data-testid': 'dashboard',
      });
    },
  }),
}));

// 回放页替身：点按钮 = 取回放包被拒（真页面在 401 时发 `unauthorized`）。
vi.mock('./section-registry', () => {
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  const replayPage = defineComponent({
    emits: ['unauthorized'],
    render() {
      return h('button', {
        'data-testid': 'replay-page',
        onClick: () => this.$emit('unauthorized'),
      });
    },
  });
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  const tracingDemoPage = defineComponent({
    render: () => h('main', { 'data-testid': 'tracing-demo-page' }),
  });
  return {
    isBareSection: (section: string) =>
      section === 'replay' || section === 'tracing-demo',
    REPLAY_SECTION: 'replay',
    resolveSection: (section: string) => ({
      component: section === 'replay' ? replayPage : tracingDemoPage,
      props: {},
    }),
  };
});

beforeEach(() => {
  mocks.ready = ref(false);
  mocks.acquireRuntime.mockReset();
  mocks.release.mockReset();
  mocks.acquireRuntime.mockImplementation(() => mocks.release);
  mocks.ensureThemeInstalled.mockReset();
});

afterEach(cleanup);

describe('AtPage（页面外壳入口）', () => {
  it('挂载时安装主题', () => {
    mountBody(AtPage, { section: 'overview' });
    expect(mocks.ensureThemeInstalled).toHaveBeenCalledTimes(1);
  });

  it('鉴权门未放行：只渲染门的界面，不渲染页面、不占用运行时', () => {
    mountBody(AtPage, { section: 'overview' });

    expect(query('[data-testid="gate-view"]')).not.toBeNull();
    expect(query('[data-testid="dashboard"]')).toBeNull();
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();
  });

  it('鉴权门放行：渲染外壳并占用运行时，卸载时释放', () => {
    mocks.ready.value = true;
    const wrapper = mountBody(AtPage, { section: 'tasks' });

    expect(query('[data-testid="gate-view"]')).toBeNull();
    expect(query('[data-testid="dashboard"]')?.dataset.section).toBe('tasks');
    expect(mocks.acquireRuntime).toHaveBeenCalledTimes(1);
    expect(mocks.release).not.toHaveBeenCalled();

    wrapper.unmount();
    expect(mocks.release).toHaveBeenCalledTimes(1);
  });

  it('门从未放行变为放行时才占用运行时；变回未放行时释放', async () => {
    mountBody(AtPage, { section: 'overview' });
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();

    mocks.ready.value = true;
    await nextTick();
    expect(mocks.acquireRuntime).toHaveBeenCalledTimes(1);
    expect(query('[data-testid="dashboard"]')).not.toBeNull();
    expect(query('[data-testid="gate-view"]')).toBeNull();

    mocks.ready.value = false;
    await nextTick();
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(query('[data-testid="dashboard"]')).toBeNull();
    expect(query('[data-testid="gate-view"]')).not.toBeNull();
  });

  it('切换 section 不重复占用运行时', async () => {
    mocks.ready.value = true;
    const wrapper = mountBody(AtPage, { section: 'overview' });
    await wrapper.setProps({ section: 'tasks' });

    expect(mocks.acquireRuntime).toHaveBeenCalledTimes(1);
    expect(mocks.release).not.toHaveBeenCalled();
    expect(query('[data-testid="dashboard"]')?.dataset.section).toBe('tasks');
  });

  it('未放行时卸载不调用释放', () => {
    const wrapper = mountBody(AtPage, { section: 'overview' });
    wrapper.unmount();
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it('回放页：不等鉴权门（原版没登录就能看），不套外壳、不占用运行时', async () => {
    mountBody(AtPage, { section: 'replay' });
    await flushPromises();

    expect(query('[data-testid="gate-view"]')).toBeNull();
    expect(query('[data-testid="dashboard"]')).toBeNull();
    const root = query('[data-section="replay"]');
    expect(root).not.toBeNull();
    expect(root?.classList.contains('at-root')).toBe(true);
    expect(root?.classList.contains('at-page')).toBe(true);
    expect(query('[data-testid="replay-page"]')).not.toBeNull();
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();

    mocks.ready.value = true;
    await nextTick();
    expect(query('[data-testid="replay-page"]')).not.toBeNull();
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();
  });

  it('回放页：取回放包被拒 → 显示门；登录放行后回到回放', async () => {
    mountBody(AtPage, { section: 'replay' });
    await flushPromises();
    query('[data-testid="replay-page"]')?.click();
    await nextTick();

    expect(query('[data-testid="gate-view"]')).not.toBeNull();
    expect(query('[data-section="replay"]')).toBeNull();
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();

    mocks.ready.value = true;
    await flushPromises();
    expect(query('[data-testid="gate-view"]')).toBeNull();
    expect(query('[data-testid="replay-page"]')).not.toBeNull();
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();
  });

  it('链路追踪演示页：照常过鉴权门；放行后不套外壳、不占用运行时', async () => {
    mountBody(AtPage, { section: 'tracing-demo' });
    await flushPromises();

    expect(query('[data-testid="gate-view"]')).not.toBeNull();
    expect(query('[data-testid="tracing-demo-page"]')).toBeNull();

    mocks.ready.value = true;
    await flushPromises();
    expect(query('[data-testid="gate-view"]')).toBeNull();
    expect(query('[data-testid="dashboard"]')).toBeNull();
    const root = query('[data-section="tracing-demo"]');
    expect(root?.classList.contains('at-root')).toBe(true);
    expect(root?.querySelector('[data-testid="tracing-demo-page"]')).not.toBe(
      null,
    );
    expect(mocks.acquireRuntime).not.toHaveBeenCalled();
  });

  it('已登录时回放包仍被拒：不显示门（页面自己显示提示）', async () => {
    mocks.ready.value = true;
    mountBody(AtPage, { section: 'replay' });
    await flushPromises();
    query('[data-testid="replay-page"]')?.click();
    await nextTick();

    expect(query('[data-testid="gate-view"]')).toBeNull();
    expect(query('[data-testid="replay-page"]')).not.toBeNull();
  });
});

describe('AtPage：根节点（宿主布局的路由过渡要求根是单个元素）', () => {
  it('未放行、回放页、外壳三种状态的根都是元素', async () => {
    const gate = mountBody(AtPage, { section: 'overview' });
    expect(gate.element).toBeInstanceOf(HTMLElement);
    expect(gate.element.classList.contains('at-page-gate')).toBe(true);
    // 门的界面传送到 body，不在根元素里。
    expect(gate.element.querySelector('[data-testid="gate-view"]')).toBeNull();
    expect(query('[data-testid="gate-view"]')).not.toBeNull();

    mocks.ready.value = true;
    await nextTick();
    expect(gate.element).toBeInstanceOf(HTMLElement);
    expect((gate.element as HTMLElement).dataset.testid).toBe('dashboard');

    const replay = mountBody(AtPage, { section: 'replay' });
    expect(replay.element).toBeInstanceOf(HTMLElement);
    expect((replay.element as HTMLElement).dataset.section).toBe('replay');
  });

  it('门还没放行时在 out-in 过渡里切页：不抛错，下一页渲染出来', async () => {
    // Vue Test Utils 缺省把 Transition 换成替身，这里要用真的。
    const section = ref('overview');
    const wrapper = mount(
      // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
      defineComponent({
        setup: () => () =>
          h(
            Transition,
            {
              css: false,
              mode: 'out-in',
              // 离场动画异步结束（真实浏览器里是等 CSS 过渡跑完）。
              onLeave: (_el: Element, done: () => void) => {
                setTimeout(done, 0);
              },
            },
            {
              default: () =>
                section.value === 'other'
                  ? h('div', { 'data-testid': 'other-page', key: 'other' })
                  : h(AtPage, { key: section.value, section: section.value }),
            },
          ),
      }),
      { attachTo: document.body, global: { stubs: { transition: false } } },
    );
    const switched = async () => {
      await nextTick();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await nextTick();
      await nextTick();
    };
    try {
      await nextTick();
      expect(query('[data-testid="gate-view"]')).not.toBeNull();

      section.value = 'other';
      await switched();
      expect(query('[data-testid="other-page"]')).not.toBeNull();
      expect(query('[data-testid="gate-view"]')).toBeNull();

      // 放行后的外壳之间来回切。
      mocks.ready.value = true;
      section.value = 'tasks';
      await switched();
      expect(query('[data-testid="dashboard"]')?.dataset.section).toBe('tasks');
      section.value = 'models';
      await switched();
      expect(query('[data-testid="dashboard"]')?.dataset.section).toBe(
        'models',
      );
    } finally {
      wrapper.unmount();
    }
  });
});
