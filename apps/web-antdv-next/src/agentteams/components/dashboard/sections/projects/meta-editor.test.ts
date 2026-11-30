import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  query,
  queryAll,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { toast } from '@/core/toast';
import { agentteamsApi } from '@/lib/agentteams-api';
import { MetaApiError } from '@/lib/meta-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { unsupportedMetaTargets } from './meta-editor';
import MetaEditorEntry from './meta-editor-entry.vue';

// 原版把 `@/components/ui/dialog` 整个替换成直出子节点的假件；这里用真弹层
// （传送到 body），所以一律在 document 上查询。

vi.mock('@/core/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    getProjectMeta: vi.fn(),
    getTaskMeta: vi.fn(),
    saveProjectMeta: vi.fn(),
    saveTaskMeta: vi.fn(),
  },
}));

const getProjectMeta = vi.mocked(agentteamsApi.getProjectMeta);
const saveProjectMeta = vi.mocked(agentteamsApi.saveProjectMeta);
const getTaskMeta = vi.mocked(agentteamsApi.getTaskMeta);

const wrappers: VueWrapper[] = [];

function render(props: Record<string, unknown>): VueWrapper {
  const wrapper = mount(MetaEditorEntry, {
    attachTo: document.body,
    props,
  });
  wrappers.push(wrapper);
  return wrapper;
}

function accName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

/** 等价于 `screen.queryAllByRole('button', { name })`。 */
function buttons(name: RegExp | string): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) =>
    typeof name === 'string' ? accName(el) === name : name.test(accName(el)),
  );
}

function getButton(name: RegExp | string): HTMLButtonElement {
  const found = buttons(name);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLButtonElement;
}

/** 等价于 `screen.queryAllByText`：按元素自身的文本节点匹配。 */
function byText(matcher: RegExp | string): HTMLElement[] {
  return queryAll('body *').filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    if (!own) return false;
    return typeof matcher === 'string' ? own === matcher : matcher.test(own);
  });
}

function textareaOf(label: string): HTMLTextAreaElement | null {
  return query<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
}

