import type { FakeOptions, FakeServer } from './skills-test-server';

import {
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SkillSelector from './skill-selector.vue';
import {
  button,
  buttons,
  clean,
  mountWithServer,
  unmountAll,
  waitFor,
} from './skills-test-server';

// 原版没有这个文件的测试；转写时补（真实 useSkills + 假服务端）。
// 这个组件会被后面的 Worker / Team 表单引用，对外是 `v-model:value` + `placeholder`。

const SKILLS = '/api/agentteams/skills';

afterEach(unmountAll);

const dialog = () => must('[role="dialog"]');
const dialogOpen = () => query('[role="dialog"]') !== null;

/** 弹窗外的已选标签。 */
function outerChips(): string[] {
  return queryAll(String.raw`.min-h-\[2rem\] [data-slot="badge"]`).map((el) =>
    clean(el),
  );
}

/** 弹窗里「已选择」区的标签。 */
function pickedChips(): HTMLElement[] {
  return queryAll('[role="dialog"] .border-t [data-slot="badge"]');
}

/** 弹窗里可选技能的行。 */
function options(): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('[role="dialog"] .max-h-60 > button');
}

function optionNames(): string[] {
  return options().map((el) => clean(must2(el, 'span.font-mono')));
}

function must2(root: ParentNode, selector: string): Element {
  const el = root.querySelector(selector);
  if (!el) throw new Error(`找不到元素：${selector}`);
  return el;
}

const listMessage = () => clean(must('[role="dialog"] .max-h-60 > p'));

function trigger(): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find((el) =>
    /选择技能\.\.\.|个技能已选择/.test(clean(el)),
  );
  if (!found) throw new Error('找不到触发按钮');
  return found;
}

function queries(server: FakeServer): string[] {
  return server.sent.filter((r) => r.path === SKILLS).map((r) => r.search);
}

/** 受控挂载：把 update:value 写回 props，等价于页面里的 `v-model:value`。 */
async function render(
  value: string[] = [],
  options_: FakeOptions = {},
  placeholder?: string,
) {
  const onUpdate = vi.fn();
  const page = await mountWithServer(
    SkillSelector,
    {
      'onUpdate:value': onUpdate,
      value,
      ...(placeholder === undefined ? {} : { placeholder }),
    },
    options_,
  );
  onUpdate.mockImplementation((next: string[]) => {
    void page.wrapper.setProps({ value: next });
  });
  return { ...page, onUpdate };
}

async function openDialog(): Promise<void> {
  userClick(trigger());
  await waitFor(dialogOpen, '弹窗打开');
  await settle();
}

