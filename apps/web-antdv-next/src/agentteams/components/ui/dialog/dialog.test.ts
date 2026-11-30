import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './index';

// 弹窗防溢出容器的静态门（移植自原版 dialog.test.tsx）：
//   · DialogContent 自身必须是收敛容器：min-w-0 + 视口内 max-h + overflow-x-hidden
//     + overflow-y-auto 兜底 + 子项 min-w-0（grid 子项默认 min-width:auto 会把
//     长 alias / 长 placeholder / footer 按钮撑出白卡片）。
//   · DialogFooter 必须 flex-wrap，按钮行不得挤出卡片。
//   · 调用方不得在 DialogContent / AlertDialogContent 上写不受视口约束的
//     固定像素宽度（w-[900px] 这类）；要用 min(...) 或配一个 max-w- clamp。

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UI = path.resolve(HERE, '..');
const DASH = path.resolve(UI, '../dashboard');

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.vue') ? [full] : [];
  });
}

interface DialogTag {
  file: string;
  tag: string;
}

const CALLER_FILES = walk(DASH);

function collectDialogTags(): DialogTag[] {
  const files = [...CALLER_FILES, ...walk(path.join(UI, 'alert-dialog'))];
  const tags: DialogTag[] = [];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const pattern = /<(DialogContent|AlertDialogContent)([\s\S]{0,700}?)\/?>/g;
    for (const match of source.matchAll(pattern)) {
      tags.push({ file, tag: match[0] });
    }
  }
  return tags;
}

const components = {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
};

afterEach(cleanup);

