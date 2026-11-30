import type { AgentTeamsRuntime } from '@/core/runtime';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import {
  computed,
  defineComponent,
  h,
  KeepAlive,
  nextTick,
  ref,
  shallowRef,
  Transition,
} from 'vue';

import {
  cleanup,
  mountBody,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { pluginSectionId } from '@/lib/plugins/types';
import { useSearch } from '@/lib/search-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AgentTeamsDashboard from './agent-teams-dashboard.vue';

const mocks = vi.hoisted(() => ({
  focusSearch: vi.fn<() => void>(),
  runtime: { current: null as null | { value: unknown } },
  setActiveSection: vi.fn<(section: string) => void>(),
  standalone: { value: false },
}));

vi.mock('@/core/runtime', () => ({
  useRuntime: () => mocks.runtime.current,
}));

vi.mock('@/shell/mode', () => ({
  isStandaloneMode: () => mocks.standalone.value,
}));

vi.mock('./use-active-section', () => ({
  useActiveSection: () => ({ setActiveSection: mocks.setActiveSection }),
}));

/** 页面组件换成同步的空壳：显示 section 与收到的 props，并回显搜索词。 */
vi.mock('@/shell/section-registry', () => ({
  resolveSection: (section: string) => ({
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    component: defineComponent({
      inheritAttrs: false,
      setup(_, { attrs }) {
        const search = useSearch();
        return () =>
          h('div', {
            'data-props': JSON.stringify(attrs),
            'data-search': search.searchQuery.value,
            'data-testid': 'section',
            'data-value': section,
          });
      },
    }),
    props:
      section === 'chat' || section === 'my-teams'
        ? { view: section === 'my-teams' ? 'teams' : 'assistants' }
        : {},
  }),
}));

vi.mock('@/components/plugins/plugin-route-view.vue', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  default: defineComponent({
    props: { sectionId: { default: undefined, type: String } },
    render() {
      return h('div', {
        'data-section-id': this.sectionId,
        'data-testid': 'plugin-route-view',
      });
    },
  }),
}));

vi.mock('./header.vue', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  default: defineComponent({
    inheritAttrs: false,
    emits: ['navClick', 'openSettings', 'refreshAll', 'searchChange'],
    setup(_, { attrs, emit, expose }) {
      expose({ focusSearch: mocks.focusSearch });
      return () =>
        h('header', {
          'data-props': JSON.stringify(attrs),
          'data-testid': 'header',
          onClick: (event: MouseEvent) => {
            const action = (event.target as HTMLElement).dataset.action;
            if (action === 'nav') emit('navClick', 'tasks');
            if (action === 'refresh') emit('refreshAll');
            if (action === 'settings') emit('openSettings');
            if (action === 'search') emit('searchChange', 'alpha');
          },
        });
    },
  }),
}));

vi.mock('./footer.vue', () => ({
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  default: defineComponent({
    inheritAttrs: false,
    setup(_, { attrs }) {
      return () =>
        h('footer', {
          'data-props': JSON.stringify(attrs),
          'data-testid': 'footer',
        });
    },
  }),
}));

function stub(testid: string, emits: string[] = []) {
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      emits,
      setup(_, { emit }) {
        return () =>
          h('div', {
            'data-testid': testid,
            onClick: () => emits[0] && emit(emits[0]),
          });
      },
    }),
  };
}

vi.mock('./connection-banner.vue', () => stub('connection-banner'));
vi.mock('./pending-banner.vue', () => stub('pending-banner'));
vi.mock('./mobile-quick-bar.vue', () => stub('mobile-quick-bar', ['search']));
vi.mock('./settings-dialog.vue', () => stub('settings-dialog'));

const runtime = shallowRef<AgentTeamsRuntime | null>(null);
mocks.runtime.current = runtime;

interface RuntimeData {
  isLoading?: boolean;
  lastRefreshTime?: Date;
  mode?: 'embedded' | 'k8s' | null;
}

