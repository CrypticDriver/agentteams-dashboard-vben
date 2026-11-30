import type { SurfaceField } from '@/lib/runtime-surface';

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
import { afterEach, describe, expect, it } from 'vitest';

import {
  arrayElemType,
  coerceText,
  controlKind,
  isMasked,
  MASK,
  objectText,
  prettyJson,
  readOnlyText,
  recordOf,
  recordRows,
  rowsToRecord,
} from './schema-field';
import SchemaField from './schema-field.vue';

function field(patch: Partial<SurfaceField> & { type: string }): SurfaceField {
  return {
    key: 'a.b',
    applies: 'hot',
    ...patch,
  } as SurfaceField;
}

function render(props: {
  disabled?: boolean;
  error?: string;
  field: SurfaceField;
  readOnly?: boolean;
  value?: unknown;
}): VueWrapper {
  return mountBody(SchemaField, props);
}

function changes(wrapper: VueWrapper): unknown[] {
  return (wrapper.emitted('change') ?? []).map((args) => args[0]);
}

function byLabel<T extends HTMLElement = HTMLInputElement>(name: string): T {
  return must<T>(`[aria-label="${name}"]`);
}

function texts(selector: string): string[] {
  return queryAll(selector).map(
    (item) => item.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '',
  );
}

function errorLines(): string[] {
  return texts('p.text-red-600');
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

afterEach(() => {
  cleanup();
});

describe('schema-field 纯函数', () => {
  it('isMasked：仅 sensitive 且值为 *** 或 undefined', () => {
    const secret = field({ type: 'secret', sensitive: true });
    expect(isMasked(secret, '***')).toBe(true);
    expect(isMasked(secret, undefined)).toBe(true);
    expect(isMasked(secret, '')).toBe(false);
    expect(isMasked(secret, null)).toBe(false);
    expect(isMasked(field({ type: 'string' }), '***')).toBe(false);
  });

  it('objectText / prettyJson', () => {
    expect(objectText(undefined)).toBe('—');
    expect(objectText(null)).toBe('—');
    expect(objectText({ a: 1 })).toBe('{\n  "a": 1\n}');
    expect(objectText(3)).toBe('3');
    expect(prettyJson(undefined)).toBe('');
    expect(prettyJson(null)).toBe('');
    expect(prettyJson([1])).toBe('[\n  1\n]');
    expect(prettyJson('x')).toBe('"x"');
  });

  it('coerceText：true/false/规范数字转型，其余保持文本', () => {
    expect(coerceText('true')).toBe(true);
    expect(coerceText('false')).toBe(false);
    expect(coerceText('12')).toBe(12);
    expect(coerceText('-1.5')).toBe(-1.5);
    expect(coerceText('')).toBe('');
    expect(coerceText('012')).toBe('012');
    expect(coerceText('1.0')).toBe('1.0');
    expect(coerceText(' 1')).toBe(' 1');
    expect(coerceText('abc')).toBe('abc');
  });

  it('controlKind：逐类型映射', () => {
    expect(controlKind(field({ type: 'string' }))).toBe('text');
    expect(controlKind(field({ type: 'string', enum: ['a'] }))).toBe('select');
    expect(controlKind(field({ type: 'string', enum: [] }))).toBe('select');
    expect(controlKind(field({ type: 'number' }))).toBe('number');
    expect(controlKind(field({ type: 'boolean' }))).toBe('switch');
    expect(controlKind(field({ type: 'bool' }))).toBe('switch');
    expect(controlKind(field({ type: 'secret' }))).toBe('secret');
    expect(controlKind(field({ type: 'array' }))).toBe('array');
    expect(controlKind(field({ type: 'record' }))).toBe('record');
    expect(controlKind(field({ type: 'object' }))).toBe('json');
    expect(controlKind(field({ type: 'object', sensitive: true }))).toBe(
      'sensitive-object',
    );
    expect(controlKind(field({ type: 'int' }))).toBe('legacy-number');
    expect(controlKind(field({ type: 'float' }))).toBe('legacy-number');
    expect(controlKind(field({ type: 'enum' }))).toBe('select');
    expect(controlKind(field({ type: 'string-list' }))).toBe('string-list');
    expect(controlKind(field({ type: 'mystery' }))).toBe('json');
  });

  it('arrayElemType：先看首行，再看默认值', () => {
    const plain = field({ type: 'array' });
    expect(arrayElemType(plain, [1, 'x'])).toBe('number');
    expect(arrayElemType(plain, [true])).toBe('boolean');
    expect(arrayElemType(plain, ['x'])).toBe('string');
    expect(arrayElemType(plain, [])).toBe('string');
    expect(arrayElemType(field({ type: 'array', default: [3] }), [])).toBe(
      'number',
    );
    expect(arrayElemType(field({ type: 'array', default: [] }), [])).toBe(
      'string',
    );
    expect(arrayElemType(field({ type: 'array', default: false }), [])).toBe(
      'boolean',
    );
  });

  it('recordOf / recordRows / rowsToRecord', () => {
    expect(recordOf(null)).toEqual({});
    expect(recordOf([1])).toEqual({});
    expect(recordOf('x')).toEqual({});
    expect(recordOf({ a: 1 })).toEqual({ a: 1 });
    expect(recordRows({ a: 1, b: null, c: 'x', d: true })).toEqual([
      { key: 'a', text: '1' },
      { key: 'b', text: '' },
      { key: 'c', text: 'x' },
      { key: 'd', text: 'true' },
    ]);
    expect(
      rowsToRecord([
        { key: ' a ', text: '1' },
        { key: '  ', text: 'dropped' },
        { key: 'b', text: 'true' },
        { key: 'c', text: 'x' },
        { key: 'a', text: '2' },
      ]),
    ).toEqual({ a: 2, b: true, c: 'x' });
  });

  it('readOnlyText：数组逐项格式化后用逗号连接', () => {
    expect(readOnlyText(field({ type: 'string' }), ['a', 'b'])).toBe('a, b');
    expect(readOnlyText(field({ type: 'string' }), undefined)).toBe('—');
    expect(readOnlyText(field({ type: 'boolean' }), [true, false])).toBe(
      '是, 否',
    );
    expect(readOnlyText(field({ type: 'secret' }), 'abc')).toBe('••••');
    expect(readOnlyText(field({ type: 'object' }), { a: 1 })).toBe('{"a":1}');
  });
});

describe('SchemaField 标题行', () => {
  it('标签回退到 key，单位以全角括号追加，描述与生效徽标按声明显示', () => {
    render({
      field: field({
        type: 'string',
        unit: 'ms',
        description: '说明文字',
        applies: 'restart',
      }),
      value: 'x',
    });
    const root = must('div.space-y-1');
    const header = must('div.space-y-1 > div');
    expect(header.className).toBe(
      'flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground',
    );
    expect(header.querySelector('span')?.textContent).toBe('a.b（ms）');
    expect(texts('[data-slot="badge"]')).toEqual(['需重启']);
    expect(must('[data-slot="badge"]').className).toContain(
      'border-red-500/40 text-xs text-red-600 dark:text-red-400',
    );
    expect(texts('span.truncate.opacity-70')).toEqual(['说明文字']);
    expect(root.querySelector('input')?.getAttribute('aria-label')).toBe('a.b');
  });

  it('next-turn 显示"下一轮生效"，hot 不显示徽标，无描述不渲染描述', () => {
    render({
      field: field({ type: 'string', label: '名称', applies: 'next-turn' }),
      value: 'x',
    });
    expect(texts('[data-slot="badge"]')).toEqual(['下一轮生效']);
    expect(must('div.space-y-1 > div > span').textContent).toBe('名称');
    expect(query('span.truncate')).toBeNull();

    cleanup();
    render({ field: field({ type: 'string' }), value: 'x' });
    expect(query('[data-slot="badge"]')).toBeNull();
  });
});

describe('SchemaField 各类型控件', () => {
  it('string：文本框，输入即回传文本；null/undefined 显示为空', () => {
    const wrapper = render({
      field: field({ type: 'string', label: '名称' }),
      value: 'abc',
    });
    const input = byLabel('名称');
    expect(input.type).toBe('text');
    expect(input.className).toContain('h-9 text-sm');
    expect(input.value).toBe('abc');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('placeholder')).toBeNull();
    typeInto(input, 'abcd');
    typeInto(input, '');
    expect(changes(wrapper)).toEqual(['abcd', '']);

    cleanup();
    render({ field: field({ type: 'string', label: '名称' }), value: null });
    expect(byLabel('名称').value).toBe('');
    cleanup();
    render({ field: field({ type: 'string', label: '名称' }), value: 12 });
    expect(byLabel('名称').value).toBe('12');
  });

  it('string + sensitive：掩码值显示为空并提示保持原值', () => {
    render({
      field: field({ type: 'string', label: '名称', sensitive: true }),
      value: '***',
    });
    expect(byLabel('名称').value).toBe('');
    expect(byLabel('名称').placeholder).toBe(MASK);
  });

  it('string + enum：下拉选择，选中项回传；非字符串值显示占位"选择…"', async () => {
    const wrapper = render({
      field: field({ type: 'string', label: '模式', enum: ['fast', 'slow'] }),
      value: 'fast',
    });
    const trigger = byLabel<HTMLButtonElement>('模式');
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.className).toContain('w-full');
    await settle();
    expect(trigger.textContent?.trim()).toBe('fast');
    userClick(trigger);
    await settle();
    expect(
      queryAll('[role="option"]').map((item) => item.dataset.value),
    ).toEqual(['fast', 'slow']);
    userClick(must('[role="option"][data-value="slow"]'));
    await settle();
    expect(changes(wrapper)).toEqual(['slow']);

    cleanup();
    render({
      field: field({ type: 'string', label: '模式', enum: ['fast'] }),
      value: 3,
    });
    expect(byLabel('模式').textContent?.trim()).toBe('选择…');
    cleanup();
    render({
      field: field({
        type: 'string',
        label: '模式',
        enum: ['fast'],
        sensitive: true,
      }),
      value: undefined,
    });
    expect(byLabel('模式').textContent?.trim()).toBe(MASK);
  });

  it('enum（旧别名）：下拉选择，enum 缺省时没有选项', async () => {
    const wrapper = render({
      field: field({ type: 'enum', label: '级别', enum: ['low', 'high'] }),
      value: undefined,
    });
    const trigger = byLabel<HTMLButtonElement>('级别');
    expect(trigger.textContent?.trim()).toBe('选择…');
    userClick(trigger);
    await settle();
    userClick(must('[role="option"][data-value="high"]'));
    await settle();
    expect(changes(wrapper)).toEqual(['high']);

    cleanup();
    render({ field: field({ type: 'enum', label: '级别' }), value: 'low' });
    userClick(byLabel('级别'));
    await settle();
    expect(queryAll('[role="option"]')).toHaveLength(0);
  });

  it('number：数字框，空串回传 null，其余回传数值；非数字值显示为空', () => {
    const wrapper = render({
      field: field({ type: 'number', label: '端口' }),
      value: 8080,
    });
    const input = byLabel('端口');
    expect(input.type).toBe('number');
    expect(input.value).toBe('8080');
    expect(input.getAttribute('step')).toBeNull();
    typeInto(input, '9090');
    typeInto(input, '');
    typeInto(input, '1.5');
    expect(changes(wrapper)).toEqual([9090, null, 1.5]);

    cleanup();
    render({ field: field({ type: 'number', label: '端口' }), value: '80' });
    expect(byLabel('端口').value).toBe('');
    cleanup();
    render({ field: field({ type: 'number', label: '端口' }), value: null });
    expect(byLabel('端口').value).toBe('');
  });

  it.each(['int', 'float'] as const)(
    '%s（旧别名）：数字框带 step，出错时不标 aria-invalid 但显示错误行',
    (type) => {
      const wrapper = render({
        field: field({ type, label: '次数' }),
        value: 3,
        error: '超出范围',
      });
      const input = byLabel('次数');
      expect(input.type).toBe('number');
      expect(input.getAttribute('step')).toBe(type === 'float' ? '0.1' : '1');
      expect(input.value).toBe('3');
      expect(input.getAttribute('aria-invalid')).toBeNull();
      expect(errorLines()).toEqual(['超出范围']);
      typeInto(input, '');
      typeInto(input, '4');
      expect(changes(wrapper)).toEqual([null, 4]);
    },
  );

  it.each(['boolean', 'bool'] as const)(
    '%s：开关，仅 true 视为开，点击回传取反值',
    (type) => {
      const wrapper = render({
        field: field({ type, label: '启用' }),
        value: 'true',
      });
      const toggle = byLabel<HTMLButtonElement>('启用');
      expect(toggle.getAttribute('role')).toBe('switch');
      expect(toggle.getAttribute('aria-checked')).toBe('false');
      userClick(toggle);
      expect(changes(wrapper)).toEqual([true]);

      cleanup();
      const on = render({ field: field({ type, label: '启用' }), value: true });
      expect(byLabel('启用').getAttribute('aria-checked')).toBe('true');
      userClick(byLabel('启用'));
      expect(changes(on)).toEqual([false]);
    },
  );

  it('secret：密码框，掩码或未设置时显示为空并提示保持原值，输入回传文本', () => {
    const wrapper = render({
      field: field({ type: 'secret', label: '令牌', sensitive: true }),
      value: '***',
    });
    const input = byLabel('令牌');
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    expect(input.placeholder).toBe(MASK);
    typeInto(input, 'new');
    expect(changes(wrapper)).toEqual(['new']);

    cleanup();
    render({
      field: field({ type: 'secret', label: '令牌', sensitive: true }),
      value: undefined,
    });
    expect(byLabel('令牌').placeholder).toBe(MASK);
    cleanup();
    render({
      field: field({ type: 'secret', label: '令牌', sensitive: true }),
      value: 'typed',
    });
    expect(byLabel('令牌').value).toBe('typed');
    expect(byLabel('令牌').getAttribute('placeholder')).toBeNull();
    cleanup();
    render({ field: field({ type: 'secret', label: '令牌' }), value: '***' });
    expect(byLabel('令牌').value).toBe('***');
  });

  it('string-list：逗号分隔输入，回传去空白去空项的数组', () => {
    const wrapper = render({
      field: field({ type: 'string-list', label: '标签' }),
      value: ['a', 'b'],
    });
    const input = byLabel('标签');
    expect(input.value).toBe('a, b');
    expect(input.placeholder).toBe('逗号分隔');
    typeInto(input, ' x ,, y,');
    typeInto(input, '');
    expect(changes(wrapper)).toEqual([['x', 'y'], []]);

    cleanup();
    render({
      field: field({ type: 'string-list', label: '标签' }),
      value: 'a',
    });
    expect(byLabel('标签').value).toBe('');
  });
});