describe('DialogContent 防溢出容器', () => {
  it('基础类收敛宽度并兜底纵向滚动', async () => {
    mountHost({
      components,
      template: `
          <Dialog open>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>容器</DialogTitle>
                <DialogDescription>检查基础类</DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>`,
    });
    await settle();

    const content = query('[data-slot="dialog-content"]');
    expect(content).not.toBeNull();
    const className = content?.className ?? '';
    expect(className).toContain('min-w-0');
    expect(className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(className).toContain('overflow-x-hidden');
    expect(className).toContain('overflow-y-auto');
    expect(className).toContain('[&>*]:min-w-0');
    expect(className).toContain('max-w-[calc(100%-2rem)]');
    expect(className).toContain('sm:max-w-lg');
  });

  it('DialogFooter 允许换行，按钮行不会挤出卡片', async () => {
    mountHost({
      components,
      template: `
          <Dialog open>
            <DialogContent>
              <DialogFooter data-testid="footer" />
            </DialogContent>
          </Dialog>`,
    });
    await settle();

    const footer = query('[data-slot="dialog-footer"]');
    const className = footer?.className ?? '';
    expect(footer?.dataset.testid).toBe('footer');
    expect(className).toContain('flex-wrap');
    expect(className).toContain('min-w-0');
  });

  it('调用方的 class 排在基础类之后并覆盖冲突项', async () => {
    mountHost({
      components,
      template: `
          <Dialog open>
            <DialogContent class="sm:max-w-3xl" data-testid="wide">
              <DialogTitle>宽</DialogTitle>
            </DialogContent>
          </Dialog>`,
    });
    await settle();

    const className = must('[data-testid="wide"]').className;
    expect(className).toContain('sm:max-w-3xl');
    expect(className).not.toContain('sm:max-w-lg');
  });
});

describe('弹窗宽度静态扫描', () => {
  it('调用方不使用不受视口约束的固定像素宽度', () => {
    const violations: string[] = [];
    for (const { file, tag } of collectDialogTags()) {
      for (const match of tag.matchAll(
        /(?<![\w-])((?:[a-z-]+:)?w-\[([^\]]+)\])/g,
      )) {
        const value = (match[2] ?? '').trim();
        if (/^\d+px$/.test(value)) {
          violations.push(`${path.relative(DASH, file)}: ${match[1]}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('固定宽度弹窗同时带有 max-w 或 min() 视口约束', () => {
    const violations: string[] = [];
    for (const { file, tag } of collectDialogTags()) {
      const hasWidthToken = /(?<![\w-])(?:[a-z-]+:)?w-\[[^\]]+\]/.test(tag);
      if (!hasWidthToken) continue;
      const clamped = /(?:[a-z-]+:)?max-w-|w-\[min\(/.test(tag);
      if (!clamped) {
        violations.push(`${path.relative(DASH, file)}: ${tag.trim()}`);
      }
    }
    expect(violations).toEqual([]);
  });

  // 调用方页面（components/dashboard/**/*.vue）由其它任务转写；一个都还没落地时
  // 这条无从断言，先跳过；页面落地后自动生效（原版阈值 40）。
  it.skipIf(CALLER_FILES.length === 0)(
    '扫描覆盖到实际调用方（防止正则失效后静默通过）',
    () => {
      expect(collectDialogTags().length).toBeGreaterThan(40);
    },
  );
});

describe('Dialog 行为', () => {
  function mountDialog() {
    const open = ref(false);
    mountHost({
      components,
      setup: () => ({ open }),
      template: `
          <Dialog v-model:open="open">
            <DialogTrigger><button data-testid="trigger">打开</button></DialogTrigger>
            <DialogContent data-testid="content">
              <DialogHeader>
                <DialogTitle>标题</DialogTitle>
                <DialogDescription>说明</DialogDescription>
              </DialogHeader>
              <input data-testid="field" />
              <DialogFooter>
                <DialogClose><button data-testid="cancel">取消</button></DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>`,
    });
    return open;
  }

  it('Trigger 点击打开，v-model:open 同步，内容带 role / aria 关联', async () => {
    const open = mountDialog();
    const trigger = must('[data-testid="trigger"]');
    expect(query('[data-testid="content"]')).toBeNull();
    expect(trigger.dataset.state).toBe('closed');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');

    userClick(trigger);
    await settle();

    expect(open.value).toBe(true);
    const content = must('[data-testid="content"]');
    expect(content.getAttribute('role')).toBe('dialog');
    expect(content.dataset.state).toBe('open');
    expect(trigger.dataset.state).toBe('open');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const title = must('[data-slot="dialog-title"]');
    const description = must('[data-slot="dialog-description"]');
    expect(content.getAttribute('aria-labelledby')).toBe(title.id);
    expect(content.getAttribute('aria-describedby')).toBe(description.id);
    // 弹层根带模块作用域类
    expect(content.closest('.at-root')).not.toBeNull();
  });

  it('打开后焦点进入内容里的第一个可聚焦元素', async () => {
    const open = mountDialog();
    open.value = true;
    await settle();

    expect(document.activeElement).toBe(must('[data-testid="field"]'));
  });

  it('DialogClose / 右上角关闭按钮 → update:open(false)', async () => {
    const open = mountDialog();
    open.value = true;
    await settle();
    userClick(must('[data-testid="cancel"]'));
    await settle();
    expect(open.value).toBe(false);
    expect(query('[data-testid="content"]')).toBeNull();

    open.value = true;
    await settle();
    const close = must('[data-slot="dialog-close"]');
    expect(close.getAttribute('type')).toBe('button');
    expect(close.textContent).toContain('Close');
    userClick(close);
    await settle();
    expect(open.value).toBe(false);
  });

  it('Esc 关闭', async () => {
    const open = mountDialog();
    open.value = true;
    await settle();
    keydown(must('[data-testid="field"]'), 'Escape');
    await settle();
    expect(open.value).toBe(false);
  });

  it('showCloseButton=false 不渲染关闭按钮；非受控 defaultOpen 生效', async () => {
    mountHost({
      components,
      template: `
          <Dialog default-open>
            <DialogContent :show-close-button="false" data-testid="content">
              <DialogTitle>标题</DialogTitle>
            </DialogContent>
          </Dialog>`,
    });
    await settle();
    expect(query('[data-testid="content"]')).not.toBeNull();
    expect(query('[data-slot="dialog-close"]')).toBeNull();
  });
});