function fakeRuntime(data: RuntimeData = {}) {
  const refreshAll = vi.fn(async () => {});
  const searchQuery = ref('');
  const lastRefreshTime = ref(data.lastRefreshTime ?? new Date());
  const isLoading = ref(data.isLoading ?? false);
  const mode = ref(data.mode ?? null);
  const workers = ref<undefined | unknown[]>([{ name: 'w1' }, { name: 'w2' }]);
  const value = {
    conversationAccess: {
      joinedRooms: computed(() => []),
      refetch: async () => {},
      state: computed(() => 'joined'),
    },
    deployment: { isLoading, mode },
    humans: ref([]),
    isRefreshingAll: ref(false),
    lastRefreshTime,
    managers: ref([{ name: 'm1' }]),
    pendingTally: computed(() => ({ total: 0 })),
    refreshAll,
    search: {
      searchQuery,
      setSearchQuery: (next: string) => {
        searchQuery.value = next;
      },
    },
    teams: ref([{ name: 't1' }, { name: 't2' }, { name: 't3' }]),
    version: ref({ controller: 'v1.4.1' }),
    workers,
  };
  runtime.value = value as unknown as AgentTeamsRuntime;
  return { isLoading, lastRefreshTime, mode, refreshAll, searchQuery, workers };
}

function testid<T extends HTMLElement = HTMLElement>(id: string): null | T {
  return query<T>(`[data-testid="${id}"]`);
}

function propsOf(id: string): Record<string, unknown> {
  const el = testid(id);
  if (!el) throw new Error(`找不到 ${id}`);
  return JSON.parse(el.dataset.props ?? '{}') as Record<string, unknown>;
}

function root(): HTMLElement {
  const el = query('.at-root.at-page');
  if (!el) throw new Error('找不到外壳根节点');
  return el;
}

/** 面包屑各段文字（不含图标）。 */
function breadcrumb(): string[] {
  return queryAll('nav > span').map((span) => (span.textContent ?? '').trim());
}

async function mountShell(section: string): Promise<VueWrapper> {
  const wrapper = mountBody(AgentTeamsDashboard, { section });
  await nextTick();
  await nextTick();
  return wrapper;
}

function press(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  window.dispatchEvent(event);
  return event;
}

const initialStore = useAgentTeamsStore.getState();

beforeEach(() => {
  runtime.value = null;
  mocks.standalone.value = false;
  mocks.setActiveSection.mockReset();
  mocks.focusSearch.mockReset();
  useAgentTeamsStore.setState(
    {
      ...initialStore,
      connectionLatency: null,
      isConnected: true,
      sessionUser: 'alice',
      settingsOpen: false,
      taskBoardVisible: true,
      userLevel: 3,
    },
    true,
  );
  useExtensionStore.setState({ routes: [] });
  usePluginRegistry.setState({ ready: false });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AgentTeamsDashboard：结构', () => {
  it('普通页面：工具栏 → 两条横幅 → 面包屑 → 内容 → 页脚 → 设置弹窗', async () => {
    fakeRuntime();
    await mountShell('tasks');

    const el = root();
    expect(el.dataset.section).toBe('tasks');
    expect(testid('header')).not.toBeNull();
    expect(testid('connection-banner')).not.toBeNull();
    expect(testid('pending-banner')).not.toBeNull();
    expect(testid('footer')).not.toBeNull();
    expect(testid('settings-dialog')).not.toBeNull();

    expect(breadcrumb()).toEqual(['AgentTeams', '工作台', '任务看板']);
    const main = query('main');
    expect(main).not.toBeNull();
    expect(main?.querySelector('.at-section-enter')).not.toBeNull();
    expect(testid('section')?.dataset.value).toBe('tasks');
    expect(main?.contains(testid('section'))).toBe(true);

    // 顺序：工具栏、连接横幅、待办横幅在内容之前，页脚在内容之后。
    const order = queryAll(
      '[data-testid="header"], [data-testid="connection-banner"], [data-testid="pending-banner"], nav, main, [data-testid="footer"]',
    ).map((node) => node.dataset.testid ?? node.tagName.toLowerCase());
    expect(order).toEqual([
      'header',
      'connection-banner',
      'pending-banner',
      'nav',
      'main',
      'footer',
    ]);
  });

  it('面包屑：菜单名与页面名相同时不重复', async () => {
    fakeRuntime();
    await mountShell('resources');
    expect(breadcrumb()).toEqual(['AgentTeams', '成员与团队']);
  });

  it.each([
    ['chat', 'assistants'],
    ['my-teams', 'teams'],
  ])(
    '会话页面 %s：没有面包屑、没有滚动容器、没有页脚',
    async (section, view) => {
      fakeRuntime();
      await mountShell(section);

      expect(query('nav')).toBeNull();
      expect(query('main')).toBeNull();
      expect(testid('footer')).toBeNull();
      expect(testid('header')).not.toBeNull();
      expect(testid('connection-banner')).not.toBeNull();
      expect(testid('pending-banner')).not.toBeNull();
      const page = testid('section');
      expect(page?.dataset.value).toBe(section);
      expect(JSON.parse(page?.dataset.props ?? '{}')).toEqual({ view });
    },
  );

  it('等级不足的页面换成「成员与团队」并把 section 改过去', async () => {
    fakeRuntime();
    useAgentTeamsStore.setState({ userLevel: 2 });
    await mountShell('managers');

    expect(root().dataset.section).toBe('resources');
    expect(testid('section')?.dataset.value).toBe('resources');
    expect(mocks.setActiveSection).toHaveBeenCalledWith('resources');
  });

  it('插件页面：渲染 PluginRouteView，面包屑用插件路由标题', async () => {
    fakeRuntime();
    const section = pluginSectionId('demo', 'board');
    useExtensionStore.setState({
      routes: [
        {
          contribution: {
            // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
            component: defineComponent({ render: () => null }),
            id: 'board',
            title: '演示看板',
          },
          pluginId: 'demo',
          registeredAt: 1,
        },
      ],
    });
    usePluginRegistry.setState({ ready: true });
    await mountShell(section);

    expect(testid('plugin-route-view')?.dataset.sectionId).toBe(section);
    expect(testid('section')).toBeNull();
    expect(query('nav')?.textContent).toContain('演示看板');
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });

  it('插件路由标题拿不到时面包屑写「插件页面」', async () => {
    fakeRuntime();
    await mountShell(pluginSectionId('demo', 'board'));
    expect(query('nav')?.textContent).toContain('插件页面');
  });
});