describe('SchemaField 数组编辑', () => {
  it('字符串数组：逐行编辑、删除、添加空行', () => {
    const wrapper = render({
      field: field({ type: 'array', label: '白名单' }),
      value: ['a', 'b'],
    });
    expect(byLabel('白名单 第 1 行').value).toBe('a');
    expect(byLabel('白名单 第 1 行').className).toContain('h-8 text-xs');
    expect(byLabel('白名单 第 2 行').value).toBe('b');
    typeInto(byLabel('白名单 第 2 行'), 'c');
    userClick(byLabel('删除 白名单 第 1 行'));
    userClick(button('添加一行'));
    expect(changes(wrapper)).toEqual([['a', 'c'], ['b'], ['a', 'b', '']]);
    expect(byLabel('删除 白名单 第 1 行').textContent?.trim()).toBe('×');
    expect(button('添加一行').className).toContain('h-8 w-full text-xs');
  });

  it('数字数组：空串回传 null，添加行补 null；非数字行显示为空', () => {
    const wrapper = render({
      field: field({ type: 'array', label: '端口' }),
      value: [1, 'x'],
    });
    expect(byLabel('端口 第 1 行').type).toBe('number');
    expect(byLabel('端口 第 1 行').value).toBe('1');
    expect(byLabel('端口 第 2 行').value).toBe('');
    typeInto(byLabel('端口 第 1 行'), '');
    typeInto(byLabel('端口 第 2 行'), '7');
    userClick(button('添加一行'));
    expect(changes(wrapper)).toEqual([
      [null, 'x'],
      [1, 7],
      [1, 'x', null],
    ]);
  });

  it('布尔数组：每行一个开关，添加行补 false', () => {
    const wrapper = render({
      field: field({ type: 'array', label: '开关组' }),
      value: [true, false],
    });
    expect(byLabel('开关组 第 1 行').getAttribute('aria-checked')).toBe('true');
    expect(byLabel('开关组 第 2 行').getAttribute('aria-checked')).toBe(
      'false',
    );
    userClick(byLabel('开关组 第 2 行'));
    userClick(button('添加一行'));
    expect(changes(wrapper)).toEqual([
      [true, true],
      [true, false, false],
    ]);
  });

  it('空数组：元素类型取默认值；值不是数组时按空数组处理；标签回退到 key', () => {
    const wrapper = render({
      field: field({ type: 'array', default: [5] }),
      value: 'oops',
    });
    expect(queryAll('input')).toHaveLength(0);
    userClick(button('添加一行'));
    expect(changes(wrapper)).toEqual([[null]]);

    cleanup();
    render({ field: field({ type: 'array' }), value: ['x'] });
    expect(byLabel('a.b 第 1 行').value).toBe('x');
    expect(byLabel('删除 a.b 第 1 行')).toBeTruthy();
  });
});

