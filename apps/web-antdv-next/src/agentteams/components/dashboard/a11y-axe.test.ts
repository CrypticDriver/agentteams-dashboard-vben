// Task 9.5 (A11Y): axe-core sweep over the workers / chat / settings key
// sections. We assert on critical / serious violations only — moderate
// issues (e.g. color-frugal contrast heuristics inside mocked-away data)
// stay out of scope here; the token-level contrast math has its own test.
//
// 迁移自 a11y-axe.test.tsx（7 条扫描 + 3 条按主题参数化的状态色对比度，共 10 条，
// 条数与断言不变，没有不迁的用例）。与原版写法的差别：
// - 替身清单与原版相同（四个资源 hooks、两个 store、模型候选、toast），形状按目标
//   约定：hooks 返回 ref / computed，store 支持带 selector 与不带 selector 两种
//   调用。原版 store 替身不看 selector、一律返回整个对象；这里按 selector 取值，
//   `userLevel` 因此是 undefined（原版是对象），两者与数字比较都恒为 false；
//   WorkerDrawer 会为此打一条 prop 类型告警，不影响扫描。
// - 原版 `<ThemeProvider>` 对应 `ensureThemeInstalled()`（同 theme-tab.test.ts）。
// - 扫描范围是挂载出来的容器元素（等价于 testing-library 的 `container`），传送到
//   body 的弹层不在其内——与原版一致。
// - 原版的 `expectNoCritical(container)` 把断言包在辅助函数里；这里辅助函数只返回
//   critical / serious 违规清单，`expect(…).toEqual([])` 写在用例里（lint 要求用例
//   自身有断言），判定条件不变，失败时同样列出规则 id 与节点 HTML。
// - 同原版：第 3 条装上的 fetch 替身（404）用例间不撤，后面 4 条沿用；资源 hooks
//   的返回值同样沿用前一条设的值。
// - 对比度用例：原版三套主题的状态色与 `--card` 都读自 `app/globals.css`。目标里
//   状态色在模块的 `styles/tokens.css`（`:root` / `.dark` / `.high-contrast`），
//   `--card` 的归属拆开了，取值来源与 `lib/theme/contrast.test.ts` 相同，都是仓库里
//   的真实值：亮色取宿主 `default.css` 的 `:root`，深色取宿主 `dark.css` 的
//   `.dark[data-theme='default']`，高对比度取 `tokens.css` 的
//   `.high-contrast .at-root`。
// - 原版从 `@/lib/theme/contrast.test` 导入 `contrastRatio`；目标的
//   `contrast.test.ts` 没有导出它，这里把同一套解析与计算照抄了一份。
import type { VueWrapper } from '@vue/test-utils';
import type { Component } from 'vue';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

import ChatSection from '@/components/dashboard/sections/chat/ChatSection.vue';
import MyWorkbenchSection from '@/components/dashboard/sections/my-workbench-section.vue';
import TasksSection from '@/components/dashboard/sections/tasks-section.vue';
import TopologyOverview from '@/components/dashboard/sections/teams/team-topology-overview.vue';
import WorkersSection from '@/components/dashboard/sections/workers-section.vue';
import ThemeTab from '@/components/dashboard/settings/theme-tab.vue';
import ReplayTimeline from '@/components/replay/replay-timeline.vue';
import {
  __resetThemeForTests,
  ensureThemeInstalled,
} from '@/components/theme/theme-provider';
import { cleanup, settle } from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { provideSearch } from '@/lib/search-context';
import { clearTheme } from '@/lib/theme/apply';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import axe from 'axe-core';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

interface QueryStub {
  data?: unknown;
  error?: unknown;
  isLoading?: boolean;
  refetch?: () => void;
}

const hooksMock = await vi.hoisted(async () => {
  const vue = await import('vue');
  const state = vue.shallowReactive({
    workers: {} as QueryStub,
    teams: {} as QueryStub,
    managers: {} as QueryStub,
    humans: {} as QueryStub,
  });
  type Key = keyof typeof state;
  const slot = (key: Key) => ({
    mockReturnValue(value: QueryStub) {
      state[key] = value;
    },
  });
  return {
    queryRefs: (key: Key) => ({
      data: vue.computed(() => state[key].data),
      isLoading: vue.computed(() => state[key].isLoading ?? false),
      isError: vue.computed(() => Boolean(state[key].error)),
      isRefetching: vue.computed(() => false),
      error: vue.computed(() => state[key].error ?? null),
      refetch: () => state[key].refetch?.(),
    }),
    useWorkers: slot('workers'),
    useTeams: slot('teams'),
    useManagers: slot('managers'),
    useHumans: slot('humans'),
  };
});

vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => hooksMock.queryRefs('workers'),
}));
vi.mock('@/hooks/use-agentteams-teams', () => ({
  useTeams: () => hooksMock.queryRefs('teams'),
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({
  useManagers: () => hooksMock.queryRefs('managers'),
}));
vi.mock('@/hooks/use-agentteams-humans', () => ({
  useHumans: () => hooksMock.queryRefs('humans'),
}));

vi.mock('@/lib/agentteams-store', async () => {
  const { computed } = await import('vue');
  const state = { isConnected: true };
  return {
    useAgentTeamsStore: (selector?: (_s: unknown) => unknown) =>
      computed(() => (selector ? selector(state) : state)),
  };
});

vi.mock('@/lib/matrix-store', async () => {
  const { computed } = await import('vue');
  const state = { isLoggedIn: true, userId: '@user:test' };
  return {
    useMatrixStore: (selector?: (_s: unknown) => unknown) =>
      computed(() => (selector ? selector(state) : state)),
  };
});

vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  return {
    useModelSelection: () => ({
      options: ref([]),
      providers: ref([]),
      aiRoutes: ref([]),
      isLoading: ref(false),
      sessionIssue: ref(null),
    }),
  };
});

vi.mock('@/core/toast', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

const wrappers: VueWrapper[] = [];

async function render(
  component: Component,
  props?: Record<string, unknown>,
): Promise<HTMLElement> {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchInterval: false } },
  });
  const Host = defineComponent({
    setup() {
      provideSearch();
      return () =>
        h('div', [
          h(TooltipProvider, null, { default: () => h(component, props) }),
        ]);
    },
  });
  const wrapper = mount(Host, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  await settle();
  return wrapper.element as HTMLElement;
}

const WORKER = {
  name: 'w-1',
  displayName: 'w-1',
  phase: 'Running',
  state: 'running',
  containerManaged: false,
  model: 'default',
  runtime: 'qwenpaw',
  image: 'img',
  containerState: 'running',
  matrixUserID: '@w-1:test',
  roomID: '!room:test',
  message: '',
  team: 'alpha',
  role: 'worker',
} as Record<string, unknown>;

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  __resetThemeForTests();
  clearTheme();
  vi.clearAllMocks();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** critical / serious 违规，每条格式化成「[impact] id: help (n node(s))」+ 节点 HTML。 */
async function blockingViolations(container: HTMLElement): Promise<string[]> {
  const results = await axe.run(container, { resultTypes: ['violations'] });
  return results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map(
      (v) =>
        `[${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))\n${v.nodes
          .map((n) => `  ${n.html.slice(0, 200)}`)
          .join('\n')}`,
    );
}