describe('AgentTeamsDashboard：独立模式与宿主模式', () => {
  it('宿主模式：不渲染底部快捷栏，账号菜单留在工具栏，不显示打开导航按钮', async () => {
    fakeRuntime();
    await mountShell('tasks');

    expect(testid('mobile-quick-bar')).toBeNull();
    const header = propsOf('header');
    expect(header['show-user-menu']).toBe(true);
    expect(header['show-mobile-menu']).toBe(false);
    expect(
      testid('header')?.parentElement?.className.includes('pb-[calc('),
    ).toBe(false);
  });

  it('独立模式：渲染底部快捷栏并留出底部内边距，账号菜单交给 Vben 顶栏', async () => {
    mocks.standalone.value = true;
    fakeRuntime();
    await mountShell('tasks');

    expect(testid('mobile-quick-bar')).not.toBeNull();
    const header = propsOf('header');
    expect(header['show-user-menu']).toBe(false);
    expect(header['show-mobile-menu']).toBe(false);
    expect(
      testid('header')?.parentElement?.className.includes(
        'pb-[calc(3.5rem+env(safe-area-inset-bottom))]',
      ),
    ).toBe(true);
  });

  it('底部快捷栏的「搜索」聚焦工具栏搜索框', async () => {
    mocks.standalone.value = true;
    fakeRuntime();
    await mountShell('tasks');

    testid('mobile-quick-bar')?.click();
    expect(mocks.focusSearch).toHaveBeenCalledTimes(1);
  });
});

