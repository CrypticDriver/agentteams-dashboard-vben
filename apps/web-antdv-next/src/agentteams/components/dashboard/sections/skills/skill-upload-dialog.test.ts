import type { Ref } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import * as skillHooks from '@/hooks/use-skill-center';
import { parseSkillPackage } from '@/lib/skill-package';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SkillUploadDialog from './skill-upload-dialog.vue';

// 原版 `skill-upload-dialog.test.tsx` 的 5 个用例 + 转写时补的用例（解析失败、
// 换文件、冲突确认、错误框、取消重置）。这里沿用原版做法把 hook 与解析函数换成
// 替身；上传之后列表是否真的出现新技能，在 `../resource-center-section.test.ts`
// 里用真实 hooks + 假服务端验。

const mockMutateAsync = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-skill-center', async () => {
  const { ref } = await import('vue');
  const isPending = ref(false);
  const isError = ref(false);
  const error = ref<Error | null>(null);
  return {
    useCreateSkill: () => ({
      mutateAsync: mockMutateAsync,
      isPending,
      isError,
      isSuccess: ref(false),
      error,
      reset: vi.fn(),
      data: ref(null),
    }),
    __state: { error, isError, isPending },
  };
});

vi.mock('@/lib/skill-package', () => ({
  parseSkillPackage: vi.fn(),
}));

const state = (
  skillHooks as unknown as {
    __state: {
      error: Ref<Error | null>;
      isError: Ref<boolean>;
      isPending: Ref<boolean>;
    };
  }
).__state;
const parseMock = vi.mocked(parseSkillPackage);