describe('axe-core critical sweep (task 9.5)', () => {
  it('workers section has no critical/serious violations', async () => {
    hooksMock.useWorkers.mockReturnValue({
      data: [WORKER],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    hooksMock.useTeams.mockReturnValue({ data: [], isLoading: false });
    hooksMock.useManagers.mockReturnValue({ data: [], isLoading: false });
    hooksMock.useHumans.mockReturnValue({ data: [], isLoading: false });
    const container = await render(WorkersSection);
    expect(await blockingViolations(container)).toEqual([]);
  });

  it('chat section has no critical/serious violations', async () => {
    hooksMock.useWorkers.mockReturnValue({
      data: [WORKER],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    hooksMock.useTeams.mockReturnValue({ data: [], isLoading: false });
    hooksMock.useManagers.mockReturnValue({ data: [], isLoading: false });
    hooksMock.useHumans.mockReturnValue({ data: [], isLoading: false });
    const container = await render(ChatSection);
    expect(await blockingViolations(container)).toEqual([]);
  });

  it('settings theme tab has no critical/serious violations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    ensureThemeInstalled();
    const container = await render(ThemeTab);
    expect(await blockingViolations(container)).toEqual([]);
  });

  it('tasks section has no critical/serious violations (A-6)', async () => {
    const container = await render(TasksSection);
    expect(await blockingViolations(container)).toEqual([]);
  });

  it('my-workbench section has no critical/serious violations (A-6)', async () => {
    const container = await render(MyWorkbenchSection);
    expect(await blockingViolations(container)).toEqual([]);
  });

  it('replay timeline has no critical/serious violations (A-6)', async () => {
    const sampleEvent = {
      event_id: '$e1',
      type: 'm.room.message',
      sender: '@architect:local',
      origin_server_ts: 1_730_000_000_000,
      content: { msgtype: 'm.text', body: '回放时间线可访问性核验' },
    };
    const container = await render(ReplayTimeline, { events: [sampleEvent] });
    expect(await blockingViolations(container)).toEqual([]);
  });

  it('topology overview has no critical/serious violations (A-6)', async () => {
    const container = await render(TopologyOverview);
    expect(await blockingViolations(container)).toEqual([]);
  });
});

// ── 对比度计算（照抄自 lib/theme/contrast.test.ts，那边没有导出） ───────────────

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STYLES = path.resolve(HERE, '../../styles');
const HOST_TOKENS = path.resolve(
  HERE,
  '../../../../../../packages/@core/base/design/src/design-tokens',
);

function readCss(file: string): string {
  return fs.readFileSync(file, 'utf8').replaceAll(/\/\*[\s\S]*?\*\//g, '');
}

type Vars = Record<string, string>;
type Rgb = [number, number, number];

/** 选择器列表里含 `selector` 的第一条规则的自定义属性。 */
function getSectionVars(css: string, selector: string): Vars {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // 选择器前面可能粘着上一条 `@import …;`。
    const prelude = (match[1] ?? '').split(';').at(-1) ?? '';
    if (
      !prelude
        .split(',')
        .map((candidate) => candidate.trim())
        .includes(selector)
    ) {
      continue;
    }
    const vars: Vars = {};
    for (const declaration of (match[2] ?? '').matchAll(
      /(--[\w-]+)\s*:\s*([^;]+);/g,
    )) {
      const name = declaration[1];
      const value = declaration[2];
      if (name !== undefined && value !== undefined) {
        vars[name] = value.trim().replaceAll(/\s+/g, ' ');
      }
    }
    return vars;
  }
  throw new Error(`section ${selector} not found`);
}

function oklchToLinearSrgb(L: number, C: number, Hd: number): Rgb {
  const hr = (Hd * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function linearToSrgb(c: number): number {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

function hslToSrgb(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function num(text: string | undefined): number {
  if (text === undefined) throw new Error('missing number');
  return Number.parseFloat(text);
}

/** 十六进制、`oklch(L C H)`（亮度可带 %，色相可带 deg）、宿主的 HSL 三元组。 */
function parseColor(raw: string): Rgb {
  const v = raw.trim();
  if (v.startsWith('#')) {
    const hex = v.slice(1);
    const full =
      hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex.slice(0, 6);
    return [
      Number.parseInt(full.slice(0, 2), 16) / 255,
      Number.parseInt(full.slice(2, 4), 16) / 255,
      Number.parseInt(full.slice(4, 6), 16) / 255,
    ];
  }
  const oklch = v.match(
    /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)$/,
  );
  if (oklch) {
    const lightness = num(oklch[1]) / (oklch[2] === '%' ? 100 : 1);
    const [r, g, b] = oklchToLinearSrgb(
      lightness,
      num(oklch[3]),
      num(oklch[4]),
    );
    return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
  }
  const hsl = v.match(/^([\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%$/);
  if (hsl) return hslToSrgb(num(hsl[1]), num(hsl[2]) / 100, num(hsl[3]) / 100);
  throw new Error(`unsupported color: ${v}`);
}

function luminance(rgb: Rgb): number {
  const linear = (c: number): number =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = rgb;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(fgRaw: string, bgRaw: string): number {
  const l1 = luminance(parseColor(fgRaw));
  const l2 = luminance(parseColor(bgRaw));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('A-6 语义状态色对比度显式断言 (三套主题 ≥4.5:1)', () => {
  const tokensCss = readCss(path.join(STYLES, 'tokens.css'));

  /** 各主题的 `--card` 在目标里的出处（文件 + 选择器），见文件头说明。 */
  const CARD_SOURCES = {
    ':root': { file: path.join(HOST_TOKENS, 'default.css'), selector: ':root' },
    '.dark': {
      file: path.join(HOST_TOKENS, 'dark.css'),
      selector: ".dark[data-theme='default']",
    },
    '.high-contrast': {
      file: path.join(STYLES, 'tokens.css'),
      selector: '.high-contrast .at-root',
    },
  };

  const STATUS_TOKENS = [
    '--status-running',
    '--status-waiting',
    '--status-blocked',
    '--status-done',
    '--status-failed',
    '--status-info',
  ];

  it.each([
    ['light', ':root', 4.5],
    ['dark', '.dark', 4.5],
    ['high-contrast', '.high-contrast', 7],
  ] as const)(
    '%s 主题下 6 个状态 token 与 --card 对比度达标',
    (_, selector, minRatio) => {
      const vars = getSectionVars(tokensCss, selector);
      const cardSource = CARD_SOURCES[selector];
      const card = getSectionVars(
        readCss(cardSource.file),
        cardSource.selector,
      )['--card'];
      if (!card) {
        throw new Error(`${cardSource.selector} 缺少 --card`);
      }
      for (const token of STATUS_TOKENS) {
        const value = vars[token];
        if (value === undefined) {
          throw new Error(`${selector} 缺少状态色 ${token}`);
        }
        const ratio = contrastRatio(value, card);
        expect(
          ratio,
          `${token} on --card in ${selector} ratio ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(minRatio);
      }
    },
  );
});