describe('AgentTeamsDashboard：工具栏数据与事件', () => {
  it('把运行时的计数、版本、部署模式传给工具栏', async () => {
    fakeRuntime({ mode: 'k8s' });
    await mountShell('tasks');

    const header = propsOf('header');
    expect(header['worker-count']).toBe(2);
    expect(header['team-count']).toBe(3);
    expect(header['manager-count']).toBe(1);
    expect(header['version-string']).toBe('v1.4.1');
    expect(header['is-connected']).toBe(true);
    expect(header['is-refreshing-all']).toBe(false);
    expect(header.mode).toBe('k8s');
  });

  it('运行时没在跑：计数为零、不抛错，刷新是空操作', async () => {
    await mountShell('tasks');

    const header = propsOf('header');
    expect(header['worker-count']).toBe(0);
    expect(header['team-count']).toBe(0);
    expect(header['manager-count']).toBe(0);
    testid('header')?.click();
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });

  function headerAction(action: string): void {
    const header = testid('header');
    if (!header) throw new Error('找不到工具栏');
    header.dataset.action = action;
    header.click();
  }

  it('navClick → setActiveSection；refreshAll → 运行时的 refreshAll；openSettings → store', async () => {
    const { refreshAll } = fakeRuntime();
    await mountShell('overview');

    headerAction('nav');
    expect(mocks.setActiveSection).toHaveBeenCalledWith('tasks');

    headerAction('refresh');
    expect(refreshAll).toHaveBeenCalledTimes(1);

    expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
    headerAction('settings');
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(true);
  });

  it('搜索词与运行时双向同步，并提供给页面', async () => {
    const { searchQuery } = fakeRuntime();
    searchQuery.value = 'carried';
    await mountShell('overview');

    // 进入页面时带上应用级的搜索词（切页不丢）。
    expect(propsOf('header')['search-query']).toBe('carried');
    expect(testid('section')?.dataset.search).toBe('carried');

    headerAction('search');
    await nextTick();
    expect(searchQuery.value).toBe('alpha');
    expect(propsOf('header')['search-query']).toBe('alpha');
    expect(testid('section')?.dataset.search).toBe('alpha');

    searchQuery.value = 'beta';
    await nextTick();
    expect(propsOf('header')['search-query']).toBe('beta');
  });
});

describe('AgentTeamsDashboard：页脚', () => {
  it.each([
    [null, '--', 'text-muted-foreground'],
    [42, '42ms', 'text-emerald-500'],
    [99, '99ms', 'text-emerald-500'],
    [100, '100ms', 'text-amber-500'],
    [299, '299ms', 'text-amber-500'],
    [300, '300ms', 'text-red-500'],
  ])('延迟 %s → 文案 %s、颜色 %s', async (latency, text, color) => {
    fakeRuntime();
    useAgentTeamsStore.setState({ connectionLatency: latency });
    await mountShell('tasks');

    const footer = propsOf('footer');
    expect(footer['latency-text']).toBe(text);
    expect(footer['latency-color']).toBe(color);
    expect(footer['connection-latency']).toBe(latency);
  });

  it('传给页脚连接状态、Controller 地址、重连间隔', async () => {
    fakeRuntime();
    useAgentTeamsStore.setState({
      controllerUrl: 'http://controller:8090',
      isConnected: false,
      reconnectInterval: 15,
    });
    await mountShell('tasks');

    const footer = propsOf('footer');
    expect(footer['is-connected']).toBe(false);
    expect(footer['controller-url']).toBe('http://controller:8090');
    expect(footer['reconnect-interval']).toBe(15);
    expect(footer['matrix-logged-in']).toBe(false);
    expect(footer['matrix-syncing']).toBe(false);
  });

  it.each([
    [0, '刚刚'],
    [4999, '刚刚'],
    [5000, '5秒前'],
    [59_999, '59秒前'],
    [60_000, '1分钟前'],
    [3_599_999, '59分钟前'],
  ])('上次刷新：%i 毫秒前 → %s', async (ago, text) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T08:00:00Z'));
    fakeRuntime({ lastRefreshTime: new Date(Date.now() - ago) });
    mountBody(AgentTeamsDashboard, { section: 'tasks' });
    await nextTick();
    expect(propsOf('footer')['last-refresh-text']).toBe(text);
  });

  it('上次刷新超过一小时写时分', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T08:00:00Z'));
    const at = new Date(Date.now() - 3_600_000);
    fakeRuntime({ lastRefreshTime: at });
    mountBody(AgentTeamsDashboard, { section: 'tasks' });
    await nextTick();
    expect(propsOf('footer')['last-refresh-text']).toBe(
      at.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    );
  });

  it('上次刷新的文案在外壳状态变化时重算（没有自己的定时器）', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const { workers } = fakeRuntime({ lastRefreshTime: new Date() });
    mountBody(AgentTeamsDashboard, { section: 'tasks' });
    await nextTick();
    expect(propsOf('footer')['last-refresh-text']).toBe('刚刚');

    // 时间过去但外壳没有任何状态变化：文案不动。
    vi.setSystemTime(new Date('2026-01-01T00:00:30Z'));
    await nextTick();
    expect(propsOf('footer')['last-refresh-text']).toBe('刚刚');

    // 外壳订阅的数据变了：重算。
    workers.value = [{ name: 'w3' }];
    await nextTick();
    await nextTick();
    expect(propsOf('footer')['last-refresh-text']).toBe('30秒前');
  });
});

