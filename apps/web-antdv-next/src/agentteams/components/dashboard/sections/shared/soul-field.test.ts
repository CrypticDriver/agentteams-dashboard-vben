import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WORKER_SOUL_LINE_BUDGET } from './soul-field';
import SoulField from './soul-field.vue';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mountField(initial = '', attrs = '') {
  const value = ref(initial);
  const changes: string[] = [];
  mountHost({
    components: { SoulField },
    setup: () => ({
      onChange(next: string) {
        changes.push(next);
        value.value = next;
      },
      value,
    }),
    template: `<SoulField :value="value" ${attrs} @update:value="onChange" />`,
  });
  return { changes, value };
}

function fileInput(): HTMLInputElement {
  return must<HTMLInputElement>('input[type="file"]');
}

function hints(): string[] {
  return queryAll('span.text-xs').map((span) =>
    (span.textContent ?? '').replaceAll(/\s+/g, ' ').trim(),
  );
}

async function upload(file: File): Promise<void> {
  const input = fileInput();
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [file],
  });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  // FileReader 是异步的：等它的 load / error 事件落地。
  await settle(50);
}

describe('SoulField', () => {
  it('缺省 placeholder / rows；键入即回写', async () => {
    const { changes } = mountField();
    const textarea = must<HTMLTextAreaElement>('textarea');
    expect(textarea.placeholder).toBe('Worker 人格描述（可选）');
    expect(textarea.getAttribute('rows')).toBe('3');
    expect(textarea.classList.contains('resize-y')).toBe(true);
    expect(fileInput().getAttribute('accept')).toBe('.md,.txt');
    expect(fileInput().classList.contains('hidden')).toBe(true);
    expect(hints()).toEqual([]);

    typeInto(textarea, '你是一名严谨的审稿人');
    await settle(0);
    expect(changes).toEqual(['你是一名严谨的审稿人']);
    expect(textarea.value).toBe('你是一名严谨的审稿人');
  });

  it('placeholder / rows 可改', () => {
    mountField('', 'placeholder="Manager 人格" :rows="8"');
    const textarea = must<HTMLTextAreaElement>('textarea');
    expect(textarea.placeholder).toBe('Manager 人格');
    expect(textarea.getAttribute('rows')).toBe('8');
  });

  it('超过行数预算给出提示但不阻断；刚好等于预算不提示', async () => {
    const atBudget = Array.from(
      { length: WORKER_SOUL_LINE_BUDGET },
      () => 'x',
    ).join('\n');
    const { value } = mountField(atBudget);
    expect(hints()).toEqual([]);

    value.value = `${atBudget}\ny`;
    await settle(0);
    expect(hints()).toEqual(['SOUL 建议 ≤150 行（当前 151 行）']);
    expect(must<HTMLTextAreaElement>('textarea').value).toBe(value.value);
  });

  it('上传按钮点一下等于点隐藏的文件输入框', () => {
    mountField();
    const click = vi.spyOn(fileInput(), 'click').mockImplementation(() => {});
    const button = must<HTMLButtonElement>('button');
    expect(button.textContent?.trim()).toBe('上传 SOUL 文件（.md/.txt）');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    button.click();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('上传 .md / .txt：内容写回 value，输入框被清空以便重复选同一个文件', async () => {
    const { changes } = mountField('旧内容');
    await upload(
      new File(['# SOUL\n第二行'], 'SOUL.MD', { type: 'text/markdown' }),
    );
    expect(changes).toEqual(['# SOUL\n第二行']);
    expect(must<HTMLTextAreaElement>('textarea').value).toBe('# SOUL\n第二行');
    expect(hints()).toEqual([]);
  });

  it('扩展名不对：报错且不读文件、不回写', async () => {
    const { changes } = mountField();
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    await upload(new File(['{}'], 'soul.json', { type: 'application/json' }));
    expect(read).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
    expect(hints()).toEqual(['仅支持 .md / .txt 文件']);
  });

  it('空文件：提示已忽略；随后上传成功会清掉错误', async () => {
    const { changes } = mountField();
    await upload(new File([''], 'empty.txt', { type: 'text/plain' }));
    expect(changes).toEqual([]);
    expect(hints()).toEqual(['文件读取为空，已忽略']);

    await upload(new File(['ok'], 'soul.txt', { type: 'text/plain' }));
    expect(changes).toEqual(['ok']);
    expect(hints()).toEqual([]);
  });

  it('读取失败：提示手动粘贴', async () => {
    const { changes } = mountField();
    vi.spyOn(FileReader.prototype, 'readAsText').mockImplementation(
      function (this: FileReader) {
        this.dispatchEvent(new Event('error'));
      },
    );
    await upload(new File(['x'], 'soul.txt', { type: 'text/plain' }));
    expect(changes).toEqual([]);
    expect(hints()).toEqual(['文件读取失败，请手动粘贴']);
    expect(query('span.text-red-600')).not.toBeNull();
  });
});