async function findTextarea(label: string): Promise<HTMLTextAreaElement> {
  return vi.waitFor(() => {
    const el = textareaOf(label);
    if (!el) throw new Error(`找不到输入框：${label}`);
    return el;
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  unsupportedMetaTargets.clear();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

function openEditor(id: string, title = '项目 P') {
  render({ kind: 'project', id, title });
  getButton(/编辑 meta/).click();
}

describe('MetaEditorEntry / MetaEditorModal', () => {
  it('GET 405（老 Controller）→ 静默关闭并隐藏入口', async () => {
    getProjectMeta.mockRejectedValueOnce(
      new MetaApiError('HTTP 405', 405, '/projects/p-405/meta'),
    );

    openEditor('p-405');

    await vi.waitFor(() => {
      expect(buttons(/编辑 meta/)).toHaveLength(0);
    });
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('GET 空 meta 显示 {}，并展示 ETag', async () => {
    getProjectMeta.mockResolvedValueOnce({ raw: '  ', etag: 'W/"e1"' });

    openEditor('p-empty');

    const textarea = await findTextarea('项目 meta JSON');
    expect(textarea.value).toBe('{}');
    expect(byText(/ETag: W\/"e1"/)).toHaveLength(1);
  });

  it('保存走 PUT + If-Match，成功后 toast + 刷新（onSaved）', async () => {
    getProjectMeta.mockResolvedValueOnce({ raw: '{"a":1}', etag: 'W/"v1"' });
    saveProjectMeta.mockResolvedValueOnce({ raw: '{"a":2}', etag: 'W/"v2"' });
    const onSaved = vi.fn();

    render({ kind: 'project', id: 'p-save', title: '项目 P', onSaved });
    getButton(/编辑 meta/).click();

    const textarea = await findTextarea('项目 meta JSON');
    expect(textarea.value).toBe('{\n  "a": 1\n}');
    typeInto(textarea, '{"a":2}');
    await vi.waitFor(() => expect(getButton('保存').disabled).toBe(false));
    getButton('保存').click();

    await vi.waitFor(() =>
      expect(saveProjectMeta).toHaveBeenCalledWith(
        'p-save',
        '{"a":2}',
        'W/"v1"',
      ),
    );
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith('meta 已保存');
  });

  it('409 → 保留编辑内容 + 提示「已被他人修改」，覆盖时用新 ETag 重发', async () => {
    getProjectMeta
      .mockResolvedValueOnce({ raw: '{"a":1}', etag: 'W/"v1"' })
      .mockResolvedValueOnce({ raw: '{"a":9}', etag: 'W/"v9"' });
    saveProjectMeta
      .mockRejectedValueOnce(
        new MetaApiError('HTTP 409: conflict', 409, '/x', 'conflict'),
      )
      .mockResolvedValueOnce({ raw: '{}', etag: 'W/"v10"' });

    openEditor('p-conflict');

    const textarea = await findTextarea('项目 meta JSON');
    typeInto(textarea, '{"mine":true}');
    await vi.waitFor(() => expect(getButton('保存').disabled).toBe(false));
    getButton('保存').click();

    await vi.waitFor(() => expect(byText(/已被他人修改/)).toHaveLength(1));
    // 冲突自动重读只换 ETag，不覆盖用户文本。
    await vi.waitFor(() =>
      expect(textareaOf('项目 meta JSON')?.value).toBe('{"mine":true}'),
    );
    expect(byText(/ETag: W\/"v9"/)).toHaveLength(1);

    getButton('覆盖').click();

    await vi.waitFor(() =>
      expect(saveProjectMeta).toHaveBeenLastCalledWith(
        'p-conflict',
        '{"mine":true}',
        'W/"v9"',
      ),
    );
  });

  it('非法 JSON 行内报错并禁止保存', async () => {
    getProjectMeta.mockResolvedValueOnce({ raw: '{}', etag: 'W/"v1"' });

    openEditor('p-invalid');

    const textarea = await findTextarea('项目 meta JSON');
    typeInto(textarea, '{bad');

    await vi.waitFor(() =>
      expect(byText('不是合法 JSON，无法保存')).toHaveLength(1),
    );
    expect(getButton('保存').disabled).toBe(true);
    expect(saveProjectMeta).not.toHaveBeenCalled();
  });

  it('数组 / 标量同样拒绝保存', async () => {
    getProjectMeta.mockResolvedValueOnce({ raw: '{}', etag: 'W/"v1"' });

    openEditor('p-array');

    const textarea = await findTextarea('项目 meta JSON');
    typeInto(textarea, '[1,2]');

    await vi.waitFor(() =>
      expect(byText('meta 必须是 JSON 对象（不接受数组/标量）')).toHaveLength(
        1,
      ),
    );
    expect(getButton('保存').disabled).toBe(true);
  });

  it('任务 meta 使用 getTaskMeta / saveTaskMeta 并透传 teamId', async () => {
    getTaskMeta.mockResolvedValueOnce({ raw: '{}', etag: 'W/"t1"' });
    vi.mocked(agentteamsApi.saveTaskMeta).mockResolvedValueOnce({
      raw: '{"x":1}',
      etag: 'W/"t2"',
    });

    render({ kind: 'task', id: 'task-1', title: 'T1', teamId: 'biz-team' });
    getButton(/编辑 meta/).click();

    const textarea = await findTextarea('任务 meta JSON');
    expect(getTaskMeta).toHaveBeenCalledWith('task-1', 'biz-team');

    typeInto(textarea, '{"x":1}');
    await vi.waitFor(() => expect(getButton('保存').disabled).toBe(false));
    getButton('保存').click();

    await vi.waitFor(() =>
      expect(agentteamsApi.saveTaskMeta).toHaveBeenCalledWith(
        'task-1',
        '{"x":1}',
        'W/"t1"',
        'biz-team',
      ),
    );
  });
});