describe('AgentTeamsDashboard：section 守卫', () => {
  it('部署模式还在加载时不判断', async () => {
    fakeRuntime({ isLoading: true });
    await mountShell('no-such-section');
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });

  it('运行时没在跑（模式未知）时不判断', async () => {
    await mountShell('no-such-section');
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });

  it('未知 section 回到总览', async () => {
    const { isLoading } = fakeRuntime({ isLoading: true });
    await mountShell('no-such-section');
    isLoading.value = false;
    await nextTick();
    expect(mocks.setActiveSection).toHaveBeenCalledWith('overview');
  });

  it('开关隐藏的页面仍可直接访问', async () => {
    fakeRuntime();
    useAgentTeamsStore.setState({ taskBoardVisible: false });
    await mountShell('tasks');
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
    expect(testid('section')?.dataset.value).toBe('tasks');
  });

  it('等级不足回到「成员与团队」', async () => {
    fakeRuntime();
    useAgentTeamsStore.setState({ userLevel: 1 });
    await mountShell('humans');
    expect(mocks.setActiveSection).toHaveBeenCalledWith('resources');
  });

  it('插件发现完成前不判断插件路由缺失；完成后缺失则回总览', async () => {
    fakeRuntime();
    await mountShell(pluginSectionId('demo', 'gone'));
    expect(mocks.setActiveSection).not.toHaveBeenCalled();

    usePluginRegistry.setState({ ready: true });
    await nextTick();
    expect(mocks.setActiveSection).toHaveBeenCalledWith('overview');
  });

  it('可见的 section 不触发回退', async () => {
    fakeRuntime();
    await mountShell('overview');
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });
});

