import type { WorkerLoopCustomMode } from '@/lib/qwenpaw-loops';
import type { Rc } from '@/lib/qwenpaw-runtime-config-model';

import {
  cleanup,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  banners,
  baseConfig,
  button,
  buttons,
  callsOf,
  changedBadge,
  checked,
  click,
  CONFIG,
  CUSTOM_ONE,
  customMode,
  CUSTOMS,
  deferred,
  field,
  findBanner,
  findField,
  hasText,
  installServer,
  intercept,
  invalidLine,
  json,
  lastCall,
  LOOPS,
  openTab,
  pick,
  queryField,
  ready,
  render,
  save,
  selected,
  toggle,
  type,
} from './qwenpaw-runtime-config-panel.fixtures';

const SAVED_LOOP = '已保存——loop 配置变更将通知团队 Leader；重启后生效';

function putBody(): Rc {
  return lastCall('PUT', CONFIG).body as Rc;
}

async function openLoop(props: Record<string, unknown> = {}) {
  const wrapper = render(props);
  await ready();
  await openTab('智能体 Loop 设置');
  await findField('迭代上限');
  return wrapper;
}

function templateButton(label: string): HTMLButtonElement {
  return field<HTMLButtonElement>(`模板 ${label}`);
}

function gateBoxes(): Array<{ checked: boolean; text: string }> {
  return queryAll<HTMLInputElement>('input[type="checkbox"]').map((box) => ({
    checked: box.checked,
    text:
      box.closest('label')?.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '',
  }));
}

async function setGate(text: string, value: boolean) {
  const box = queryAll<HTMLInputElement>('input[type="checkbox"]').find(
    (item) => item.closest('label')?.textContent?.includes(text),
  );
  if (!box) throw new Error(`找不到 gate 复选框：${text}`);
  box.checked = value;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  await Promise.resolve();
}

