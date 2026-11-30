import type { PanelField } from '@/lib/runtime-section-model';
import type { RuntimeSurface } from '@/lib/runtime-surface';

import type { VueWrapper } from '@vue/test-utils';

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
import { buildDraft } from '@/lib/runtime-surface';
import { afterEach, describe, expect, it } from 'vitest';

import { countHits, fieldsFor } from './runtime-config-panel';
import RuntimeConfigPanel from './runtime-config-panel.vue';

const surface: RuntimeSurface = {
  runtime: 'openclaw',
  faces: [
    {
      id: 'gateway',
      label: 'Gateway',
      fields: [
        {
          key: 'gateway.port',
          type: 'number',
          applies: 'restart',
          label: 'Gateway port',
        },
        {
          key: 'gateway.name',
          type: 'string',
          applies: 'hot',
          label: 'Gateway name',
          description: 'public alias',
        },
        {
          key: 'gateway.timeout',
          type: 'number',
          applies: 'hot',
          label: 'Gateway wait',
        },
      ],
    },
    {
      id: 'models',
      label: 'Models',
      fields: [
        {
          key: 'models.default',
          type: 'string',
          applies: 'hot',
          label: 'Default model',
          group: 'primary',
        },
        {
          key: 'models.fallback',
          type: 'string',
          applies: 'hot',
          label: 'Fallback model',
          group: 'backup',
        },
        {
          key: 'models.debug',
          type: 'boolean',
          applies: 'hot',
          label: 'Debug models',
          group: 'backup',
          advanced: true,
        },
        {
          key: 'models.providers.*.url',
          type: 'string',
          applies: 'hot',
          label: 'Provider URL',
          group: 'backup',
        },
      ],
    },
    {
      id: 'custom-face',
      label: 'Custom Face',
      fields: [
        { key: 'custom.flag', type: 'boolean', applies: 'hot', label: 'Flag' },
      ],
    },
    {
      id: 'nolabel',
      fields: [
        { key: 'nolabel.x', type: 'string', applies: 'hot', label: 'X value' },
      ],
    },
    {
      id: 'mcp',
      label: 'MCP',
      fields: [
        {
          key: 'mcp.enabled',
          type: 'boolean',
          applies: 'hot',
          label: 'MCP enabled',
        },
        {
          key: 'mcp.retry',
          type: 'number',
          applies: 'hot',
          label: 'MCP attempts',
        },
      ],
    },
    {
      id: 'tools',
      label: 'Tools',
      fields: [
        {
          key: 'tools.shell',
          type: 'boolean',
          applies: 'hot',
          label: 'Shell tool',
        },
      ],
    },
  ],
};

const values = {
  gateway: { port: 8080, name: 'edge', timeout: 30 },
  models: {
    default: 'gpt',
    fallback: 'mini',
    debug: false,
    providers: { a: { url: 'http://a' }, b: { url: 'http://b' } },
  },
  custom: { flag: true },
  nolabel: { x: 'x' },
  mcp: { enabled: false, retry: 3 },
  tools: { shell: true },
};

function render(props: Record<string, unknown> = {}): VueWrapper {
  const base = (props.surface as RuntimeSurface | undefined) ?? surface;
  const initialDraft = buildDraft(base, values);
  return mountBody(RuntimeConfigPanel, {
    surface: base,
    runtime: 'openclaw',
    draft: initialDraft,
    initialDraft,
    values,
    ...props,
  });
}

function tabNames(): string[] {
  return queryAll('[role="tab"]').map((item) => item.textContent?.trim() ?? '');
}