describe('AgentTeamsDashboard：全局快捷键', () => {
  it.each([
    ['1', 'chat'],
    ['2', 'my-teams'],
    ['3', 'my-workbench'],
    ['4', 'models'],
  ])('Ctrl+%s → %s', async (key, section) => {
    fakeRuntime();
    await mountShell('overview');

    const event = press({ ctrlKey: true, key });
    expect(event.defaultPrevented).toBe(true);
    expect(mocks.setActiveSection).toHaveBeenCalledWith(section);
  });

  it('Cmd+1 同样生效；Ctrl+5 与不带修饰键的数字不处理', async () => {
    fakeRuntime();
    await mountShell('overview');

    press({ key: '1', metaKey: true });
    expect(mocks.setActiveSection).toHaveBeenCalledWith('chat');
    mocks.setActiveSection.mockClear();

    const five = press({ ctrlKey: true, key: '5' });
    expect(five.defaultPrevented).toBe(false);
    const plain = press({ key: '1' });
    expect(plain.defaultPrevented).toBe(false);
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });

  function navButtons(hiddenIndex = -1): HTMLButtonElement[] {
    const aside = document.createElement('aside');
    const buttons = ['chat', 'tasks', 'models'].map((id, index) => {
      const button = document.createElement('button');
      button.dataset.navSection = id;
      if (index === hiddenIndex) {
        const group = document.createElement('div');
        group.hidden = true;
        group.append(button);
        aside.append(group);
      } else {
        aside.append(button);
      }
      return button;
    });
    document.body.append(aside);
    return buttons;
  }

  it('焦点在导航项上：上下键移动焦点，到头不动', async () => {
    fakeRuntime();
    await mountShell('overview');
    const [first, second, third] = navButtons() as [
      HTMLButtonElement,
      HTMLButtonElement,
      HTMLButtonElement,
    ];

    first.focus();
    expect(press({ key: 'ArrowDown' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(second);
    press({ key: 'ArrowDown' });
    expect(document.activeElement).toBe(third);
    expect(press({ key: 'ArrowDown' }).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(third);

    press({ key: 'ArrowUp' });
    press({ key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
    expect(press({ key: 'ArrowUp' }).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(first);
  });

  it('上下键跳过收起分组里的导航项', async () => {
    fakeRuntime();
    await mountShell('overview');
    const [first, , third] = navButtons(1) as [
      HTMLButtonElement,
      HTMLButtonElement,
      HTMLButtonElement,
    ];

    first.focus();
    press({ key: 'ArrowDown' });
    expect(document.activeElement).toBe(third);
  });

  it('焦点在导航项上按 Enter 触发点击', async () => {
    fakeRuntime();
    await mountShell('overview');
    const [first] = navButtons() as [HTMLButtonElement];
    const onClick = vi.fn();
    first.addEventListener('click', onClick);

    first.focus();
    expect(press({ key: 'Enter' }).defaultPrevented).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('焦点不在导航项上时不处理方向键与 Enter', async () => {
    fakeRuntime();
    await mountShell('overview');
    expect(press({ key: 'ArrowDown' }).defaultPrevented).toBe(false);
    expect(press({ key: 'Enter' }).defaultPrevented).toBe(false);
  });

  it('卸载后不再响应快捷键', async () => {
    fakeRuntime();
    const wrapper = await mountShell('overview');
    wrapper.unmount();

    press({ ctrlKey: true, key: '1' });
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
  });
});

describe('AgentTeamsDashboard：根节点', () => {
  it('根是单个元素（宿主布局的路由过渡要求）', async () => {
    fakeRuntime();
    const wrapper = await mountShell('tasks');
    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(wrapper.element).toBe(root());
    // 设置弹窗与内容都在根元素之内，没有并列的兄弟根。
    expect(root().contains(testid('settings-dialog'))).toBe(true);
    expect(root().contains(testid('header'))).toBe(true);
  });

  it('放在 out-in 过渡里切页：旧外壳离场后新外壳渲染出来', async () => {
    // 宿主布局用 `<Transition mode="out-in">` 包路由页面。根是 Fragment 时离场
    // 不会回调 afterLeave，过渡停在「离场中」，新页面永远不渲染（内容区空白）。
    // （Vue Test Utils 缺省把 Transition 换成替身，这里要用真的。）
    fakeRuntime();
    const section = ref('tasks');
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
                h(AgentTeamsDashboard, {
                  key: section.value,
                  section: section.value,
                }),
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
      await nextTick();
      expect(root().dataset.section).toBe('tasks');

      section.value = 'models';
      await switched();
      expect(queryAll('.at-root.at-page')).toHaveLength(1);
      expect(root().dataset.section).toBe('models');
      expect(testid('section')?.dataset.value).toBe('models');

      section.value = 'chat';
      await switched();
      expect(queryAll('.at-root.at-page')).toHaveLength(1);
      expect(root().dataset.section).toBe('chat');
    } finally {
      wrapper.unmount();
    }
  });
});

describe('AgentTeamsDashboard：keep-alive 下只有当前显示的外壳生效', () => {
  it('失活的外壳不响应快捷键、不跑守卫、不渲染设置弹窗；激活后恢复', async () => {
    fakeRuntime();
    const shown = ref(true);
    mountBody(
      // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
      defineComponent({
        setup: () => () =>
          h(KeepAlive, null, {
            default: () =>
              shown.value
                ? h(AgentTeamsDashboard, { key: 'a', section: 'overview' })
                : h('div', { key: 'b' }),
          }),
      }),
    );
    await nextTick();
    expect(testid('settings-dialog')).not.toBeNull();

    shown.value = false;
    await nextTick();
    await nextTick();
    press({ ctrlKey: true, key: '2' });
    expect(mocks.setActiveSection).not.toHaveBeenCalled();
    expect(testid('settings-dialog')).toBeNull();

    // 失活期间等级降到看不了的程度也不跳转（没有显示的页面不该带动路由）。
    useAgentTeamsStore.setState({ userLevel: 0 });
    await nextTick();
    expect(mocks.setActiveSection).not.toHaveBeenCalled();

    shown.value = true;
    await nextTick();
    await nextTick();
    expect(testid('settings-dialog')).not.toBeNull();
    press({ ctrlKey: true, key: '2' });
    expect(mocks.setActiveSection).toHaveBeenCalledWith('my-teams');
  });
});