describe('SchemaField 键值编辑', () => {
  it('逐行编辑键与值：值按 true/false/数字转型，空键行不回传', () => {
    const wrapper = render({
      field: field({ type: 'record', label: '环境' }),
      value: { A: 1, B: null },
    });
    expect(byLabel('环境 键 1').value).toBe('A');
    expect(byLabel('环境 键 1').placeholder).toBe('键');
    expect(byLabel('环境 键 1').className).toContain(
      'h-8 flex-[0_1_45%] text-xs',
    );
    expect(byLabel('环境 值 1').value).toBe('1');
    expect(byLabel('环境 值 1').placeholder).toBe('值');
    expect(byLabel('环境 值 1').className).toContain('h-8 flex-1 text-xs');
    expect(byLabel('环境 值 2').value).toBe('');

    typeInto(byLabel('环境 值 1'), 'true');
    typeInto(byLabel('环境 键 2'), ' C ');
    userClick(button('添加一行'));
    expect(changes(wrapper)).toEqual([
      { A: true, B: '' },
      { A: true, C: '' },
      { A: true, C: '' },
    ]);
  });

  it('删除行回传剩余键值；空行在本地保留直到填键', async () => {
    const wrapper = render({
      field: field({ type: 'record', label: '环境' }),
      value: { A: 1, B: 2 },
    });
    userClick(button('添加一行'));
    await settle(0);
    expect(byLabel('环境 键 3').value).toBe('');
    typeInto(byLabel('环境 值 3'), '9');
    typeInto(byLabel('环境 键 3'), 'Z');
    userClick(byLabel('删除 环境 第 1 行'));
    await settle(0);
    expect(changes(wrapper)).toEqual([
      { A: 1, B: 2 },
      { A: 1, B: 2 },
      { A: 1, B: 2, Z: 9 },
      { B: 2, Z: 9 },
    ]);
    expect(byLabel('环境 键 1').value).toBe('B');
    expect(query('[aria-label="环境 键 3"]')).toBeNull();
  });

  it('外部值变化且与本地行不一致时重建行；一致时保留本地空行', async () => {
    const wrapper = render({
      field: field({ type: 'record', label: '环境' }),
      value: { A: 1 },
    });
    userClick(button('添加一行'));
    await settle(0);
    await wrapper.setProps({ value: { A: 1 } });
    expect(query('[aria-label="环境 键 2"]')).not.toBeNull();

    await wrapper.setProps({ value: { X: 'y' } });
    expect(byLabel('环境 键 1').value).toBe('X');
    expect(byLabel('环境 值 1').value).toBe('y');
    expect(query('[aria-label="环境 键 2"]')).toBeNull();

    await wrapper.setProps({ value: [1] });
    expect(query('[aria-label="环境 键 1"]')).toBeNull();
  });
});