function tab(name: string): HTMLElement {
  const found = queryAll('[role="tab"]').find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到 tab：${name}`);
  return found;
}

function activeTab(): string {
  return (
    queryAll('[role="tab"][aria-selected="true"]')[0]?.textContent?.trim() ?? ''
  );
}

function has(label: string): boolean {
  return query(`[aria-label="${label}"]`) !== null;
}

function hitText(): string {
  return (
    queryAll('span')
      .map((item) => item.textContent?.trim() ?? '')
      .find((text) => text.endsWith('个命中')) ?? ''
  );
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function badgeTexts(): string[] {
  return queryAll('[data-slot="badge"]').map(
    (item) => item.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '',
  );
}

function panelField(key: string, patch: Partial<PanelField> = {}): PanelField {
  return { key, type: 'string', applies: 'hot', ...patch };
}

afterEach(() => {
  cleanup();
});

describe('runtime-config-panel 纯函数', () => {
  it('fieldsFor：高级字段默认隐藏，搜索匹配 key/标签/描述（不分大小写、去首尾空白）', () => {
    const fields = [
      panelField('a.port', { label: 'Port' }),
      panelField('a.retry', { label: 'Attempts' }),
      panelField('a.name', { description: 'Public Alias' }),
    ];
    const advanced = new Set(['a.retry']);
    expect(fieldsFor(fields, '', advanced, false).map((f) => f.key)).toEqual([
      'a.port',
      'a.name',
    ]);
    expect(fieldsFor(fields, '', advanced, true)).toHaveLength(3);
    expect(
      fieldsFor(fields, '  PORT ', advanced, true).map((f) => f.key),
    ).toEqual(['a.port']);
    expect(
      fieldsFor(fields, 'alias', advanced, true).map((f) => f.key),
    ).toEqual(['a.name']);
    expect(fieldsFor(fields, 'attempts', advanced, false)).toEqual([]);
    expect(fieldsFor(fields, 'a.', advanced, true).map((f) => f.key)).toEqual([
      'a.port',
      'a.retry',
      'a.name',
    ]);
  });

  it('countHits：有分组按分组计，否则按 tab 计（有子分组时只计子分组）', () => {
    const one = [panelField('a')];
    const two = [panelField('a'), panelField('b')];
    expect(
      countHits(
        [
          { id: 'g1', title: 'G1', fields: two },
          { id: 'g2', title: 'G2', fields: one },
        ],
        [{ key: 't', label: 'T', fields: two, subs: [] }],
      ),
    ).toBe(3);
    expect(
      countHits(
        [],
        [
          { key: 't1', label: 'T1', fields: two, subs: [] },
          {
            key: 't2',
            label: 'T2',
            fields: two,
            subs: [{ id: 's', label: 'S', fields: one }],
          },
        ],
      ),
    ).toBe(3);
    expect(countHits([], [])).toBe(0);
  });
});

describe('RuntimeConfigPanel 面板模式（每个 face 一个 tab）', () => {
  it('config 桶：只列归属 config 的 face，标签走中文字典→上游标签→id，默认选中第一个', () => {
    render();
    expect(tabNames()).toEqual(['网关', '模型', 'Custom Face', 'nolabel']);
    expect(activeTab()).toBe('网关');
    expect(must('[role="tablist"]').className).toContain(
      'h-auto w-full justify-start overflow-x-auto',
    );
    expect(tab('网关').className).toContain('shrink-0 px-3 text-xs');
    expect(has('Gateway port')).toBe(true);
    expect(has('Gateway name')).toBe(true);
    expect(has('Default model')).toBe(false);
    expect(has('MCP enabled')).toBe(false);
    expect(has('Shell tool')).toBe(false);
    expect(hitText()).toBe('7 个命中');
    expect(must('[role="tabpanel"]').className).toContain('space-y-2');
  });

  it('工具栏：搜索框、显示高级开关、重置按钮的文案与样式', () => {
    render();
    const search = must<HTMLInputElement>('[aria-label="搜索字段"]');
    expect(search.placeholder).toBe('搜索字段…');
    expect(search.className).toContain('h-9 pl-7 text-sm');
    const toggle = must('[aria-label="显示高级字段"]');
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.closest('label')?.textContent?.trim()).toBe('显示高级');
    expect(button('重置').className).toContain('h-9 text-xs');
    expect(button('重置').disabled).toBe(true);
    expect(badgeTexts().some((text) => text.startsWith('已改'))).toBe(false);
  });

  it('字段带 group：tab 内按分组渲染小标题与字段', async () => {
    render();
    userClick(tab('模型'));
    await settle(0);
    expect(activeTab()).toBe('模型');
    expect(
      queryAll('h4.pt-1.text-xs.text-muted-foreground').map((item) =>
        item.textContent?.trim(),
      ),
    ).toEqual(['primary', 'backup']);
    expect(has('Default model')).toBe(true);
    expect(has('Fallback model')).toBe(true);
    expect(has('Debug models')).toBe(false);
  });

  it('显示高级：打开后出现含 retry/timeout/limit 的 key 与 advanced 标记字段，命中数随之变化', async () => {
    render();
    expect(has('Gateway wait')).toBe(false);
    userClick(must('[aria-label="显示高级字段"]'));
    await settle(0);
    expect(
      must('[aria-label="显示高级字段"]').getAttribute('aria-checked'),
    ).toBe('true');
    expect(has('Gateway wait')).toBe(true);
    expect(hitText()).toBe('9 个命中');
    userClick(tab('模型'));
    await settle(0);
    expect(has('Debug models')).toBe(true);

    userClick(must('[aria-label="显示高级字段"]'));
    await settle(0);
    expect(has('Debug models')).toBe(false);
    expect(hitText()).toBe('7 个命中');
  });

  it('搜索：按 key/标签/描述过滤，无命中的 tab 与分组消失，tab 集合变化后回到第一个', async () => {
    render();
    userClick(tab('模型'));
    await settle(0);
    expect(activeTab()).toBe('模型');

    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'ALIAS');
    await settle(0);
    expect(tabNames()).toEqual(['网关']);
    expect(activeTab()).toBe('网关');
    expect(has('Gateway name')).toBe(true);
    expect(has('Gateway port')).toBe(false);
    expect(hitText()).toBe('1 个命中');

    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'fallback');
    await settle(0);
    expect(tabNames()).toEqual(['模型']);
    expect(queryAll('h4').map((item) => item.textContent?.trim())).toEqual([
      'backup',
    ]);
    expect(hitText()).toBe('1 个命中');

    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'models.');
    await settle(0);
    expect(hitText()).toBe('3 个命中');

    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), '');
    await settle(0);
    expect(tabNames()).toEqual(['网关', '模型', 'Custom Face', 'nolabel']);
    expect(activeTab()).toBe('网关');
  });

  it('搜索无任何命中：整块显示"该运行时没有这部分配置面"（同原版，搜索框随之消失）', async () => {
    render();
    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'zzz');
    await settle(0);
    const empty = must('p');
    expect(empty.textContent?.trim()).toBe('该运行时没有这部分配置面');
    expect(empty.className).toBe('p-3 text-xs text-muted-foreground');
    expect(query('[aria-label="搜索字段"]')).toBeNull();
  });

  it('字段改动回传 (key, value)；已改徽标计数；还原与重置回传基线值', async () => {
    const initialDraft = buildDraft(surface, values);
    const wrapper = render({
      draft: { ...initialDraft, 'gateway.port': 9090, 'gateway.name': 'x' },
      initialDraft,
    });
    expect(badgeTexts()).toContain('已改 2 项');
    expect(
      queryAll('[data-slot="badge"]').find((item) =>
        item.textContent?.includes('已改'),
      )?.className,
    ).toContain('border-amber-500/50 text-xs text-amber-700');

    const revert = must<HTMLButtonElement>('[aria-label="还原 Gateway port"]');
    expect(revert.textContent?.trim()).toBe('还原');
    expect(revert.className).toContain('h-8 shrink-0 px-2 text-xs');
    expect(revert.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(has('还原 Gateway name')).toBe(true);

    typeInto(must<HTMLInputElement>('[aria-label="Gateway name"]'), 'y');
    userClick(revert);
    userClick(button('重置'));
    await settle(0);
    expect(wrapper.emitted('change')).toEqual([
      ['gateway.name', 'y'],
      ['gateway.port', 8080],
      ['gateway.port', 8080],
      ['gateway.name', 'edge'],
    ]);
  });

  it('未改动的字段没有还原按钮；每行容器样式一致', () => {
    render();
    expect(queryAll('[aria-label^="还原 "]')).toHaveLength(0);
    const row = must('[aria-label="Gateway port"]').closest('div.flex');
    expect(row?.className).toBe(
      'flex items-start gap-2 border-b border-border/40 py-2 last:border-0',
    );
    expect(row?.firstElementChild?.className).toBe('min-w-0 flex-1');
  });

  it('通配 key：只读展示 values 里的全部实例值，没有控件与还原', async () => {
    render();
    userClick(tab('模型'));
    await settle(0);
    expect(has('Provider URL')).toBe(false);
    expect(queryAll('pre').map((item) => item.textContent)).toEqual([
      'http://a, http://b',
    ]);
    expect(badgeTexts()).toContain('复合结构，暂不支持编辑');
    expect(queryAll('[aria-label^="还原 "]')).toHaveLength(0);
  });

  it('通配 key 且未传 values：只读展示为空', async () => {
    render({ values: undefined });
    userClick(tab('模型'));
    await settle(0);
    expect(queryAll('pre').map((item) => item.textContent)).toEqual(['']);
  });

  it('errors：按 key 传给对应字段', () => {
    render({ errors: { 'gateway.port': '端口非法' } });
    expect(
      must('[aria-label="Gateway port"]').getAttribute('aria-invalid'),
    ).toBe('true');
    expect(
      queryAll('p.text-red-600').map((item) => item.textContent?.trim()),
    ).toEqual(['端口非法']);
    expect(
      must('[aria-label="Gateway name"]').getAttribute('aria-invalid'),
    ).toBeNull();
  });

  it('disabled：字段、还原、重置禁用；搜索与显示高级仍可用', async () => {
    const initialDraft = buildDraft(surface, values);
    const wrapper = render({
      draft: { ...initialDraft, 'gateway.port': 9090 },
      initialDraft,
      disabled: true,
    });
    expect(must<HTMLInputElement>('[aria-label="Gateway port"]').disabled).toBe(
      true,
    );
    expect(must<HTMLInputElement>('[aria-label="Gateway name"]').disabled).toBe(
      true,
    );
    expect(
      must<HTMLButtonElement>('[aria-label="还原 Gateway port"]').disabled,
    ).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(must<HTMLInputElement>('[aria-label="搜索字段"]').disabled).toBe(
      false,
    );
    expect(
      must<HTMLButtonElement>('[aria-label="显示高级字段"]').disabled,
    ).toBe(false);
    userClick(must('[aria-label="显示高级字段"]'));
    await settle(0);
    expect(must<HTMLInputElement>('[aria-label="Gateway wait"]').disabled).toBe(
      true,
    );
    expect(wrapper.emitted('change')).toBeUndefined();
  });
});

describe('RuntimeConfigPanel 能力桶模式（分组小节）', () => {
  it('非 config 桶：按 face 分小节显示标题与字段，不渲染 tab', () => {
    render({ bucket: 'mcp' });
    expect(queryAll('[role="tab"]')).toHaveLength(0);
    expect(
      queryAll('section.space-y-1 > h4').map((item) => item.textContent),
    ).toEqual(['MCP']);
    expect(must('section.space-y-1 > h4').className).toBe(
      'text-xs font-semibold',
    );
    expect(must('section').parentElement?.className).toBe('space-y-4');
    expect(has('MCP enabled')).toBe(true);
    expect(has('MCP attempts')).toBe(false);
    expect(has('Gateway port')).toBe(false);
    expect(hitText()).toBe('1 个命中');
  });

  it('非 config 桶：显示高级与搜索同样生效', async () => {
    render({ bucket: 'mcp' });
    userClick(must('[aria-label="显示高级字段"]'));
    await settle(0);
    expect(has('MCP attempts')).toBe(true);
    expect(hitText()).toBe('2 个命中');

    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'attempts');
    await settle(0);
    expect(has('MCP enabled')).toBe(false);
    expect(has('MCP attempts')).toBe(true);
    expect(hitText()).toBe('1 个命中');
  });

  it('非 config 桶：字段改动、还原同样回传', () => {
    const initialDraft = buildDraft(surface, values);
    const wrapper = render({
      bucket: 'tools',
      draft: { ...initialDraft, 'tools.shell': false },
      initialDraft,
    });
    expect(
      queryAll('section.space-y-1 > h4').map((item) => item.textContent),
    ).toEqual(['工具']);
    userClick(must('[aria-label="Shell tool"]'));
    userClick(must('[aria-label="还原 Shell tool"]'));
    expect(wrapper.emitted('change')).toEqual([
      ['tools.shell', true],
      ['tools.shell', true],
    ]);
  });

  it('该桶没有任何 face：显示"该运行时没有这部分配置面"', () => {
    render({ bucket: 'approval' });
    expect(must('p').textContent?.trim()).toBe('该运行时没有这部分配置面');
    expect(query('[aria-label="搜索字段"]')).toBeNull();
  });
});

describe('RuntimeConfigPanel 小节模式（QwenPaw 风格）', () => {
  const qwenpaw: RuntimeSurface = {
    runtime: 'qwenpaw',
    faces: [
      {
        id: 'all',
        fields: [
          {
            key: 'memory.size',
            type: 'number',
            applies: 'hot',
            label: 'Memory size',
            group: 'memory',
          },
          {
            key: 'agentLoop.maxIters',
            type: 'number',
            applies: 'hot',
            label: 'Max iters',
            group: 'agentLoop',
          },
          {
            key: 'reactAgent.name',
            type: 'string',
            applies: 'hot',
            label: 'Agent name',
            group: 'reactAgent',
          },
          {
            key: 'llmRetry.max',
            type: 'number',
            applies: 'hot',
            label: 'Retry max',
            group: 'llmRetry',
          },
          {
            key: 'zeta.custom',
            type: 'string',
            applies: 'hot',
            label: 'Zeta',
            group: 'zeta',
          },
          {
            key: 'mcp.enabled',
            type: 'boolean',
            applies: 'hot',
            label: 'MCP enabled',
            group: 'mcp',
          },
        ],
      },
    ],
  };

  it('runtime=qwenpaw：config 小节的子分组各成一个 tab，按既定顺序排列并用中文标签', () => {
    render({ surface: qwenpaw, runtime: 'qwenpaw' });
    expect(tabNames()).toEqual(['React Agent', 'Agent Loop', '记忆', 'zeta']);
    expect(activeTab()).toBe('React Agent');
    expect(has('Agent name')).toBe(true);
    expect(has('MCP enabled')).toBe(false);
    expect(queryAll('h4')).toHaveLength(0);
    expect(hitText()).toBe('4 个命中');
  });

  it('runtime=qwenpaw：显示高级后出现只含高级字段的 tab；搜索按字段过滤 tab', async () => {
    render({ surface: qwenpaw, runtime: 'qwenpaw' });
    userClick(must('[aria-label="显示高级字段"]'));
    await settle(0);
    expect(tabNames()).toEqual([
      'React Agent',
      'Agent Loop',
      'LLM 重试',
      '记忆',
      'zeta',
    ]);

    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'iters');
    await settle(0);
    expect(tabNames()).toEqual(['Agent Loop']);
    expect(has('Max iters')).toBe(true);
    expect(hitText()).toBe('1 个命中');
  });

  it('runtime=qwenpaw：搜索无命中或没有 config 小节时显示"暂无可配置字段"', async () => {
    render({ surface: qwenpaw, runtime: 'qwenpaw' });
    typeInto(must<HTMLInputElement>('[aria-label="搜索字段"]'), 'zzz');
    await settle(0);
    expect(must('p').textContent?.trim()).toBe('暂无可配置字段');
    expect(must('p').className).toBe('p-3 text-xs text-muted-foreground');

    cleanup();
    render({
      surface: {
        runtime: 'qwenpaw',
        faces: [
          {
            id: 'mcp',
            fields: [{ key: 'mcp.enabled', type: 'boolean', applies: 'hot' }],
          },
        ],
      },
      runtime: 'qwenpaw',
    });
    expect(must('p').textContent?.trim()).toBe('暂无可配置字段');
  });

  it('没有任何 face：按小节模式显示"暂无可配置字段"', () => {
    render({ surface: { runtime: 'openclaw', faces: [] } });
    expect(must('p').textContent?.trim()).toBe('暂无可配置字段');
  });

  it('未传 runtime 与 bucket：默认 runtime 为空串、bucket 为 config，按 face 分 tab 且标签用上游标签', () => {
    const initialDraft = buildDraft(surface, values);
    mountBody(RuntimeConfigPanel, {
      surface,
      draft: initialDraft,
      initialDraft,
    });
    expect(tabNames()).toEqual([
      'Gateway',
      'Models',
      'Custom Face',
      'nolabel',
      'MCP',
      'Tools',
    ]);
  });
});
