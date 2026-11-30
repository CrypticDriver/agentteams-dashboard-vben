import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workerPickerLabel } from './member-picker';
import MemberPicker from './member-picker.vue';

afterEach(cleanup);

const OPTIONS = [
  { value: 'alice', label: 'alice（gpt-4.1）' },
  { value: 'bob', label: 'bob' },
  { value: 'bob', label: 'bob（重复）' },
  { value: 'carol', label: 'carol' },
];

function mountPicker(props: Record<string, unknown>) {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  mountHost({
    components: { MemberPicker },
    setup: () => ({ onAdd, onRemove, props }),
    template: `<MemberPicker v-bind="props" @add="onAdd" @remove="onRemove" />`,
  });
  return { onAdd, onRemove };
}

function chips(): HTMLElement[] {
  return queryAll('span.inline-flex');
}

describe('MemberPicker', () => {
  it('已选渲染为去重后的 chip；点 × 触发 remove', async () => {
    const { onRemove } = mountPicker({
      options: OPTIONS,
      selected: ['alice', 'alice', 'bob'],
    });
    await settle(0);
    expect(chips().map((chip) => chip.textContent?.trim())).toEqual([
      'alice',
      'bob',
    ]);
    const remove = must<HTMLButtonElement>('button[aria-label="移除 bob"]');
    expect(remove.getAttribute('type')).toBe('button');
    expect(remove.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    userClick(remove);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('bob');
  });

  it('悬空引用的 chip 带 data-invalid、提示与红色类', () => {
    mountPicker({
      invalidValues: ['ghost'],
      options: OPTIONS,
      selected: ['alice', 'ghost'],
    });
    const [ok, bad] = chips();
    expect(ok?.dataset.invalid).toBeUndefined();
    expect(ok?.getAttribute('title')).toBeNull();
    expect(ok?.classList.contains('border-border')).toBe(true);
    expect(bad?.dataset.invalid).toBe('true');
    expect(bad?.getAttribute('title')).toBe('该团队不存在或不可用');
    expect(bad?.classList.contains('border-destructive/50')).toBe(true);
    expect(bad?.classList.contains('text-destructive')).toBe(true);
  });

  it('下拉只列出未选且去重后的候选；选中触发 add，触发器回到占位符', async () => {
    const { onAdd } = mountPicker({
      options: OPTIONS,
      selected: ['alice'],
      triggerId: 'team-members',
      triggerLabel: '添加成员',
    });
    await settle(0);
    const trigger = must('[role="combobox"]');
    expect(trigger.id).toBe('team-members');
    expect(trigger.getAttribute('aria-label')).toBe('添加成员');
    expect(trigger.classList.contains('w-full')).toBe(true);
    expect(must('[data-slot="select-value"]').textContent?.trim()).toBe(
      '选择成员添加…',
    );

    userClick(trigger);
    await settle();
    expect(
      queryAll('[role="option"]').map((item) => item.textContent?.trim()),
    ).toEqual(['bob（重复）', 'carol']);
    userClick(must('[role="option"][data-value="carol"]'));
    await settle();
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith('carol');
  });

  it('已选数量变化后 Select 重新挂载，触发器不残留上次选中的内容', async () => {
    const selected = ref(['alice']);
    mountHost({
      components: { MemberPicker },
      setup: () => ({
        onAdd(value: string) {
          selected.value = [...selected.value, value];
        },
        options: OPTIONS,
        selected,
      }),
      template: `<MemberPicker :options="options" :selected="selected" @add="onAdd" />`,
    });
    await settle(0);
    userClick(must('[role="combobox"]'));
    await settle();
    userClick(must('[role="option"][data-value="carol"]'));
    await settle();
    expect(chips().map((chip) => chip.textContent?.trim())).toEqual([
      'alice',
      'carol',
    ]);
    expect(must('[data-slot="select-value"]').textContent?.trim()).toBe(
      '选择成员添加…',
    );
  });

  it('loading：只显示加载中，不渲染选择器', () => {
    mountPicker({ loading: true, options: OPTIONS, selected: [] });
    const status = must('[role="status"]');
    expect(status.textContent?.trim()).toBe('加载中…');
    expect(query('[role="combobox"]')).toBeNull();
  });

  it('没有剩余候选：按有无已选给出两种说明，可用 hint 覆盖', () => {
    mountPicker({ options: [], selected: [] });
    expect(must('p').textContent?.trim()).toBe(
      '暂无可选成员（先到 Worker 列表创建）',
    );
    expect(query('[role="combobox"]')).toBeNull();
    cleanup();

    mountPicker({ emptyHint: '还没有团队', options: [], selected: [] });
    expect(must('p').textContent?.trim()).toBe('还没有团队');
    cleanup();

    mountPicker({ options: [OPTIONS[0]], selected: ['alice'] });
    expect(must('p').textContent?.trim()).toBe('已无其他可选成员');
    cleanup();

    mountPicker({
      allSelectedHint: '团队已全部选中',
      options: [OPTIONS[0]],
      selected: ['alice'],
    });
    expect(must('p').textContent?.trim()).toBe('团队已全部选中');
  });

  it('disabled：移除按钮与下拉触发器都禁用；placeholder 可改', async () => {
    const { onRemove } = mountPicker({
      disabled: true,
      options: OPTIONS,
      placeholder: '选择团队…',
      selected: ['alice'],
    });
    await settle(0);
    const remove = must<HTMLButtonElement>('button[aria-label="移除 alice"]');
    expect(remove.disabled).toBe(true);
    remove.click();
    expect(onRemove).not.toHaveBeenCalled();
    expect(must<HTMLButtonElement>('[role="combobox"]').disabled).toBe(true);
    expect(must('[data-slot="select-value"]').textContent?.trim()).toBe(
      '选择团队…',
    );
  });
});

describe('workerPickerLabel', () => {
  it('有模型时拼在名字后面；空 / 空白 / 缺省只显示名字', () => {
    expect(workerPickerLabel('alice', ' gpt-4.1 ')).toBe('alice（gpt-4.1）');
    expect(workerPickerLabel('alice', '   ')).toBe('alice');
    expect(workerPickerLabel('alice', null)).toBe('alice');
    expect(workerPickerLabel('alice')).toBe('alice');
  });
});
