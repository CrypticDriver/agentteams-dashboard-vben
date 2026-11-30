import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  settle,
  userClick,
} from '../_shared/test-helpers';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './index';

const components = {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
};

function mountAlert(config: { veto?: boolean } = {}) {
  const open = ref(false);
  const log: string[] = [];
  mountHost({
    components,
    setup: () => ({
      log,
      onConfirm(event: MouseEvent) {
        log.push('confirm');
        if (config.veto) event.preventDefault();
      },
      open,
    }),
    template: `
        <AlertDialog v-model:open="open">
          <AlertDialogTrigger><button data-testid="trigger">删除</button></AlertDialogTrigger>
          <AlertDialogContent data-testid="content">
            <AlertDialogHeader>
              <AlertDialogTitle>确认删除？</AlertDialogTitle>
              <AlertDialogDescription>此操作不可撤销。</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel @click="log.push('cancel')">取消</AlertDialogCancel>
              <AlertDialogAction class="bg-destructive" @click="onConfirm">删除</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>`,
  });
  return { log, open };
}

afterEach(cleanup);

describe('AlertDialog', () => {
  it('Trigger 打开；role=alertdialog，标题 / 描述关联，焦点落在取消按钮', async () => {
    const { open } = mountAlert();
    expect(query('[data-testid="content"]')).toBeNull();
    userClick(must('[data-testid="trigger"]'));
    await settle();

    expect(open.value).toBe(true);
    const content = must('[data-testid="content"]');
    expect(content.getAttribute('role')).toBe('alertdialog');
    expect(content.dataset.slot).toBe('alert-dialog-content');
    expect(content.dataset.state).toBe('open');
    expect(content.closest('.at-root')).not.toBeNull();
    expect(content.getAttribute('aria-labelledby')).toBe(
      must('[data-slot="alert-dialog-title"]').id,
    );
    expect(content.getAttribute('aria-describedby')).toBe(
      must('[data-slot="alert-dialog-description"]').id,
    );
    // AlertDialog 没有右上角关闭按钮
    expect(query('[data-slot="alert-dialog-close"]')).toBeNull();
    expect(document.activeElement).toBe(
      must('[data-slot="alert-dialog-cancel"]'),
    );
    expect(must('[data-slot="alert-dialog-footer"]').className).toContain(
      'flex-wrap',
    );
  });

  it('确认：触发 click 后关闭', async () => {
    const { log, open } = mountAlert();
    open.value = true;
    await settle();
    const action = must('[data-slot="alert-dialog-action"]');
    expect(action.getAttribute('type')).toBe('button');
    expect(action.className).toContain('bg-destructive');
    userClick(action);
    await settle();

    expect(log).toEqual(['confirm']);
    expect(open.value).toBe(false);
    expect(query('[data-testid="content"]')).toBeNull();
  });

  it('取消：触发 click 后关闭', async () => {
    const { log, open } = mountAlert();
    open.value = true;
    await settle();
    userClick(must('[data-slot="alert-dialog-cancel"]'));
    await settle();

    expect(log).toEqual(['cancel']);
    expect(open.value).toBe(false);
  });

  it('click 里 preventDefault() 阻止自动关闭（异步确认）', async () => {
    const { log, open } = mountAlert({ veto: true });
    open.value = true;
    await settle();
    userClick(must('[data-slot="alert-dialog-action"]'));
    await settle();

    expect(log).toEqual(['confirm']);
    expect(open.value).toBe(true);
    expect(query('[data-testid="content"]')).not.toBeNull();
  });

  it('Esc 关闭；点遮罩不关闭', async () => {
    const { open } = mountAlert();
    open.value = true;
    await settle();

    const wrap = must('[data-testid="content"]').closest('.ant-modal-wrap');
    expect(wrap).not.toBeNull();
    if (wrap) userClick(wrap);
    await settle();
    expect(open.value).toBe(true);

    keydown(must('[data-slot="alert-dialog-cancel"]'), 'Escape');
    await settle();
    expect(open.value).toBe(false);
  });
});