describe('SchemaField 对象与未知类型', () => {
  it('object：JSON 文本框，合法才回传；非法提示"JSON 格式不对"且不回传', async () => {
    const wrapper = render({
      field: field({ type: 'object', label: '高级' }),
      value: { a: 1 },
    });
    const area = byLabel<HTMLTextAreaElement>('JSON 值');
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.className).toContain('min-h-[64px] font-mono text-xs');
    expect(area.value).toBe('{\n  "a": 1\n}');
    expect(area.placeholder).toBe('{\n  "a": 1\n}');

    typeInto(area, '{"a":');
    await settle(0);
    expect(errorLines()).toEqual(['JSON 格式不对']);
    expect(changes(wrapper)).toEqual([]);
    expect(byLabel<HTMLTextAreaElement>('JSON 值').value).toBe('{"a":');

    typeInto(byLabel<HTMLTextAreaElement>('JSON 值'), '{"a":2}');
    await settle(0);
    expect(errorLines()).toEqual([]);
    expect(changes(wrapper)).toEqual([{ a: 2 }]);
  });

  it('object：外部值变化时重排文本并清除非法提示；错误只在编辑器内显示一次', async () => {
    const wrapper = render({
      field: field({ type: 'object', label: '高级' }),
      value: { a: 1 },
      error: '后端拒绝',
    });
    expect(errorLines()).toEqual(['后端拒绝']);
    typeInto(byLabel<HTMLTextAreaElement>('JSON 值'), 'oops');
    await settle(0);
    expect(errorLines()).toEqual(['JSON 格式不对', '后端拒绝']);

    await wrapper.setProps({ value: { a: 2 } });
    expect(byLabel<HTMLTextAreaElement>('JSON 值').value).toBe(
      '{\n  "a": 2\n}',
    );
    expect(errorLines()).toEqual(['后端拒绝']);

    await wrapper.setProps({ value: undefined });
    expect(byLabel<HTMLTextAreaElement>('JSON 值').value).toBe('');
    expect(byLabel<HTMLTextAreaElement>('JSON 值').placeholder).toBe('');
  });

  it('object + sensitive：原样文本框，掩码显示为空，输入回传原始文本，不显示错误行', () => {
    const wrapper = render({
      field: field({ type: 'object', label: '凭据', sensitive: true }),
      value: '***',
      error: 'JSON 格式不对',
    });
    const area = byLabel<HTMLTextAreaElement>('凭据');
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.className).toContain('min-h-[64px] font-mono text-xs');
    expect(area.value).toBe('');
    expect(area.placeholder).toBe(MASK);
    expect(query('[aria-label="JSON 值"]')).toBeNull();
    expect(errorLines()).toEqual([]);
    typeInto(area, '{"k":');
    expect(changes(wrapper)).toEqual(['{"k":']);

    cleanup();
    render({
      field: field({ type: 'object', label: '凭据', sensitive: true }),
      value: { k: 'v' },
    });
    expect(byLabel<HTMLTextAreaElement>('凭据').value).toBe('{\n  "k": "v"\n}');
    cleanup();
    render({
      field: field({ type: 'object', label: '凭据', sensitive: true }),
      value: '{"k":',
    });
    expect(byLabel<HTMLTextAreaElement>('凭据').value).toBe('{"k":');
  });

  it('未知类型：退回 JSON 文本框保持可编辑；错误在编辑器内外各显示一次（同原版）', () => {
    const wrapper = render({
      field: field({ type: 'mystery', label: '未知' }),
      value: 'text',
      error: '后端拒绝',
    });
    const area = byLabel<HTMLTextAreaElement>('JSON 值');
    expect(area.value).toBe('"text"');
    expect(errorLines()).toEqual(['后端拒绝', '后端拒绝']);
    typeInto(area, '[1,2]');
    expect(changes(wrapper)).toEqual([[1, 2]]);
  });

  it('未知类型 + sensitive 掩码：占位提示保持原值', () => {
    render({
      field: field({ type: 'mystery', label: '未知', sensitive: true }),
      value: undefined,
    });
    expect(byLabel<HTMLTextAreaElement>('JSON 值').placeholder).toBe(MASK);
    expect(byLabel<HTMLTextAreaElement>('JSON 值').value).toBe('');
  });
});