describe('SkillSelector', () => {
  it('未选：显示占位文字与「选择技能...」；挂载即读取技能（第 1 页、每页 200），弹窗未打开', async () => {
    const { server } = await render([], {}, '尚未选择技能');
    expect(document.body.textContent).toContain('尚未选择技能');
    expect(clean(trigger())).toBe('选择技能...');
    expect(outerChips()).toEqual([]);
    expect(dialogOpen()).toBe(false);
    expect(queries(server)).toEqual(['page=1&pageSize=200']);
  });

  it('没传 placeholder 时不显示占位文字', async () => {
    await render();
    expect(query(String.raw`.min-h-\[2rem\] span`)).toBeNull();
  });

  it('已选：外面显示标签与「N 个技能已选择，点击查看更多...」，不显示占位文字', async () => {
    await render(['deploy-checklist', 'web-search'], {}, '尚未选择技能');
    await waitFor(() => outerChips().length === 2, '标签出现');
    expect(outerChips()).toEqual(['deploy-checklist', 'web-search']);
    expect(clean(trigger())).toBe('2 个技能已选择，点击查看更多...');
    expect(document.body.textContent).not.toContain('尚未选择技能');
  });

  it('已选的名字不在当前技能列表里：计数算它，但没有对应标签（原版行为）', async () => {
    await render(['deploy-checklist', 'removed-skill']);
    await waitFor(() => outerChips().length === 1, '标签出现');
    expect(outerChips()).toEqual(['deploy-checklist']);
    expect(clean(trigger())).toBe('2 个技能已选择，点击查看更多...');

    await openDialog();
    expect(clean(dialog())).toContain('已选择 (1):');
    expect(clean(button('确定（2 个）', dialog()))).toBe('确定（2 个）');
  });

  it('弹窗：列出未选的技能（名称 / 描述 / 来源徽标），Nacos 显示「Nacos」，其余（含内置）显示「自定义」', async () => {
    await render(['deploy-checklist']);
    await openDialog();
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('选择技能');
    expect(optionNames()).toEqual([
      'nacos-code-review',
      'release-notes',
      'web-search',
    ]);
    expect(
      options().map((el) => clean(must2(el, '[data-slot="badge"]'))),
    ).toEqual(['Nacos', '自定义', '自定义']);
    expect(clean(must2(options()[0] as Element, 'p'))).toBe('代码评审规范');
    expect(pickedChips().map((el) => clean(el))).toEqual(['deploy-checklist']);
    expect(clean(dialog())).toContain('已选择 (1):');
    expect(
      [...must<HTMLSelectElement>('[role="dialog"] select').options].map((el) =>
        clean(el),
      ),
    ).toEqual(['全部', '自定义', 'Nacos']);
  });

  it('点一个技能：发 update:value（追加在末尾）；选中后它从可选列表移到已选区，计数跟着变', async () => {
    const { onUpdate } = await render(['deploy-checklist']);
    await openDialog();
    userClick(options()[1] as Element);
    await waitFor(() => pickedChips().length === 2, '已选区更新');

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenLastCalledWith([
      'deploy-checklist',
      'release-notes',
    ]);
    expect(optionNames()).toEqual(['nacos-code-review', 'web-search']);
    expect(clean(dialog())).toContain('已选择 (2):');
    expect(buttons('确定（2 个）', dialog())).toHaveLength(1);
    expect(outerChips()).toEqual(['deploy-checklist', 'release-notes']);
    expect(clean(trigger())).toBe('2 个技能已选择，点击查看更多...');
  });

  it('已选区点标签移除一个；「全部取消」清空', async () => {
    const { onUpdate } = await render(['deploy-checklist', 'release-notes']);
    await openDialog();
    userClick(pickedChips()[0] as Element);
    await waitFor(() => pickedChips().length === 1, '移除一个');
    expect(onUpdate).toHaveBeenLastCalledWith(['release-notes']);
    expect(optionNames()).toContain('deploy-checklist');

    userClick(button('全部取消', dialog()));
    await waitFor(() => pickedChips().length === 0, '清空');
    expect(onUpdate).toHaveBeenLastCalledWith([]);
    expect(clean(dialog())).not.toContain('已选择');
    expect(buttons('确定（0 个）', dialog())).toHaveLength(1);
    expect(clean(trigger())).toBe('选择技能...');
  });

  it('外面标签上的 X：移除该技能', async () => {
    const { onUpdate } = await render(['deploy-checklist', 'release-notes']);
    await waitFor(() => outerChips().length === 2, '标签出现');
    const x = must(String.raw`.min-h-\[2rem\] [data-slot="badge"] svg`);
    x.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitFor(() => outerChips().length === 1, '移除一个');
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenLastCalledWith(['release-notes']);
  });

  it('搜索与来源筛选带到服务端（每页 200）；筛选后已选标签也只剩结果里的那些', async () => {
    const { server } = await render(['deploy-checklist']);
    await openDialog();

    typeInto(
      must<HTMLInputElement>(
        '[role="dialog"] input[placeholder="搜索技能..."]',
      ),
      'release',
    );
    await waitFor(
      () => optionNames().join(',') === 'release-notes',
      '搜索结果',
    );
    expect(queries(server).at(-1)).toBe('search=release&page=1&pageSize=200');
    // deploy-checklist 不在搜索结果里：两处标签都不显示，计数仍是 1。
    expect(pickedChips()).toEqual([]);
    expect(outerChips()).toEqual([]);
    expect(buttons('确定（1 个）', dialog())).toHaveLength(1);

    const select = must<HTMLSelectElement>('[role="dialog"] select');
    select.value = 'nacos';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(
      () => queries(server).at(-1)?.includes('source=nacos') === true,
      '带来源重新读取',
    );
    expect(queries(server).at(-1)).toBe(
      'search=release&source=nacos&page=1&pageSize=200',
    );
    await waitFor(() => options().length === 0, '无结果');
    expect(listMessage()).toBe('暂无可用技能');
  });

  it('空结果的两种文案：服务端一条都没有是「暂无可用技能」，有但都已选是「没有匹配的技能」', async () => {
    await render([], { skills: [] });
    await openDialog();
    expect(listMessage()).toBe('暂无可用技能');
    unmountAll();

    await render([
      'deploy-checklist',
      'nacos-code-review',
      'release-notes',
      'web-search',
    ]);
    await openDialog();
    await waitFor(() => pickedChips().length === 4, '已选区');
    expect(listMessage()).toBe('没有匹配的技能');
  });

  it('读取失败：列表位置显示「加载失败: 原因」', async () => {
    const { server } = await render();
    await openDialog();
    server.replyOnce(
      (req) => req.path === SKILLS,
      () => Response.json({ error: 'controller down' }, { status: 502 }),
    );
    typeInto(
      must<HTMLInputElement>(
        '[role="dialog"] input[placeholder="搜索技能..."]',
      ),
      'x',
    );
    await waitFor(
      () => query('[role="dialog"] .max-h-60 > p.text-red-500') !== null,
      '错误出现',
    );
    expect(listMessage()).toBe(
      '加载失败: API Error 502: {"error":"controller down"}',
    );
  });

  it('底部「取消」与「确定」都只是关弹窗：不发事件、不撤销已做的选择，也不清搜索词（原版行为）', async () => {
    const { onUpdate, server } = await render();
    await openDialog();
    userClick(options()[0] as Element);
    await waitFor(() => pickedChips().length === 1, '已选');
    typeInto(
      must<HTMLInputElement>(
        '[role="dialog"] input[placeholder="搜索技能..."]',
      ),
      'deploy',
    );
    await waitFor(
      () => queries(server).at(-1) === 'search=deploy&page=1&pageSize=200',
      '搜索',
    );

    userClick(button('取消', dialog()));
    await waitFor(() => !dialogOpen(), '弹窗关闭');
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(outerChips()).toEqual(['deploy-checklist']);

    await openDialog();
    expect(
      must<HTMLInputElement>('[role="dialog"] input[placeholder="搜索技能..."]')
        .value,
    ).toBe('deploy');

    userClick(button('确定（1 个）', dialog()));
    await waitFor(() => !dialogOpen(), '弹窗关闭');
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('用右上角关闭：搜索词与来源筛选被清掉', async () => {
    const { server } = await render();
    await openDialog();
    typeInto(
      must<HTMLInputElement>(
        '[role="dialog"] input[placeholder="搜索技能..."]',
      ),
      'deploy',
    );
    await waitFor(
      () => queries(server).at(-1) === 'search=deploy&page=1&pageSize=200',
      '搜索',
    );

    userClick(must('[role="dialog"] [data-slot="dialog-close"]'));
    await waitFor(() => !dialogOpen(), '弹窗关闭');

    await openDialog();
    expect(
      must<HTMLInputElement>('[role="dialog"] input[placeholder="搜索技能..."]')
        .value,
    ).toBe('');
    expect(must<HTMLSelectElement>('[role="dialog"] select').value).toBe('all');
    await waitFor(() => options().length === 4, '回到全部');
  });

  it.each([1, 2])(
    '等级 %i：与管理员一样可以打开、选择、移除（原版没有门控）',
    async (level) => {
      const { onUpdate } = await render([], { level });
      expect(trigger().disabled).toBe(false);
      await openDialog();
      expect(options()).toHaveLength(4);
      expect(options().every((el) => !el.disabled)).toBe(true);
      userClick(options()[0] as Element);
      await waitFor(() => pickedChips().length === 1, '已选');
      expect(onUpdate).toHaveBeenLastCalledWith(['deploy-checklist']);
    },
  );
});