function customRows(): string[] {
  return queryAll('[aria-label^="启用自定义 Loop "]').map((item) =>
    [...(item.parentElement?.children ?? [])]
      .map((child) => child.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '')
      .filter(Boolean)
      .join(' '),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('QwenPaw Loop 设置：gate 管道保存后实际生效', () => {
  it('各 gate 改动合并进完整 loop 对象发送；未改迭代上限时不带 max_iters；保存后回显', async () => {
    installServer();
    const wrapper = await openLoop();
    await toggle('启用迭代限制');
    await toggle('启用重复保护');
    await type('重复检测窗口', '5');
    await type('相似度阈值', '0.9');
    await toggle('启用完成质量检查');
    await type('Rubric 提示词', 'be strict');
    await type('Rubric 最大干预次数', '4');
    await type('Goal 最大迭代', '60');
    await type('Goal 词元预算', '200000');
    await type('Mission 最大迭代', '25');
    await type('Mission 每个 Story 最大重试次数', '0');
    await type('Mission 验证说明', 'run tests');
    await type('Mission 验证命令', 'make test');
    expect(changedBadge()).toBe('已改 1 项');

    await save();
    expect(await findBanner(SAVED_LOOP)).toEqual({
      kind: 'ok',
      text: SAVED_LOOP,
    });
    expect(putBody()).toEqual({
      loop: {
        iteration: { enabled: false, max_iterations: 40 },
        doom_loop: {
          enabled: true,
          window_size: 5,
          similarity_threshold: 0.9,
          stages: [
            { after: 3, action: 'modify_prompt', prompt: 'change strategy' },
          ],
        },
        rubric: { enabled: true, prompt: 'be strict', max_interventions: 4 },
        goal: { max_iterations: 60, max_tokens: 200_000 },
        mission: {
          max_iterations: 25,
          max_retries_per_story: 0,
          default_verification_instructions: 'run tests',
          default_verify_command: 'make test',
        },
      },
    });
    expect(lastCall('PUT', CONFIG).headers['If-Match']).toBe('"rev-1"');
    expect(wrapper.emitted('changed')).toHaveLength(1);

    expect(checked('启用迭代限制')).toBe(false);
    expect(checked('启用重复保护')).toBe(true);
    expect(field('重复检测窗口').value).toBe('5');
    expect(field('相似度阈值').value).toBe('0.9');
    expect(checked('启用完成质量检查')).toBe(true);
    expect(field<HTMLTextAreaElement>('Rubric 提示词').value).toBe('be strict');
    expect(field('Rubric 最大干预次数').value).toBe('4');
    expect(field('Goal 最大迭代').value).toBe('60');
    expect(field('Goal 词元预算').value).toBe('200000');
    expect(field('Mission 最大迭代').value).toBe('25');
    expect(field('Mission 每个 Story 最大重试次数').value).toBe('0');
    expect(field<HTMLTextAreaElement>('Mission 验证说明').value).toBe(
      'run tests',
    );
    expect(field('Mission 验证命令').value).toBe('make test');
    expect(changedBadge()).toBe('');
  });

  it('迭代上限：loop 整体 + max_iters 镜像；保存后 ReAct 页"最大迭代"只读值同步', async () => {
    installServer();
    await openLoop();
    await type('迭代上限', '55');
    expect(changedBadge()).toBe('已改 2 项');
    await save();
    await findBanner(SAVED_LOOP);
    const expected = baseConfig().loop as Rc;
    (expected.iteration as Rc).max_iterations = 55;
    expect(putBody()).toEqual({ loop: expected, max_iters: 55 });
    expect(field('迭代上限').value).toBe('55');
    await openTab('ReAct 智能体');
    expect(
      document.querySelector('[data-testid="max-iters"]')?.textContent,
    ).toBe('55');
  });

  it('loop 未配置迭代上限：显示默认 40 与"未显式配置"提示；原样保存 40 时把 loop 落库但不带 max_iters', async () => {
    const config = baseConfig();
    config.loop = { doom_loop: { enabled: false } };
    installServer({ config });
    await openLoop();
    expect(field('迭代上限').value).toBe('40');
    expect(hasText('未显式配置——显示运行时默认 40，保存后落库')).toBe(true);
    await type('迭代上限', '40');
    expect(changedBadge()).toBe('已改 1 项');
    await save();
    await findBanner(SAVED_LOOP);
    expect(putBody()).toEqual({
      loop: {
        iteration: { max_iterations: 40 },
        doom_loop: { enabled: false },
        rubric: {},
        goal: {},
        mission: {},
      },
    });
    expect(hasText('未显式配置——显示运行时默认 40，保存后落库')).toBe(false);
  });

  it('配置里没有 loop 与 max_iters：ReAct 页"最大迭代"显示 -', async () => {
    const config = baseConfig();
    delete config.loop;
    delete config.max_iters;
    installServer({ config });
    render();
    await ready();
    expect(
      document.querySelector('[data-testid="max-iters"]')?.textContent,
    ).toBe('-');
  });

  it('重复规则：改次数 / 动作 / 提示词、添加、移除，保存为 doom_loop.stages 数组；保存后回显', async () => {
    installServer();
    await openLoop();
    expect(field('重复规则 1 重复次数').value).toBe('3');
    expect(selected('重复规则 1 动作')).toBe('注入提醒');
    expect(field('重复规则 1 提示词').value).toBe('change strategy');

    await type('重复规则 1 重复次数', '4');
    await type('重复规则 1 提示词', 'try another way');
    await click(button('添加规则'));
    expect(field('重复规则 2 重复次数').value).toBe('3');
    expect(selected('重复规则 2 动作')).toBe('注入提醒');
    expect(field('重复规则 2 提示词').value).toBe('');
    await type('重复规则 2 重复次数', '6');
    await pick('重复规则 2 动作', 'stop');
    await type('重复规则 2 提示词', 'give up');
    await click(button('添加规则'));
    await click(field<HTMLButtonElement>('移除重复规则 3'));
    expect(queryField('重复规则 3 重复次数')).toBeNull();
    expect(changedBadge()).toBe('已改 1 项');

    await save();
    await findBanner(SAVED_LOOP);
    const expected = baseConfig().loop as Rc;
    (expected.doom_loop as Rc).stages = [
      { after: 4, action: 'modify_prompt', prompt: 'try another way' },
      { after: 6, action: 'stop', prompt: 'give up' },
    ];
    expect(putBody()).toEqual({ loop: expected });
    expect(field('重复规则 2 重复次数').value).toBe('6');
    expect(selected('重复规则 2 动作')).toBe('终止任务');
    expect(field('重复规则 2 提示词').value).toBe('give up');
  });

  it('移除全部重复规则：stages 发空数组', async () => {
    installServer();
    await openLoop();
    await click(field<HTMLButtonElement>('移除重复规则 1'));
    await save();
    await findBanner(SAVED_LOOP);
    expect(((putBody().loop as Rc).doom_loop as Rc).stages).toEqual([]);
    expect(queryField('重复规则 1 重复次数')).toBeNull();
  });

  it('重复规则与 loop JSON 的编辑不清横幅（同原版：只有普通字段编辑才清）', async () => {
    installServer();
    await openLoop();
    await type('迭代上限', '55');
    await save();
    await findBanner(SAVED_LOOP);
    await type('重复规则 1 提示词', 'x');
    await click(button('添加规则'));
    await click(button('高级：编辑整块 JSON'));
    await type('loop JSON', '{}');
    expect(banners().map((entry) => entry.text)).toEqual([SAVED_LOOP]);
    await type('重复检测窗口', '4');
    expect(banners()).toEqual([]);
  });
});

describe('QwenPaw Loop 设置：高级 JSON 整块替换', () => {
  it('展开时预填当前 loop 的格式化 JSON，不算改动；收起再展开保留草稿', async () => {
    installServer();
    await openLoop();
    expect(queryField('loop JSON')).toBeNull();
    await click(button('高级：编辑整块 JSON'));
    const box = field<HTMLTextAreaElement>('loop JSON');
    expect(box.value).toBe(JSON.stringify(baseConfig().loop, null, 2));
    expect(box.rows).toBe(10);
    expect(changedBadge()).toBe('');
    expect(
      hasText(
        /^loop 为整块替换语义——保存后整个 loop 对象以此 JSON 为准（覆盖上方 ?gate 编辑）；loop 变更将通知团队 Leader。$/,
      ),
    ).toBe(true);

    await type('loop JSON', '{"iteration":{"max_iterations":9}}');
    await click(button('高级：编辑整块 JSON'));
    expect(queryField('loop JSON')).toBeNull();
    await click(button('高级：编辑整块 JSON'));
    expect(field<HTMLTextAreaElement>('loop JSON').value).toBe(
      '{"iteration":{"max_iterations":9}}',
    );
  });

  it('保存：loop 以 JSON 为准整块替换并覆盖上方 gate 编辑，iteration.max_iterations 镜像到 max_iters；保存后编辑器收起', async () => {
    installServer();
    await openLoop();
    await type('重复检测窗口', '9');
    await click(button('高级：编辑整块 JSON'));
    await type(
      'loop JSON',
      '{"iteration":{"enabled":true,"max_iterations":77},"goal":{"max_iterations":5}}',
    );
    expect(changedBadge()).toBe('已改 2 项');
    await save();
    await findBanner(SAVED_LOOP);
    expect(putBody()).toEqual({
      loop: {
        iteration: { enabled: true, max_iterations: 77 },
        goal: { max_iterations: 5 },
      },
      max_iters: 77,
    });
    expect(queryField('loop JSON')).toBeNull();
    expect(field('迭代上限').value).toBe('77');
    expect(field('Goal 最大迭代').value).toBe('5');
    expect(field('重复检测窗口').value).toBe('');

    await click(button('高级：编辑整块 JSON'));
    expect(JSON.parse(field<HTMLTextAreaElement>('loop JSON').value)).toEqual({
      iteration: { enabled: true, max_iterations: 77 },
      goal: { max_iterations: 5 },
    });
  });

  it('JSON 没有 iteration.max_iterations：只发 loop，不带 max_iters', async () => {
    installServer();
    await openLoop();
    await click(button('高级：编辑整块 JSON'));
    await type('loop JSON', '{"goal":{"max_tokens":1}}');
    await save();
    await findBanner(SAVED_LOOP);
    expect(putBody()).toEqual({ loop: { goal: { max_tokens: 1 } } });
  });

  it('非法 JSON：提示"loop 不是合法 JSON"且不发请求；已展开 JSON 时上方 gate 的非法值不再拦截', async () => {
    installServer();
    await openLoop();
    await type('迭代上限', '999');
    expect(invalidLine()).toBe('迭代上限须为 1..500 的整数');
    await click(button('高级：编辑整块 JSON'));
    expect(invalidLine()).toBe('');
    await type('loop JSON', '{oops');
    expect(invalidLine()).toBe('loop 不是合法 JSON');
    await click(button('保存改动'));
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
  });

  it('重置：清掉 JSON 草稿但编辑器保持展开且内容为空（同原版）；刷新才收起', async () => {
    installServer();
    await openLoop();
    await click(button('高级：编辑整块 JSON'));
    await type('loop JSON', '{"goal":{"max_tokens":1}}');
    expect(changedBadge()).toBe('已改 1 项');
    await click(button('重置'));
    expect(changedBadge()).toBe('');
    expect(field<HTMLTextAreaElement>('loop JSON').value).toBe('');
    expect(invalidLine()).toBe('');

    await click(buttons('刷新').at(-1)!);
    await vi.waitFor(() => expect(queryField('loop JSON')).toBeNull());
  });
});

describe('QwenPaw Loop 设置：模板与自定义模式', () => {
  it('模板卡：默认选中"安全运行"，四个 gate 全勾选；切换模板重置勾选；空管道显示提示', async () => {
    installServer();
    await openLoop();
    expect(
      ['安全运行', '预算研究', '质量优先', '空管道'].map((label) =>
        templateButton(label).textContent?.replaceAll(/\s+/g, ' ').trim(),
      ),
    ).toEqual([
      '安全运行 safe',
      '预算研究 research',
      '质量优先 quality',
      '空管道 blank',
    ]);
    expect(templateButton('安全运行').className).toContain('border-amber-500');
    expect(templateButton('预算研究').className).not.toContain(
      'border-amber-500',
    );
    expect(gateBoxes()).toEqual([
      { checked: true, text: '迭代限制 iteration' },
      { checked: true, text: '词元预算 token_budget' },
      { checked: true, text: '重复保护 doom_loop' },
      { checked: true, text: '定性完成检查 qualitative_rubric' },
    ]);

    await setGate('token_budget', false);
    await click(templateButton('预算研究'));
    expect(templateButton('预算研究').className).toContain('border-amber-500');
    expect(gateBoxes()).toEqual([
      { checked: true, text: '迭代限制 iteration' },
      { checked: true, text: '循环时限 timeout' },
      { checked: true, text: '工具调用预算 tool_call_budget' },
      { checked: true, text: '重复保护 doom_loop' },
    ]);

    await click(templateButton('空管道'));
    expect(gateBoxes()).toEqual([]);
    expect(hasText('空管道——创建后再逐个添加 gate（高级 JSON）。')).toBe(true);
  });

  it('按模板创建：POST 完整模式对象（名称去空白、slash 默认取名称、默认描述、gate 取模板默认参数）；成功后收起表单、清空输入并重读列表', async () => {
    installServer();
    await openLoop();
    expect(queryField('自定义 Loop 模式名')).toBeNull();
    await click(button('按模板创建自定义模式'));
    expect(field('自定义 Loop slash 命令').placeholder).toBe('custom-mode');
    await type('自定义 Loop 模式名', '  my-mode ');
    expect(field('自定义 Loop slash 命令').placeholder).toBe('my-mode');
    const before = callsOf('GET', CUSTOMS).length;
    await click(button('创建'));
    expect(await findBanner('已按模板创建自定义模式')).toEqual({
      kind: 'ok',
      text: '已按模板创建自定义模式',
    });

    const post = lastCall('POST', CUSTOMS);
    expect(post.url).toBe('/api/agentteams/workers/w1/loops/custom/');
    expect(post.headers).toEqual({ 'content-type': 'application/json' });
    const body = post.body as WorkerLoopCustomMode;
    expect({ ...body, gates: undefined }).toEqual({
      id: 'my-mode',
      name: 'my-mode',
      description: '自定义 gate 管道（模板创建）',
      slash_command: 'my-mode',
      enabled: true,
      gates: undefined,
    });
    expect(body.gates?.map((gate) => gate.type)).toEqual([
      'iteration',
      'token_budget',
      'doom_loop',
      'qualitative_rubric',
    ]);
    for (const gate of body.gates ?? []) {
      expect(gate.id).toMatch(new RegExp(`^${gate.type}-\\d+-[a-z0-9]+$`));
      expect(gate.enabled).toBe(true);
    }
    expect(body.gates?.[0]?.params).toEqual({ max_iterations: 40 });
    expect(body.gates?.[1]?.params).toEqual({ max_total_tokens: 120_000 });
    expect(body.gates?.[3]?.params).toEqual({
      rubric: 'Every explicit user requirement must be addressed.',
      max_evaluations: 1,
    });

    expect(queryField('自定义 Loop 模式名')).toBeNull();
    await vi.waitFor(() =>
      expect(callsOf('GET', CUSTOMS).length).toBe(before + 1),
    );
    await vi.waitFor(() =>
      expect(customRows()).toEqual([
        'my-mode my-mode /my-mode 门禁 4 个（启用 4）',
      ]),
    );
    await click(button('按模板创建自定义模式'));
    expect(field('自定义 Loop 模式名').value).toBe('');
    expect(field('自定义 Loop slash 命令').value).toBe('');
    expect(field('自定义 Loop 描述').value).toBe('');
    expect(callsOf('PUT', CONFIG)).toHaveLength(0);
  });

  it('按模板创建：取消勾选的 gate 不进请求体；slash 去掉前导斜杠；描述去空白', async () => {
    installServer();
    await openLoop();
    await click(templateButton('质量优先'));
    await setGate('token_budget', false);
    await setGate('doom_loop', false);
    await click(button('按模板创建自定义模式'));
    await type('自定义 Loop 模式名', 'q');
    await type('自定义 Loop slash 命令', ' //go ');
    await type('自定义 Loop 描述', '  质量第一 ');
    await click(button('创建'));
    await findBanner('已按模板创建自定义模式');
    const body = lastCall('POST', CUSTOMS).body as WorkerLoopCustomMode;
    expect(body.id).toBe('q');
    expect(body.slash_command).toBe('go');
    expect(body.description).toBe('质量第一');
    expect(body.gates?.map((gate) => gate.type)).toEqual([
      'iteration',
      'completion_rubric',
    ]);
  });

  it('按模板创建：空管道模板 gates 为空数组', async () => {
    installServer();
    await openLoop();
    await click(templateButton('空管道'));
    await click(button('按模板创建自定义模式'));
    await type('自定义 Loop 模式名', 'empty');
    await click(button('创建'));
    await findBanner('已按模板创建自定义模式');
    expect(
      (lastCall('POST', CUSTOMS).body as WorkerLoopCustomMode).gates,
    ).toEqual([]);
  });

  it('按模板创建：名称为空、slash 与已有自定义模式重复时拦截，不发请求、表单保持', async () => {
    installServer({ customs: [customMode()] });
    await openLoop();
    await click(button('按模板创建自定义模式'));
    await type('自定义 Loop 模式名', '   ');
    await click(button('创建'));
    expect(await findBanner('模式名不可为空')).toEqual({
      kind: 'err',
      text: '模式名不可为空',
    });
    await type('自定义 Loop 模式名', 'other');
    await type('自定义 Loop slash 命令', '/mode-a');
    await click(button('创建'));
    await findBanner('slash 命令已被占用');
    expect(callsOf('POST', CUSTOMS)).toHaveLength(0);
    expect(field('自定义 Loop 模式名').value).toBe('other');
  });

  it('按模板创建失败：显示后端原因，表单与输入保留，不重读列表', async () => {
    installServer();
    await openLoop();
    await click(button('按模板创建自定义模式'));
    await type('自定义 Loop 模式名', 'dup');
    intercept('POST', CUSTOMS, () =>
      json({ error: 'mode already exists' }, 409),
    );
    const before = callsOf('GET', CUSTOMS).length;
    await click(button('创建'));
    expect(await findBanner('mode already exists')).toEqual({
      kind: 'err',
      text: 'mode already exists',
    });
    expect(field('自定义 Loop 模式名').value).toBe('dup');
    expect(callsOf('GET', CUSTOMS)).toHaveLength(before);
  });

  it('创建进行中：两个"创建"按钮都禁用（同原版共用一个状态），不重复提交', async () => {
    installServer();
    await openLoop();
    await click(button('按模板创建自定义模式'));
    await click(button('粘贴 JSON 新建'));
    await type('自定义 Loop 模式名', 'slow');
    const gate = deferred<undefined>();
    intercept('POST', CUSTOMS, () => gate.promise);
    await click(buttons('创建')[0]!);
    await vi.waitFor(() => expect(callsOf('POST', CUSTOMS)).toHaveLength(1));
    expect(buttons('创建').map((item) => item.disabled)).toEqual([true, true]);
    gate.resolve(undefined);
    await findBanner('已按模板创建自定义模式');
    expect(buttons('创建').map((item) => item.disabled)).toEqual([false]);
  });

  it('粘贴 JSON 新建：原样 POST 解析后的对象；成功后收起并清空、重读列表', async () => {
    installServer();
    await openLoop();
    expect(queryField('自定义 Loop JSON')).toBeNull();
    await click(button('粘贴 JSON 新建'));
    const box = field<HTMLTextAreaElement>('自定义 Loop JSON');
    expect(box.rows).toBe(8);
    expect(box.placeholder).toBe(
      '新自定义 loop 完整 JSON（字段：id / name / slash_command / enabled / gates）',
    );
    const mode = customMode({ id: 'raw', name: 'Raw', slash_command: 'raw' });
    await type('自定义 Loop JSON', JSON.stringify(mode));
    await click(button('创建'));
    expect(await findBanner('已创建')).toEqual({ kind: 'ok', text: '已创建' });
    expect(lastCall('POST', CUSTOMS).body).toEqual(mode);
    expect(queryField('自定义 Loop JSON')).toBeNull();
    await vi.waitFor(() =>
      expect(customRows()).toEqual(['raw Raw /raw 门禁 2 个（启用 1）']),
    );
    await click(button('粘贴 JSON 新建'));
    expect(field<HTMLTextAreaElement>('自定义 Loop JSON').value).toBe('');
  });

  it.each([['{oops'], ['[1,2]'], ['null'], ['"text"'], ['']])(
    '粘贴 JSON 新建：%s 不是对象 → "loop 不是合法 JSON"，不发请求',
    async (text) => {
      installServer();
      await openLoop();
      await click(button('粘贴 JSON 新建'));
      await type('自定义 Loop JSON', text);
      await click(button('创建'));
      expect(await findBanner('loop 不是合法 JSON')).toEqual({
        kind: 'err',
        text: 'loop 不是合法 JSON',
      });
      expect(callsOf('POST', CUSTOMS)).toHaveLength(0);
      expect(queryField('自定义 Loop JSON')).not.toBeNull();
    },
  );

  it('粘贴 JSON 新建失败：显示后端原因，编辑器与内容保留', async () => {
    installServer();
    await openLoop();
    await click(button('粘贴 JSON 新建'));
    await type('自定义 Loop JSON', '{"id":"x"}');
    intercept('POST', CUSTOMS, () =>
      json({ message: 'pipeline invalid' }, 422),
    );
    await click(button('创建'));
    await findBanner('pipeline invalid');
    expect(field<HTMLTextAreaElement>('自定义 Loop JSON').value).toBe(
      '{"id":"x"}',
    );
  });

  it('自定义模式列表：id、名称、slash、门禁统计；模式目录徽标；空列表提示', async () => {
    installServer({
      customs: [
        customMode(),
        customMode({
          id: 'b',
          name: 'B',
          slash_command: 'b',
          enabled: false,
          gates: undefined,
        }),
      ],
      modes: [
        { id: 'default', name: 'Default', slash_command: 'default' },
        { id: 'plain', name: 'Plain' },
      ],
    });
    await openLoop();
    await vi.waitFor(() =>
      expect(customRows()).toEqual([
        'mode-a 模式 A /mode-a 门禁 2 个（启用 1）',
        'b B /b 门禁 0 个（启用 0）',
      ]),
    );
    expect(checked('启用自定义 Loop mode-a')).toBe(true);
    expect(checked('启用自定义 Loop b')).toBe(false);
    expect(hasText('模式目录')).toBe(true);
    expect(
      queryAll('[data-slot="badge"]')
        .map((item) => item.textContent?.replaceAll(/\s+/g, ' ').trim())
        .filter((text) => text === 'Default /default' || text === 'Plain'),
    ).toEqual(['Default /default', 'Plain']);
    expect(hasText('该 Worker 暂无自定义 loop')).toBe(false);

    cleanup();
    installServer();
    await openLoop();
    await vi.waitFor(() =>
      expect(hasText('该 Worker 暂无自定义 loop')).toBe(true),
    );
  });

  it('启停自定义模式：PUT 整个对象（仅 enabled 变化），提示"已更新"并重读列表', async () => {
    installServer({ customs: [customMode()] });
    await openLoop();
    await findField('启用自定义 Loop mode-a');
    const before = callsOf('GET', CUSTOMS).length;
    await toggle('启用自定义 Loop mode-a');
    expect(await findBanner('已更新')).toEqual({ kind: 'ok', text: '已更新' });
    const put = lastCall('PUT', CUSTOM_ONE);
    expect(put.url).toBe('/api/agentteams/workers/w1/loops/custom/mode-a/');
    expect(put.headers).toEqual({ 'content-type': 'application/json' });
    expect(put.body).toEqual({ ...customMode(), enabled: false });
    await vi.waitFor(() =>
      expect(callsOf('GET', CUSTOMS).length).toBe(before + 1),
    );
    await vi.waitFor(() =>
      expect(checked('启用自定义 Loop mode-a')).toBe(false),
    );
    expect(callsOf('GET', LOOPS).length).toBeGreaterThanOrEqual(2);
  });

  it('删除自定义模式：DELETE 对应 id，提示"已删除"并重读列表', async () => {
    installServer({ customs: [customMode()] });
    await openLoop();
    await click(await findField<HTMLButtonElement>('删除自定义 Loop mode-a'));
    expect(await findBanner('已删除')).toEqual({ kind: 'ok', text: '已删除' });
    const del = lastCall('DELETE', CUSTOM_ONE);
    expect(del.url).toBe('/api/agentteams/workers/w1/loops/custom/mode-a/');
    expect(del.body).toBeUndefined();
    await vi.waitFor(() =>
      expect(hasText('该 Worker 暂无自定义 loop')).toBe(true),
    );
  });

  it.each([
    ['启停', 'PUT', '启用自定义 Loop mode-a'],
    ['删除', 'DELETE', '删除自定义 Loop mode-a'],
  ] as const)(
    '%s失败：显示后端原因，列表不变、不重读',
    async (_name, method, label) => {
      installServer({ customs: [customMode()] });
      await openLoop();
      await findField(label);
      intercept(method, CUSTOM_ONE, () => json({ error: 'locked' }, 409));
      const before = callsOf('GET', CUSTOMS).length;
      await click(field<HTMLButtonElement>(label));
      expect(await findBanner('locked')).toEqual({
        kind: 'err',
        text: 'locked',
      });
      expect(checked('启用自定义 Loop mode-a')).toBe(true);
      expect(callsOf('GET', CUSTOMS)).toHaveLength(before);
      expect(field<HTMLButtonElement>(label).disabled).toBe(false);
    },
  );

  it('操作进行中：只禁用当前行的开关与删除按钮', async () => {
    installServer({
      customs: [
        customMode(),
        customMode({ id: 'b', name: 'B', slash_command: 'b' }),
      ],
    });
    await openLoop();
    await findField('启用自定义 Loop mode-a');
    const gate = deferred<undefined>();
    intercept('DELETE', CUSTOM_ONE, () => gate.promise);
    await click(field<HTMLButtonElement>('删除自定义 Loop mode-a'));
    await vi.waitFor(() =>
      expect(field<HTMLButtonElement>('删除自定义 Loop mode-a').disabled).toBe(
        true,
      ),
    );
    expect(field<HTMLButtonElement>('启用自定义 Loop mode-a').disabled).toBe(
      true,
    );
    expect(field<HTMLButtonElement>('删除自定义 Loop b').disabled).toBe(false);
    expect(field<HTMLButtonElement>('启用自定义 Loop b').disabled).toBe(false);
    gate.resolve(undefined);
    await findBanner('已删除');
  });

  it('loop 模式读取失败：信息横幅"loop 模式不可用：原因"，列表与新建区不显示；刷新后恢复', async () => {
    installServer({ customs: [customMode()] });
    intercept('GET', LOOPS, () => json({ error: 'loops router missing' }, 404));
    await openLoop();
    expect(await findBanner('loop 模式不可用：loops router missing')).toEqual({
      kind: 'info',
      text: 'loop 模式不可用：loops router missing',
    });
    expect(queryField('启用自定义 Loop mode-a')).toBeNull();
    expect(hasText('自定义 Loop')).toBe(false);
    await click(button('粘贴 JSON 新建'));
    expect(queryField('自定义 Loop JSON')).toBeNull();
    expect(field('迭代上限').disabled).toBe(false);

    installServer({ customs: [customMode()] });
    const gate = deferred<undefined>();
    intercept('GET', LOOPS, () => gate.promise);
    userClick(button('刷新'));
    await vi.waitFor(() => expect(buttons('刷新中…')).toHaveLength(1));
    expect(buttons('刷新中…')[0]?.disabled).toBe(true);
    gate.resolve(undefined);
    await findField('启用自定义 Loop mode-a');
    expect(banners()).toEqual([]);
    expect(queryField('自定义 Loop JSON')).not.toBeNull();
  });
});
