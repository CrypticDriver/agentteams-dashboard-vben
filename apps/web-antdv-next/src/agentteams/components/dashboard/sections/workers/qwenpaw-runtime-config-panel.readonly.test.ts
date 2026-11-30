import { cleanup, must, queryAll } from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  asObject,
  bannerClass,
  boolOf,
  joinList,
  maskSensitive,
  valueOf,
} from './qwenpaw-runtime-config-panel';
import {
  banners,
  baseConfig,
  button,
  buttons,
  callsOf,
  changedBadge,
  click,
  CONFIG,
  CUSTOM_ONE,
  customMode,
  CUSTOMS,
  deferred,
  field,
  findBanner,
  findField,
  findText,
  hasText,
  installServer,
  intercept,
  json,
  openTab,
  optionValues,
  queryField,
  ready,
  render,
  selected,
  toggle,
  type,
} from './qwenpaw-runtime-config-panel.fixtures';

const READ_ONLY = '只读：运行配置需要 L1 写权限（团队 Leader / 策略限制）';
const L1_ONLY = 'L1-only 字段——需要 Controller 管理 token。';

const CONTROLS: Array<[tab: string, labels: string[]]> = [
  [
    'ReAct 智能体',
    ['最大输入长度', 'Shell 超时', 'Shell 可执行文件', '自动标题', '记忆后端'],
  ],
  [
    '智能体 Loop 设置',
    [
      '启用迭代限制',
      '迭代上限',
      '启用重复保护',
      '重复检测窗口',
      '相似度阈值',
      '重复规则 1 重复次数',
      '重复规则 1 动作',
      '重复规则 1 提示词',
      '移除重复规则 1',
      '启用完成质量检查',
      'Rubric 提示词',
      'Rubric 最大干预次数',
      'Goal 最大迭代',
      'Goal 词元预算',
      'Mission 最大迭代',
      'Mission 每个 Story 最大重试次数',
      'Mission 验证说明',
      'Mission 验证命令',
    ],
  ],
  ['LLM 自动重试', ['启用自动重试', '最大重试次数', '退避基数', '退避上限']],
  [
    'LLM 并发限流',
    ['LLM 并发上限', 'LLM QPM', '限速等待', '限速抖动', '槽位获取超时'],
  ],
  [
    '上下文管理',
    [
      '上下文后端',
      '词元估算除数',
      '压缩启用',
      '压缩阈值比例',
      '保留阈值比例',
      '工具结果裁剪',
      '近期保留条数',
      '旧消息上限',
      '近期消息上限',
      'offload 保留天数',
      '裁剪豁免扩展名',
      '裁剪豁免工具',
    ],
  ],
  [
    '长期记忆',
    [
      '长期记忆后端',
      '压缩时摘要',
      '收件箱推送',
      '自动记忆间隔',
      '启用 Dream 定时任务',
      'Dream cron 表达式',
    ],
  ],
];