describe('SchemaField 只读与禁用', () => {
  it('两级通配 key：只读展示，数组逐项格式化，带"复合结构"徽标，无任何控件', () => {
    const wrapper = render({
      field: field({
        key: 'models.providers.*.models.*.id',
        type: 'string',
        label: '模型 ID',
        unit: '个',
        applies: 'restart',
        description: '不会显示',
      }),
      value: ['a', 'b'],
    });
    expect(must('div.space-y-1 > div > span').textContent).toBe(
      '模型 ID（个）',
    );
    expect(texts('[data-slot="badge"]')).toEqual([
      '需重启',
      '复合结构，暂不支持编辑',
    ]);
    const pre = must('pre');
    expect(pre.textContent).toBe('a, b');
    expect(pre.className).toBe(
      'max-h-40 overflow-auto rounded-md border bg-muted/20 p-2 text-xs whitespace-pre-wrap break-all',
    );
    expect(queryAll('input, textarea, button')).toHaveLength(0);
    expect(query('span.truncate')).toBeNull();
    expect(wrapper.emitted('change')).toBeUndefined();
  });

  it('readOnly 标记：任何类型都只读展示；空值显示破折号，布尔显示是/否', () => {
    render({
      field: field({ type: 'boolean', label: '启用' }),
      value: true,
      readOnly: true,
    });
    expect(must('pre').textContent).toBe('是');
    expect(query('[role="switch"]')).toBeNull();

    cleanup();
    render({
      field: field({ type: 'number', label: '端口' }),
      value: undefined,
      readOnly: true,
    });
    expect(must('pre').textContent).toBe('—');

    cleanup();
    render({
      field: field({ key: 'a.*.b', type: 'string', label: '单通配' }),
      value: 'x',
    });
    expect(query('pre')).toBeNull();
    expect(byLabel('单通配').value).toBe('x');
  });

  it.each([
    ['string', 'x'],
    ['number', 1],
    ['secret', 'x'],
    ['int', 1],
    ['float', 1],
    ['string-list', ['a']],
  ] as const)('disabled：%s 输入框禁用', (type, value) => {
    render({ field: field({ type, label: '字段' }), value, disabled: true });
    expect(byLabel('字段').disabled).toBe(true);
  });

  it('disabled：开关、下拉、数组、键值、JSON、敏感对象全部禁用', async () => {
    render({
      field: field({ type: 'boolean', label: '字段' }),
      value: false,
      disabled: true,
    });
    expect(byLabel<HTMLButtonElement>('字段').disabled).toBe(true);

    cleanup();
    const select = render({
      field: field({ type: 'string', label: '字段', enum: ['a', 'b'] }),
      value: 'a',
      disabled: true,
    });
    userClick(byLabel('字段'));
    await settle();
    expect(queryAll('[role="option"]')).toHaveLength(0);
    expect(select.emitted('change')).toBeUndefined();

    cleanup();
    render({
      field: field({ type: 'array', label: '字段' }),
      value: ['a'],
      disabled: true,
    });
    expect(byLabel('字段 第 1 行').disabled).toBe(true);
    expect(byLabel<HTMLButtonElement>('删除 字段 第 1 行').disabled).toBe(true);
    expect(button('添加一行').disabled).toBe(true);

    cleanup();
    render({
      field: field({ type: 'record', label: '字段' }),
      value: { a: 1 },
      disabled: true,
    });
    expect(byLabel('字段 键 1').disabled).toBe(true);
    expect(byLabel('字段 值 1').disabled).toBe(true);
    expect(byLabel<HTMLButtonElement>('删除 字段 第 1 行').disabled).toBe(true);
    expect(button('添加一行').disabled).toBe(true);

    cleanup();
    render({
      field: field({ type: 'object', label: '字段' }),
      value: {},
      disabled: true,
    });
    expect(byLabel<HTMLTextAreaElement>('JSON 值').disabled).toBe(true);

    cleanup();
    render({
      field: field({ type: 'object', label: '字段', sensitive: true }),
      value: undefined,
      disabled: true,
    });
    expect(byLabel<HTMLTextAreaElement>('字段').disabled).toBe(true);
  });

  it.each(['string', 'number', 'secret'] as const)(
    'error：%s 标 aria-invalid 并在控件下方显示错误行',
    (type) => {
      render({
        field: field({ type, label: '字段' }),
        value: type === 'number' ? 1 : 'x',
        error: '不合法',
      });
      expect(byLabel('字段').getAttribute('aria-invalid')).toBe('true');
      expect(errorLines()).toEqual(['不合法']);
      expect(must('p.text-red-600').className).toBe(
        'text-xs text-red-600 dark:text-red-400',
      );
    },
  );

  it('error：开关、数组、键值、下拉只显示错误行', () => {
    for (const [type, value] of [
      ['boolean', true],
      ['array', ['a']],
      ['record', { a: 1 }],
      ['enum', 'a'],
      ['string-list', ['a']],
    ] as const) {
      render({ field: field({ type, label: '字段' }), value, error: '不合法' });
      expect(errorLines()).toEqual(['不合法']);
      expect(queryAll('[aria-invalid="true"]')).toHaveLength(0);
      cleanup();
    }
  });
});
