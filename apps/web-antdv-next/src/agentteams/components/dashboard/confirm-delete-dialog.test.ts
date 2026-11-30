import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import ConfirmDeleteDialog from './confirm-delete-dialog.vue';

afterEach(cleanup);

function mountDialog(initial: { isLoading?: boolean } = {}) {
  const target = ref<null | string>('alice');
  const isLoading = ref(initial.isLoading ?? false);
  const log: string[] = [];
  mountHost({
    components: { ConfirmDeleteDialog },
    setup: () => ({
      isLoading,
      onConfirm: () => log.push('confirm'),
      onOpenChange(open: boolean) {
        log.push(`open:${open}`);
        if (!open) target.value = null;
      },
      target,
    }),
    template: `
      <ConfirmDeleteDialog
        :open="!!target"
        resource-type=" Worker"
        :item-name="target ?? ''"
        :is-loading="isLoading"
        @update:open="onOpenChange"
        @confirm="onConfirm"
      />`,
  });
  return { isLoading, log, target };
}

describe('ConfirmDeleteDialog', () => {
  it('打开时显示标题与带资源类型 / 名称的说明', async () => {
    mountDialog();
    await settle();
    const dialog = must('[role="alertdialog"]');
    expect(
      dialog.querySelector('[data-slot="alert-dialog-title"]')?.textContent,
    ).toBe('确认删除');
    expect(
      dialog
        .querySelector('[data-slot="alert-dialog-description"]')
        ?.textContent?.trim(),
    ).toBe('确定要删除 Worker "alice" 吗？此操作不可撤销。');
    const action = must<HTMLButtonElement>('[data-slot="alert-dialog-action"]');
    expect(action.textContent?.trim()).toBe('删除');
    expect(action.className.split(' ')).toContain('bg-destructive');
    expect(action.className.split(' ')).toContain(
      'text-destructive-foreground',
    );
    expect(must('[data-slot="alert-dialog-cancel"]').textContent?.trim()).toBe(
      '取消',
    );
  });

  it('点「删除」：先发 confirm，再请求关闭', async () => {
    const { log, target } = mountDialog();
    await settle();
    userClick(must('[data-slot="alert-dialog-action"]'));
    await settle();
    expect(log).toEqual(['confirm', 'open:false']);
    expect(target.value).toBeNull();
    await settle(400);
    expect(query('[role="alertdialog"]')).toBeNull();
  });

  it('点「取消」：只请求关闭，不发 confirm', async () => {
    const { log } = mountDialog();
    await settle();
    userClick(must('[data-slot="alert-dialog-cancel"]'));
    await settle();
    expect(log).toEqual(['open:false']);
  });

  it('isLoading：两个按钮都禁用，主按钮文案变「删除中...」', async () => {
    const { log } = mountDialog({ isLoading: true });
    await settle();
    const action = must<HTMLButtonElement>('[data-slot="alert-dialog-action"]');
    const cancel = must<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]');
    expect(action.disabled).toBe(true);
    expect(cancel.disabled).toBe(true);
    expect(action.textContent?.trim()).toBe('删除中...');
    action.click();
    cancel.click();
    await settle();
    expect(log).toEqual([]);
  });
});