async function waitFor(check: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function findButton(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find((el) => clean(el) === name);
}

function button(name: string): HTMLButtonElement {
  const found = findButton(name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function selectFile(file: File): void {
  const input = must<HTMLInputElement>('input[type="file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

const mockFile = () =>
  new File(['test'], 'test.zip', { type: 'application/zip' });

async function selectAndParse(): Promise<void> {
  selectFile(mockFile());
  await settle(0);
  userClick(button('解析预览'));
  await waitFor(() => !button('上传').disabled, '上传按钮可用');
}

describe('SkillUploadDialog', () => {
  beforeEach(() => {
    state.isPending.value = false;
    state.isError.value = false;
    state.error.value = null;
    parseMock.mockReturnValue({
      skillName: 'test-skill',
      description: 'A test skill',
      files: [],
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders title when open', async () => {
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('上传技能包');
  });

  it('does not render when closed', async () => {
    mountBody(SkillUploadDialog, { open: false });
    await settle();
    expect(document.body.textContent?.trim()).toBe('');
  });

  it('disables upload button when no file selected', async () => {
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    expect(button('上传').disabled).toBe(true);
  });

  it('enables upload button after file and preview are ready', async () => {
    mockMutateAsync.mockResolvedValue({
      name: 'test-skill',
      description: 'Test',
      source: 'custom',
    });

    mountBody(SkillUploadDialog, { open: true });
    await settle();
    selectFile(mockFile());
    await settle(0);

    userClick(button('解析预览'));

    await waitFor(() => !button('上传').disabled, '上传按钮可用');
    expect(button('上传').disabled).toBe(false);
  });

  it('calls onSuccess callback when upload succeeds', async () => {
    const onSuccess = vi.fn();
    mockMutateAsync.mockResolvedValue({
      name: 'test-skill',
      description: 'Test',
      source: 'custom',
    });

    mountBody(SkillUploadDialog, { open: true, onSuccess });
    await settle();
    selectFile(mockFile());
    await settle(0);

    userClick(button('解析预览'));
    await waitFor(() => !button('上传').disabled, '上传按钮可用');

    userClick(button('上传'));

    await waitFor(() => onSuccess.mock.calls.length > 0, 'onSuccess 被调用');
    expect(onSuccess).toHaveBeenCalledOnce();
  });

  it('未选文件：显示拖拽提示；文件框只接受 .zip；选中后显示文件名与大小', async () => {
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    const text = clean(must('[role="dialog"]'));
    expect(text).toContain('技能包 (ZIP) *');
    expect(text).toContain('拖拽 ZIP 文件到此处，或点击选择');
    expect(text).toContain('须包含 SKILL.md（含 name / description 字段）');
    expect(must('input[type="file"]').getAttribute('accept')).toBe('.zip');
    expect(findButton('解析预览')).toBeUndefined();

    selectFile(new File([new Uint8Array(2048)], 'pack.zip'));
    await settle(0);
    expect(clean(must('[role="dialog"]'))).toContain('pack.zip');
    expect(clean(must('[role="dialog"]'))).toContain('2.0 KB');
    // 只选了文件、还没解析：上传仍禁用。
    expect(button('上传').disabled).toBe(true);
  });

  it('解析成功显示技能名称与描述；重新选文件会清掉预览并重新禁用上传', async () => {
    mountBody(SkillUploadDialog, { open: true, onSuccess: vi.fn() });
    await settle();
    await selectAndParse();

    const text = clean(must('[role="dialog"]'));
    expect(text).toContain('技能名称');
    expect(text).toContain('test-skill');
    expect(text).toContain('A test skill');
    expect(parseMock).toHaveBeenCalledTimes(1);
    expect(parseMock.mock.calls[0]?.[0]).toBeInstanceOf(Uint8Array);

    selectFile(new File(['other'], 'other.zip'));
    await settle(0);
    expect(clean(must('[role="dialog"]'))).not.toContain('A test skill');
    expect(button('上传').disabled).toBe(true);
  });

  it('解析失败：显示解析函数给的原因，没有预览，上传禁用；再次解析成功后原因消失', async () => {
    parseMock.mockImplementationOnce(() => {
      throw new Error('技能包缺少 SKILL.md 文件。');
    });
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    selectFile(mockFile());
    await settle(0);
    userClick(button('解析预览'));
    await waitFor(
      () => clean(must('[role="dialog"]')).includes('技能包缺少 SKILL.md'),
      '解析错误出现',
    );
    expect(clean(must('[role="dialog"]'))).not.toContain('技能名称');
    expect(button('上传').disabled).toBe(true);

    userClick(button('解析预览'));
    await waitFor(() => !button('上传').disabled, '上传按钮可用');
    expect(clean(must('[role="dialog"]'))).not.toContain('技能包缺少 SKILL.md');
  });

  it('解析抛出的不是 Error 时显示「技能包格式无效」', async () => {
    parseMock.mockImplementationOnce(() => {
      // oxlint-disable-next-line no-throw-literal -- 就是要走「抛出的不是 Error」的分支
      throw 'boom';
    });
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    selectFile(mockFile());
    await settle(0);
    userClick(button('解析预览'));
    await waitFor(
      () => clean(must('[role="dialog"]')).includes('技能包格式无效'),
      '兜底文案出现',
    );
    expect(button('上传').disabled).toBe(true);
  });

  it('上传时带上文件与 overwrite=false；上传中按钮显示「上传中...」并禁用', async () => {
    mockMutateAsync.mockResolvedValue({ name: 'test-skill', source: 'custom' });
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    await selectAndParse();

    userClick(button('上传'));
    await settle();
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    const variables = mockMutateAsync.mock.calls[0]?.[0] as {
      file: File;
      overwrite: boolean;
    };
    expect(variables.file.name).toBe('test.zip');
    expect(variables.overwrite).toBe(false);

    state.isPending.value = true;
    await settle(0);
    expect(button('上传中...').disabled).toBe(true);
  });

  it('同名冲突：弹出「技能已存在」确认并发 conflict；点「覆盖上传」以 overwrite=true 重传后发 success', async () => {
    const onSuccess = vi.fn();
    const onConflict = vi.fn();
    mockMutateAsync
      .mockResolvedValueOnce({
        success: false,
        conflict: true,
        name: 'test-skill',
        description: 'old',
        source: 'custom',
        version: '1.0.0',
      })
      .mockResolvedValueOnce({
        success: true,
        name: 'test-skill',
        description: 'A test skill',
        source: 'custom',
      });
    mountBody(SkillUploadDialog, { open: true, onConflict, onSuccess });
    await settle();
    await selectAndParse();

    userClick(button('上传'));
    await waitFor(() => query('[role="alertdialog"]') !== null, '冲突确认出现');
    const confirm = clean(must('[role="alertdialog"]'));
    expect(confirm).toContain('技能已存在');
    expect(confirm).toContain('技能 test-skill 已存在（版本 1.0.0）。');
    expect(confirm).toContain('上传新版本将覆盖已有技能的所有文件。是否继续？');
    expect(onConflict).toHaveBeenCalledTimes(1);
    expect(onConflict.mock.calls[0]?.[0]).toMatchObject({
      conflict: true,
      name: 'test-skill',
    });
    expect(onSuccess).not.toHaveBeenCalled();

    userClick(button('覆盖上传'));
    await waitFor(() => onSuccess.mock.calls.length > 0, 'success 发出');
    expect(mockMutateAsync).toHaveBeenCalledTimes(2);
    expect(mockMutateAsync.mock.calls[1]?.[0]).toMatchObject({
      overwrite: true,
    });
    expect(onSuccess.mock.calls[0]?.[0]).toMatchObject({
      name: 'test-skill',
      success: true,
    });
    await waitFor(() => query('[role="alertdialog"]') === null, '确认框关闭');
  });

  it('冲突确认里点「取消」：不重传，上传弹窗与已选文件保留；已存在技能没有版本时不显示版本括号', async () => {
    const onSuccess = vi.fn();
    mockMutateAsync.mockResolvedValueOnce({
      success: false,
      conflict: true,
      name: 'test-skill',
      description: '',
      source: 'custom',
    });
    mountBody(SkillUploadDialog, { open: true, onSuccess });
    await settle();
    await selectAndParse();
    userClick(button('上传'));
    await waitFor(() => query('[role="alertdialog"]') !== null, '冲突确认出现');
    expect(clean(must('[role="alertdialog"]'))).toContain(
      '技能 test-skill 已存在。',
    );

    const cancel = must<HTMLButtonElement>(
      '[role="alertdialog"] [data-slot="alert-dialog-cancel"]',
    );
    userClick(cancel);
    await waitFor(() => query('[role="alertdialog"]') === null, '确认框关闭');
    expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(clean(must('[role="dialog"]'))).toContain('test.zip');
    expect(button('上传').disabled).toBe(false);
  });

  it('上传失败：错误由 mutation 状态显示（有原因显示原因，没有显示「上传失败」），不发 success', async () => {
    const onSuccess = vi.fn();
    mockMutateAsync.mockRejectedValue(new Error('上传技能失败: 403 '));
    mountBody(SkillUploadDialog, { open: true, onSuccess });
    await settle();
    await selectAndParse();
    userClick(button('上传'));
    await settle();

    state.isError.value = true;
    state.error.value = new Error('上传技能失败: 403 ');
    await settle(0);
    expect(clean(must('[role="dialog"]'))).toContain('上传技能失败: 403');
    state.error.value = null;
    await settle(0);
    expect(clean(must('[role="dialog"]'))).toContain('上传失败');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('点「取消」：发 update:open(false) 并清掉已选文件与预览', async () => {
    const wrapper = mountBody(SkillUploadDialog, { open: true });
    await settle();
    await selectAndParse();

    userClick(button('取消'));
    await settle(0);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
    // 父组件没把 open 收回去时弹窗还在，能看到表单已回到初始状态。
    const text = clean(must('[role="dialog"]'));
    expect(text).toContain('拖拽 ZIP 文件到此处，或点击选择');
    expect(text).not.toContain('A test skill');
    expect(button('上传').disabled).toBe(true);
  });

  it('拖拽：拖入时高亮，放下文件后等同于选择文件', async () => {
    mountBody(SkillUploadDialog, { open: true });
    await settle();
    const zone = must('[role="dialog"] .border-dashed');
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    zone.dispatchEvent(over);
    await settle(0);
    expect(over.defaultPrevented).toBe(true);
    expect(zone.className).toContain('border-primary bg-primary/5');

    zone.dispatchEvent(new Event('dragleave', { bubbles: true }));
    await settle(0);
    expect(zone.className).not.toContain('bg-primary/5');

    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File(['x'], 'dropped.zip')] },
    });
    zone.dispatchEvent(drop);
    await settle(0);
    expect(drop.defaultPrevented).toBe(true);
    expect(clean(must('[role="dialog"]'))).toContain('dropped.zip');
  });
});