function disabledOf(label: string): boolean {
  return field<HTMLButtonElement | HTMLInputElement>(label).disabled;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('qwenpaw-runtime-config-panel 纯函数', () => {
  it('asObject：只有普通对象原样返回，其余给空对象', () => {
    const value = { a: 1 };
    expect(asObject(value)).toBe(value);
    expect(asObject(null)).toEqual({});
    expect(asObject(undefined)).toEqual({});
    expect(asObject([1])).toEqual({});
    expect(asObject('x')).toEqual({});
    expect(asObject(0)).toEqual({});
  });

  it('maskSensitive：按键名遮蔽凭据（不分大小写），递归对象与数组，其他值原样', () => {
    expect(
      maskSensitive({
        password: 'p',
        db_pass: 'p',
        Secret: 's',
        access_token: 't',
        api_key: 'k',
        'api-key': 'k',
        apikey: 'k',
        credential_file: 'c',
        authorization: { nested: 1 },
        host: 'h',
        port: 5432,
        nested: {
          token: 't',
          list: [{ secret: 's', keep: true }, 'raw', null],
        },
      }),
    ).toEqual({
      password: '***',
      db_pass: '***',
      Secret: '***',
      access_token: '***',
      api_key: '***',
      'api-key': '***',
      apikey: '***',
      credential_file: '***',
      authorization: '***',
      host: 'h',
      port: 5432,
      nested: {
        token: '***',
        list: [{ secret: '***', keep: true }, 'raw', null],
      },
    });
    expect(maskSensitive(null)).toBeNull();
    expect(maskSensitive('token')).toBe('token');
    expect(maskSensitive(3)).toBe(3);
  });

  it('bannerClass：四种横幅各自的配色类', () => {
    expect(bannerClass('ok')).toBe(
      'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
    );
    expect(bannerClass('warn')).toBe(
      'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
    );
    expect(bannerClass('info')).toBe(
      'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200',
    );
    expect(bannerClass('err')).toBe(
      'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
    );
  });

  it('valueOf / boolOf / joinList：草稿优先，否则取配置值', () => {
    expect(valueOf({ a: '5' }, 'a', 1)).toBe('5');
    expect(valueOf({ a: '' }, 'a', 1)).toBe('');
    expect(valueOf({ a: false }, 'a', 1)).toBe('false');
    expect(valueOf({}, 'a', 1)).toBe('1');
    expect(valueOf({}, 'a', 0)).toBe('0');
    expect(valueOf({}, 'a', null)).toBe('');
    expect(valueOf({}, 'a', undefined)).toBe('');
    expect(boolOf({ a: true }, 'a', false)).toBe(true);
    expect(boolOf({ a: false }, 'a', true)).toBe(false);
    expect(boolOf({ a: 'true' }, 'a', false)).toBe(false);
    expect(boolOf({}, 'a', true)).toBe(true);
    expect(joinList(['.md', '.json'])).toBe('.md, .json');
    expect(joinList([])).toBe('');
    expect(joinList(undefined)).toBe('');
  });
});

describe('QwenPaw 运行配置：只读与禁用条件', () => {
  it('canWrite=false：只读提示，六个 tab 的全部控件禁用，保存禁用；限流与上下文页有 L1-only 提示', async () => {
    installServer();
    render({ canWrite: false });
    await ready();
    expect(hasText(READ_ONLY)).toBe(true);
    expect(must('p.border-blue-200').className).toBe(
      'rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200',
    );
    const noted: string[] = [];
    for (const [tab, labels] of CONTROLS) {
      await openTab(tab);
      expect(labels.filter((label) => !disabledOf(label))).toEqual([]);
      if (hasText(L1_ONLY)) noted.push(tab);
    }
    expect(noted).toEqual(['LLM 并发限流', '上下文管理']);
    await openTab('智能体 Loop 设置');
    expect(button('添加规则').disabled).toBe(true);
    await click(button('高级：编辑整块 JSON'));
    expect(disabledOf('loop JSON')).toBe(true);
    expect(button('保存改动').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(buttons('刷新').at(-1)?.disabled).toBe(false);
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
  });

  it('canWrite=false：开关点击不产生草稿，保存分支直接返回', async () => {
    installServer();
    render({ canWrite: false });
    await ready();
    await toggle('自动标题');
    expect(changedBadge()).toBe('');
    await click(button('保存改动'));
    expect(banners()).toEqual([]);
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
  });

  it('canWrite 默认 true：无只读提示与 L1-only 提示，全部控件可用', async () => {
    installServer();
    render();
    await ready();
    expect(hasText(READ_ONLY)).toBe(false);
    const noted: string[] = [];
    for (const [tab, labels] of CONTROLS) {
      await openTab(tab);
      expect(labels.filter((label) => disabledOf(label))).toEqual([]);
      if (hasText(L1_ONLY)) noted.push(tab);
    }
    expect(noted).toEqual([]);
    await openTab('智能体 Loop 设置');
    expect(button('添加规则').disabled).toBe(false);
    await click(button('高级：编辑整块 JSON'));
    expect(disabledOf('loop JSON')).toBe(false);
  });

  it('canWrite=false 时自定义 Loop 的模板创建 / JSON 新建 / 启停 / 删除 / 刷新不受限（同原版）', async () => {
    installServer({ customs: [customMode()] });
    render({ canWrite: false });
    await ready();
    await openTab('智能体 Loop 设置');
    await findField('启用自定义 Loop mode-a');
    expect(disabledOf('启用自定义 Loop mode-a')).toBe(false);
    expect(disabledOf('删除自定义 Loop mode-a')).toBe(false);
    expect(button('按模板创建自定义模式').disabled).toBe(false);
    expect(button('粘贴 JSON 新建').disabled).toBe(false);
    expect(buttons('刷新')[0]?.disabled).toBe(false);
    expect(disabledOf('模板 预算研究')).toBe(false);

    await click(button('按模板创建自定义模式'));
    expect(disabledOf('自定义 Loop 模式名')).toBe(false);
    await type('自定义 Loop 模式名', 'ro');
    await click(button('创建'));
    await findBanner('已按模板创建自定义模式');
    expect(callsOf('POST', CUSTOMS)).toHaveLength(1);

    await toggle('启用自定义 Loop mode-a');
    await findBanner('已更新');
    expect(callsOf('PUT', CUSTOM_ONE)).toHaveLength(1);
  });

  it('自动重试关闭时三项数值禁用；草稿里重新打开后恢复可编辑', async () => {
    const config = baseConfig();
    config.llm_retry_enabled = false;
    installServer({ config });
    render();
    await ready();
    await openTab('LLM 自动重试');
    const numeric = ['最大重试次数', '退避基数', '退避上限'];
    expect(disabledOf('启用自动重试')).toBe(false);
    expect(numeric.map((label) => disabledOf(label))).toEqual([
      true,
      true,
      true,
    ]);
    await toggle('启用自动重试');
    expect(numeric.map((label) => disabledOf(label))).toEqual([
      false,
      false,
      false,
    ]);
    await toggle('启用自动重试');
    expect(numeric.map((label) => disabledOf(label))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('保存与重置：无改动时禁用，有改动后可用；重置后再次禁用', async () => {
    installServer();
    render();
    await ready();
    expect(button('保存改动').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(button('刷新').disabled).toBe(false);
    await type('Shell 超时', '61');
    expect(button('保存改动').disabled).toBe(false);
    expect(button('重置').disabled).toBe(false);
    await click(button('重置'));
    expect(button('保存改动').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(field('Shell 超时').value).toBe('60');
  });

  it('非内置后端：记忆后端与上下文后端下拉各多一个当前值选项，且不重复内置项', async () => {
    const config = baseConfig();
    config.memory_manager_backend = 'mem0';
    config.context_manager_backend = 'heavy';
    installServer({ config });
    render();
    await ready();
    expect(selected('记忆后端')).toBe('mem0');
    expect(await optionValues('记忆后端')).toEqual([
      'remelight',
      'adbpg',
      'mem0',
    ]);
    await openTab('上下文管理');
    expect(selected('上下文后端')).toBe('heavy');
    expect(await optionValues('上下文后端')).toEqual(['light', 'heavy']);
    await openTab('长期记忆');
    expect(selected('长期记忆后端')).toBe('mem0');
    expect(await optionValues('长期记忆后端')).toEqual([
      'remelight',
      'adbpg',
      'mem0',
    ]);

    cleanup();
    installServer();
    render();
    await ready();
    expect(await optionValues('记忆后端')).toEqual(['remelight', 'adbpg']);
    await openTab('上下文管理');
    expect(selected('上下文后端')).toBe('light（滚动上下文）');
    expect(await optionValues('上下文后端')).toEqual(['light']);
  });

  it('后端未配置：下拉回退显示 remelight / light', async () => {
    const config = baseConfig();
    delete config.memory_manager_backend;
    delete config.context_manager_backend;
    installServer({ config });
    render();
    await ready();
    expect(selected('记忆后端')).toBe('remelight（轻量本地）');
    await openTab('上下文管理');
    expect(selected('上下文后端')).toBe('light（滚动上下文）');
  });
});

describe('QwenPaw 运行配置：加载态与读取失败', () => {
  it('首次加载：只显示"运行配置加载中…"；完成后出现六个 tab，默认选中 ReAct 智能体', async () => {
    installServer();
    const gate = deferred<undefined>();
    intercept('GET', CONFIG, () => gate.promise);
    render();
    const loading = await findText('运行配置加载中…');
    expect(loading.className).toBe(
      'flex items-center gap-2 py-3 text-xs text-muted-foreground',
    );
    expect(loading.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(queryAll('[role="tab"]')).toHaveLength(0);
    gate.resolve(undefined);
    await ready();
    expect(hasText('运行配置加载中…')).toBe(false);
    expect(
      queryAll('[role="tab"]').map((item) => item.textContent?.trim()),
    ).toEqual([
      'ReAct 智能体',
      '智能体 Loop 设置',
      'LLM 自动重试',
      'LLM 并发限流',
      '上下文管理',
      '长期记忆',
    ]);
    expect(must('[role="tab"][aria-selected="true"]').textContent?.trim()).toBe(
      'ReAct 智能体',
    );
    expect(must('[role="tablist"]').className).toContain(
      'h-auto w-full justify-start overflow-x-auto',
    );
  });

  it.each([
    [
      400,
      { error: 'runtime is openclaw' },
      '读取运行配置失败：该 Worker 不支持运行配置（仅 qwenpaw）：runtime is openclaw',
    ],
    [403, { error: 'x' }, '读取运行配置失败：无权限读取该 Worker 配置'],
    [
      404,
      { error: 'x' },
      '读取运行配置失败：运行配置不可用：Controller 未提供该端点，或当前账号无该 Worker 访问权',
    ],
    [
      503,
      { error: 'x' },
      '读取运行配置失败：当前部署模式不支持运行配置（需嵌入式模式）',
    ],
    [500, { error: 'boom' }, '读取运行配置失败：读取配置失败：boom'],
  ] as const)(
    '读取失败 %s：显示真实原因与重试，不渲染表单',
    async (status, body, text) => {
      installServer();
      intercept('GET', CONFIG, () => json(body, status));
      render();
      const line = await findText(text);
      expect(line.closest('div.flex')?.className).toBe(
        'flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
      );
      expect(button('重试').className).toContain('h-9 text-xs');
      expect(queryField('最大输入长度')).toBeNull();
      expect(queryAll('[role="tab"]')).toHaveLength(0);
      expect(callsOf('GET', CUSTOMS)).toHaveLength(0);
    },
  );

  it('读取时网络异常：显示网络错误；点重试重新读取并恢复表单', async () => {
    installServer();
    intercept('GET', CONFIG, () => {
      throw new TypeError('fetch failed');
    });
    render();
    await findText('读取运行配置失败：读取配置失败：网络请求失败，请检查连接');
    installServer();
    await click(button('重试'));
    await ready();
    expect(callsOf('GET', CONFIG)).toHaveLength(1);
    expect(hasText(/读取运行配置失败/)).toBe(false);
    expect(field('最大输入长度').value).toBe('131072');
  });

  it('读取成功后才请求 loop 模式目录与自定义模式（各一次）', async () => {
    installServer();
    render();
    await ready();
    await vi.waitFor(() => expect(callsOf('GET', CUSTOMS)).toHaveLength(1));
    expect(callsOf('GET', /\/workers\/w1\/loops\/$/)).toHaveLength(1);
    expect(callsOf('GET', CONFIG)[0]?.url).toBe(
      '/api/agentteams/workers/w1/runtime-config/',
    );
  });

  it('长期记忆页的配置 JSON：按钮文案切换，凭据打码', async () => {
    installServer();
    render();
    await ready();
    await openTab('长期记忆');
    expect(queryAll('pre')).toHaveLength(0);
    await click(button('查看配置 JSON'));
    const pre = must('pre');
    expect(pre.className).toBe(
      'mt-1.5 max-h-44 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-xs break-all whitespace-pre-wrap',
    );
    expect(JSON.parse(pre.textContent ?? '')).toEqual({
      reme_light_memory_config: {
        summarize_when_compact: true,
        inbox_push_enabled: false,
        auto_memory_interval: 60,
        dream_cron_enabled: false,
        dream_cron: '0 23 * * *',
        embedding_model_config: { api_key: '***' },
      },
      adbpg_memory_config: { password: '***' },
    });
    await click(button('隐藏配置 JSON'));
    expect(queryAll('pre')).toHaveLength(0);
  });
});
