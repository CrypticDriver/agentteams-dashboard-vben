import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  COLUMN_TRACK,
  columnsFor,
  effectiveLayoutMode,
  listGrid,
  panesFor,
} from './files-model';

// 触屏 / 鼠标 / 横竖屏 / 深浅色适配的静态门（移植自原版 lib/ux-adapt.test.ts）。
//
// 口径说明（与原版一致）：
//   · 44px 契约落在 UI 原子层（Button / SelectTrigger / SelectItem / Input /
//     对话框关闭按钮），页面层不得用无前缀（触控层）的 h-1~h-7 / size-1~size-8
//     把命中区压回去；`sm:` / `md:` 前缀的收缩是桌面视觉密度，允许。
//   · 树展开箭头这类「24px 视觉 + after: 伪元素扩到 44」的写法走白名单。
//   · 颜色只准语义 token（--color-status-* / background / muted / border），
//     禁止具体色板（amber/emerald/red-N/sky/violet）与 #fff/#000/bg-white/gray-*。
//
// 与原版扫描方式的差别（因为源码从 .tsx 变成了 .vue）：
//   · 原版一个 `foo.tsx` 在目标里是 `foo.vue` + 伴生 `foo.ts` + 子组件
//     `foo-<sub>.vue`（PORTING-GUIDE §1），这里按这条规则把它们当成一组一起扫。
//   · 标签类断言只看 SFC 的 <template>；`className=` 换成 `class=` / `:class=`，
//     `:class` 里引用的字符串常量（同组文件里的 `const x = '...'`）会被展开。
//   · UI 原子从单文件变成了目录（`ui/button/` 等），断言跟到实际承载类名的文件。

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..');
const DASH = path.join(SRC, 'components/dashboard');
const UI = path.join(SRC, 'components/ui');

/** 原版 AUDITED 清单，去掉了 `.tsx` 后缀。 */
const AUDITED = [
  'sections/workers/worker-drawer',
  'sections/workers/worker-qwen-code-bridge-card',
  'sections/files-section',
  'sections/files/file-detail',
  'sections/files/file-drop-target',
  'sections/files/file-search-results',
  'sections/files/file-views',
  'sections/files/files-dialogs',
  'sections/files/trash-dialog',
  'sections/files/upload-panel',
  'sections/teams/team-drawer',
  'sections/teams/team-skills-panel',
  'sections/humans/human-drawer',
  'sections/humans/human-access-dialog',
  'sections/humans/human-create-dialog',
  'sections/humans/human-delete-dialog',
  'sections/humans/human-detail-dialog',
  'sections/humans/human-edit-dialog',
  'sections/humans/human-model-access-dialog',
  'sections/humans/human-quota-dialog',
  'sections/humans/human-workspace-access-dialog',
  'sections/humans/team-access-field',
  'sections/shared/member-picker',
  'settings/backend-tab',
  'sections/projects/meta-editor',
];

interface PortedFile {
  rel: string;
  source: string;
}

function readAt(dir: string, rel: string): string {
  return fs.readFileSync(path.join(dir, rel), 'utf8');
}

/** 原版 `<stem>.tsx` 在目标里对应的全部文件：`<stem>.vue`、伴生 `<stem>.ts`、子组件 `<stem>-<sub>.vue`。 */
function ported(stem: string): PortedFile[] {
  const dir = path.dirname(stem);
  const base = path.basename(stem);
  return fs
    .readdirSync(path.join(DASH, dir))
    .filter(
      (name) =>
        name === `${base}.vue` ||
        name === `${base}.ts` ||
        (name.startsWith(`${base}-`) && name.endsWith('.vue')),
    )
    .toSorted()
    .map((name) => {
      const rel = path.join(dir, name);
      return { rel, source: readAt(DASH, rel) };
    });
}

/** 同组文件拼在一起的全文（对应原版的 `read('<stem>.tsx')`）。 */
function read(stem: string): string {
  return ported(stem)
    .map((file) => file.source)
    .join('\n');
}

/** SFC 的模板部分；不是 SFC（伴生 `.ts`）返回空串。 */
function templateOf(file: PortedFile): string {
  if (!file.rel.endsWith('.vue')) return '';
  const start = file.source.indexOf('<template');
  const end = file.source.lastIndexOf('</template>');
  return start === -1 || end === -1 ? '' : file.source.slice(start, end);
}

/** 同组文件里的字符串常量（`const x = '...'`），供 `:class="x"` 展开。 */
function stringConstants(files: PortedFile[]): Map<string, string> {
  const constants = new Map<string, string>();
  const pattern =
    /const\s+(\w+)\s*=\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`([^`]*)`)/g;
  for (const file of files) {
    for (const match of file.source.matchAll(pattern)) {
      const name = match[1];
      const literal = match[2] ?? match[3] ?? match[4];
      if (name !== undefined && literal !== undefined) {
        constants.set(name, literal);
      }
    }
  }
  return constants;
}

/** 取某标签名的所有「开标签」文本：引号 / {} 内的 `>` 不算结束。 */
function openingTags(source: string, tag: string): string[] {
  const needle = `<${tag}`;
  const out: string[] = [];
  let index = source.indexOf(needle);
  while (index !== -1) {
    const boundary = source[index + needle.length];
    if (boundary !== undefined && /[\s/>]/.test(boundary)) {
      let cursor = index + needle.length;
      let quote: null | string = null;
      let braces = 0;
      for (; cursor < source.length; cursor += 1) {
        const ch = source[cursor];
        if (quote) {
          if (ch === quote) quote = null;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
          quote = ch;
          continue;
        }
        if (ch === '{') braces += 1;
        else if (ch === '}') braces -= 1;
        else if (ch === '>' && braces === 0) break;
      }
      out.push(source.slice(index, cursor + 1));
    }
    index = source.indexOf(needle, index + needle.length);
  }
  return out;
}

/** 开标签里出现的全部类名文本：`class="..."` 原样，`:class="..."` 取整个表达式并展开其中引用的字符串常量。 */
function classNames(
  tag: string,
  constants: ReadonlyMap<string, string> = new Map(),
): string {
  const parts: string[] = [];
  for (const match of tag.matchAll(/\sclass="([^"]*)"/g)) {
    parts.push(match[1] ?? '');
  }
  for (const match of tag.matchAll(/\s(?::|v-bind:)class="([^"]*)"/g)) {
    const expression = match[1] ?? '';
    parts.push(expression);
    for (const identifier of expression.match(/[A-Z_$][\w$]*/gi) ?? []) {
      const literal = constants.get(identifier);
      if (literal !== undefined) parts.push(literal);
    }
  }
  return parts.join(' ');
}

/** 触控层（不带 sm: / md: / max- / dark: 前缀）的高度类。 */
function touchHeightTokens(classes: string): string[] {
  return classes
    .split(/[\s"'`,()]+/)
    .filter((token) => token !== '' && !token.includes(':'))
    .filter((token) => /^h-\d+$/.test(token) || /^size-\d+$/.test(token));
}

const UNDERSIZED = /^(?:h-[1-7]|size-[1-8])$/;
const HIT_AREA_ESCAPE = /min-h-11|h-11|size-11|after:-inset/;

/** 一组文件里把命中区压到 44 以下的 Button / button / SelectTrigger。 */
function undersizedControls(files: PortedFile[]): string[] {
  const constants = stringConstants(files);
  const violations: string[] = [];
  for (const file of files) {
    const template = templateOf(file);
    for (const tag of ['Button', 'button', 'SelectTrigger']) {
      for (const block of openingTags(template, tag)) {
        const classes = classNames(block, constants);
        if (HIT_AREA_ESCAPE.test(classes)) continue;
        const undersized = touchHeightTokens(classes).filter((token) =>
          UNDERSIZED.test(token),
        );
        if (undersized.length > 0) {
          violations.push(`${file.rel} <${tag}> ${undersized.join(' ')}`);
        }
      }
    }
  }
  return violations;
}

describe('扫描器自检（目标新增：确认改写后的扫描认得 Vue 写法，不是空扫）', () => {
  it('静态 class、:class 表达式、常量引用里的压小写法都能抓到；sm: 前缀与白名单放行', () => {
    const sfc: PortedFile = {
      rel: 'demo.vue',
      source: [
        '<script setup lang="ts">',
        "const rowClass = 'flex size-6 items-center';",
        '</script>',
        '<template>',
        '  <Button',
        '    class="h-7 text-xs"',
        '    @click="count > 1 ? first() : second()"',
        '  >',
        '    a',
        '  </Button>',
        `  <Button :class="cn('size-8', active && 'bg-accent')" />`,
        '  <button :class="rowClass" />',
        '  <SelectTrigger :class="`h-6 w-full`" />',
        '  <Button class="h-9 sm:h-7" />',
        '  <Button class="size-8 min-h-11" />',
        '  <button class="size-6 after:absolute after:-inset-2.5" />',
        '  <Buttons class="h-7" />',
        '</template>',
      ].join('\n'),
    };
    expect(undersizedControls([sfc])).toEqual([
      'demo.vue <Button> h-7',
      'demo.vue <Button> size-8',
      'demo.vue <button> size-6',
      'demo.vue <SelectTrigger> h-6',
    ]);
  });
});

describe('UI 原子层：44px 触控契约', () => {
  it('Button 在窄屏保证 44×44（含 size="icon"），桌面回落视觉尺寸', () => {
    // 原版 ui/button.tsx 的 cva 基类 → 目标 ui/button/variants.ts。
    const button = readAt(UI, 'button/variants.ts');
    expect(button).toMatch(/min-h-11/);
    expect(button).toMatch(/min-w-11/);
    expect(button).toMatch(/sm:min-h-0/);
    expect(button).toMatch(/sm:min-w-0/);
  });

  it('SelectTrigger / SelectItem / Input 在窄屏保证 44 高', () => {
    // 原版 ui/select.tsx → 目标 ui/select/SelectTrigger.vue、SelectItem.vue。
    const trigger = readAt(UI, 'select/SelectTrigger.vue');
    // trigger：默认与 size="sm" 两个 data-size 分支都要有 44
    expect(trigger).toMatch(/flex min-h-11 w-fit/);
    expect(trigger).toMatch(/sm:data-\[size=sm\]:min-h-8/);
    // item：点选行同样 44
    expect(readAt(UI, 'select/SelectItem.vue')).toMatch(
      /flex min-h-11 w-full cursor-default/,
    );
    expect(readAt(UI, 'input/Input.vue')).toMatch(/flex h-9 min-h-11 w-full/);
  });

  it('对话框 / 抽屉关闭按钮为 44×44 且标题区让位', () => {
    // 原版 dialog.tsx / sheet.tsx 各写一个关闭按钮；目标两者共用
    // ui/_shared/overlay/OverlayContent.vue 里的那一个，由 showCloseButton 控制，
    // DialogContent / SheetContent 缺省打开它。
    const overlay = readAt(UI, '_shared/overlay/OverlayContent.vue');
    const closeButtons = openingTags(overlay, 'button').filter((block) =>
      block.includes('v-if="props.showCloseButton"'),
    );
    expect(closeButtons).toHaveLength(1);
    expect(closeButtons[0]).toMatch(/absolute top-2 right-2 flex size-11/);

    for (const rel of ['dialog/DialogContent.vue', 'sheet/SheetContent.vue']) {
      const content = readAt(UI, rel);
      expect(content).toMatch(
        /import OverlayContent from '\.\.\/_shared\/overlay\/OverlayContent\.vue'/,
      );
      expect(content).toMatch(/showCloseButton: true/);
      const usages = openingTags(content, 'OverlayContent');
      expect(usages).toHaveLength(1);
      expect(usages[0]).toContain(':show-close-button="props.showCloseButton"');
    }

    expect(readAt(UI, 'dialog/DialogHeader.vue')).toMatch(
      /gap-2 pr-10 text-center/,
    );
    expect(readAt(UI, 'sheet/SheetHeader.vue')).toMatch(/gap-1\.5 p-4 pr-12/);
  });

  it('下拉菜单项在窄屏 44 高（详情 / 重命名 / 删除等行内菜单）', () => {
    // 原版 ui/dropdown-menu.tsx 一个文件 → 目标 ui/dropdown-menu/ 目录下的各 SFC。
    const dir = path.join(UI, 'dropdown-menu');
    const menu = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.vue'))
      .toSorted()
      .map((name) => readAt(dir, name))
      .join('\n');
    expect(menu.match(/min-h-11/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    for (const name of [
      'DropdownMenuItem.vue',
      'DropdownMenuCheckboxItem.vue',
      'DropdownMenuRadioItem.vue',
    ]) {
      expect(readAt(dir, name)).toMatch(/min-h-11/);
    }
  });
});

describe('审计页：交互元素不得在触控层压回 44 以下', () => {
  it.each(AUDITED)('%s', (stem) => {
    const files = ported(stem);
    // 防空扫：文件被改名 / 挪走时这里先失败，而不是「没有违规」。
    expect(files.some((file) => file.rel.endsWith('.vue'))).toBe(true);

    expect(undersizedControls(files)).toEqual([]);
  });

  it('行内多个操作按钮间距 ≥8px（gap-2 起）', () => {
    // 原版 file-views.tsx 里列表、树两处操作列 → 目标各在自己的子组件里。
    for (const rel of [
      'sections/files/file-views-list-view.vue',
      'sections/files/file-views-tree-view.vue',
    ]) {
      expect(readAt(DASH, rel)).toMatch(/flex items-center justify-end gap-2/);
    }
    expect(read('sections/files/file-views')).not.toMatch(
      /flex items-center justify-end gap-1"/,
    );
  });

  it('图标按钮均带 aria-label', () => {
    const missing: string[] = [];
    for (const stem of AUDITED) {
      for (const file of ported(stem)) {
        for (const block of openingTags(templateOf(file), 'Button')) {
          if (!/size="icon"/.test(block)) continue;
          if (!/aria-label=/.test(block)) {
            missing.push(`${file.rel}: ${block.slice(0, 80)}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('横竖屏：375×812 / 812×375 契约', () => {
  it('团队抽屉窄屏 w-full，560px 只在 sm+ 生效', () => {
    const drawer = read('sections/teams/team-drawer');
    expect(drawer).toMatch(
      /w-full gap-0 overflow-x-hidden p-0 sm:w-\[560px\] sm:max-w-\[560px\]/,
    );
  });

  it('人员抽屉窄屏 w-full，480px 只在 sm+ 生效', () => {
    // SheetContent 在子组件 human-drawer-content.vue 里。
    const drawer = read('sections/humans/human-drawer');
    expect(drawer).toMatch(
      /w-full gap-0 overflow-x-hidden p-0 sm:max-w-\[480px\]/,
    );
  });

  it('Worker 抽屉与资源大弹窗窄屏全屏 + 内容独立滚动', () => {
    const drawer = read('sections/workers/worker-drawer');
    // 抽屉本体：窄屏全宽，sm+ 才收成 560
    expect(drawer).toMatch(/w-full max-w-none[^"]*sm:w-\[min\(92vw,560px\)\]/);
    // 新 Worker 抽屉：右侧全高、窄屏全宽、圆角归零；滚动移到内联详情面板。
    expect(drawer).toMatch(
      /left-auto right-0 top-0 h-full max-h-full w-full max-w-none[^"]*rounded-none/,
    );
    expect(read('sections/workers/worker-detail-panel')).toMatch(
      /min-h-0 flex-1 overflow-y-auto px-5 py-4/,
    );
  });

  it('文件详情浮层：抽屉形态留 92vw 上限，底部表单不留横向溢出', () => {
    const section = read('sections/files-section');
    expect(section).toMatch(/h-full w-\[420px\] max-w-\[92vw\]/);
    expect(section).toMatch(/max-h-\[85vh\] w-full rounded-t-xl/);
    // 工具条 / 搜索区一律 flex-wrap，375 下不出横向滚动
    expect(section).toMatch(/flex flex-wrap items-end justify-between gap-3/);
    expect(section).toMatch(
      /flex w-full min-w-0 flex-col gap-1 sm:w-\[280px\]/,
    );
  });

  it('长表单弹窗有高度上限与内部滚动（创建人员 / 回收站 / meta）', () => {
    expect(read('sections/humans/human-create-dialog')).toMatch(
      /max-h-\[90dvh\] overflow-y-auto/,
    );
    expect(read('sections/files/trash-dialog')).toMatch(
      /flex max-h-\[85vh\] flex-col/,
    );
    expect(read('sections/projects/meta-editor')).toMatch(
      /max-h-\[85vh\] overflow-y-auto/,
    );
    for (const stem of [
      'sections/humans/human-access-dialog',
      'sections/humans/human-model-access-dialog',
      'sections/humans/human-workspace-access-dialog',
    ]) {
      expect(read(stem)).toMatch(/max-h-\[6\dvh\][\s\S]{0,80}overflow-y-auto/);
    }
  });
});

describe('深色 / 浅色：只用语义色 token', () => {
  const FORBIDDEN =
    /\b(?:bg-white|text-black|gray-\d{2,3}|amber-\d{2,3}|emerald-\d{2,3}|red-\d{2,3}|sky-\d{2,3}|violet-\d{2,3}|green-\d{2,3}|blue-\d{2,3}|slate-\d{2,3})\b/g;
  const HEX_BLACK_WHITE = /#fff\b|#ffffff\b|#000\b|#000000\b/gi;

  it.each(AUDITED)('%s 不含具体色板 / #fff / #000', (stem) => {
    const files = ported(stem);
    expect(files.some((file) => file.rel.endsWith('.vue'))).toBe(true);
    const found: string[] = [];
    for (const file of files) {
      for (const hit of file.source.match(FORBIDDEN) ?? []) {
        found.push(`${file.rel}: ${hit}`);
      }
      for (const hit of file.source.match(HEX_BLACK_WHITE) ?? []) {
        found.push(`${file.rel}: ${hit}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('状态色走 --color-status-* 语义 token', () => {
    expect(read('sections/workers/worker-qwen-code-bridge-card')).toMatch(
      /text-status-waiting/,
    );
    expect(read('sections/teams/team-drawer')).toMatch(/text-status-done/);
    expect(read('settings/backend-tab')).toMatch(/text-status-failed/);
    expect(read('sections/files/upload-panel')).toMatch(/text-status-done/);
  });
});

describe('鼠标 / 键盘：可点行与焦点可见', () => {
  it('文件行 cursor-pointer + hover 与选中态区分 + focus-visible 环', () => {
    // 原版 file-views.tsx 的列表行、树行 → 目标两个子组件各自满足。
    for (const rel of [
      'sections/files/file-views-list-view.vue',
      'sections/files/file-views-tree-view.vue',
    ]) {
      const view = readAt(DASH, rel);
      expect(view).toMatch(
        /grid min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm/,
      );
      // 条件表达式写法不同（row.focused / props.focusedPath === row.path），两个分支的类名不变。
      expect(view).toMatch(/\? 'bg-primary\/10'\s*: 'hover:bg-accent\/40'/);
      expect(view).toMatch(
        /focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none/,
      );
    }
    expect(read('sections/files/file-views')).not.toMatch(
      /cursor-default items-center/,
    );
  });

  it('搜索结果行可点 + 焦点环', () => {
    // 行在子组件 file-search-results-row.vue 里。
    const results = read('sections/files/file-search-results');
    expect(results).toMatch(
      /grid min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm/,
    );
    expect(results).toMatch(/focus-visible:ring-2 focus-visible:ring-ring/);
  });

  it('复选框 / 开关命中区包到 44（文件三视图 + 技能矩阵 + peerMentions）', () => {
    const hitAreaLabels = (stem: string): string[] =>
      ported(stem).flatMap((file) =>
        openingTags(templateOf(file), 'label').filter((block) =>
          /\sclass="flex size-11 items-center justify-center"/.test(block),
        ),
      );
    expect(
      hitAreaLabels('sections/files/file-views').length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      hitAreaLabels('sections/teams/team-skills-panel').length,
    ).toBeGreaterThanOrEqual(1);
    // 团队设置已内联到 TeamSettingsPanel；drawer 只剩薄壳，Switch 断言跟随实现文件。
    expect(read('sections/teams/team-settings-panel')).toMatch(
      /flex min-h-11 items-center gap-2">\s*<Switch/,
    );
    expect(read('sections/shared/member-picker')).toMatch(
      /inline-flex min-h-11/,
    );
  });

  it('抽屉 / 弹窗标题由 SheetTitle / DialogTitle 提供 aria-labelledby', () => {
    expect(read('sections/teams/team-drawer')).toMatch(/<SheetTitle/);
    expect(read('sections/humans/human-drawer')).toMatch(/<SheetTitle/);
    expect(read('sections/workers/worker-drawer')).toMatch(/<DialogTitle/);
  });
});

describe('文件页 375 宽：只剩名称 + 操作，操作收「更多」，批量条留在流内', () => {
  it('列分档：375 下收 size/type/modified，操作列宽 44', () => {
    const narrow = columnsFor(375, false);
    expect(narrow.compactActions).toBe(true);
    expect(narrow.columns).toEqual(['name', 'more']);
    expect(narrow.showSize).toBe(false);
    expect(narrow.showUpdatedAt).toBe(false);
    expect(COLUMN_TRACK.more).toBe('44px');
    expect(COLUMN_TRACK.select).toBe('44px');
    expect(listGrid(narrow.columns)).toContain('44px');

    const narrowMulti = columnsFor(375, true);
    expect(narrowMulti.columns).toEqual(['select', 'name', 'more']);

    const wide = columnsFor(1200, false);
    expect(wide.compactActions).toBe(false);
    expect(wide.columns).toEqual([
      'name',
      'size',
      'type',
      'modified',
      'actions',
    ]);
  });

  it('三视图在 375 走 sheet 浮层（不挤压列表）', () => {
    const mode = effectiveLayoutMode({
      containerWidth: 375,
      listWidth: 375,
      listMeasured: true,
    });
    expect(mode).toBe('sheet');
    expect(panesFor(mode, true)).toEqual({
      list: 'list',
      detail: null,
      overlay: 'sheet',
    });
  });

  it('批量条 sticky 且在文档流内（不遮最后一行）、按钮 44 起', () => {
    const section = read('sections/files-section');
    expect(section).toMatch(
      /sticky bottom-2 z-10 flex flex-wrap items-center gap-2/,
    );
    // 原版：`className="min-h-11 sm:min-h-9" onClick={() => void batchDownload()}`。
    const downloadButtons = ported('sections/files-section').flatMap((file) =>
      openingTags(templateOf(file), 'Button').filter((block) =>
        /@click="(?:void )?batchDownload\(\)"/.test(block),
      ),
    );
    expect(downloadButtons).toHaveLength(1);
    expect(downloadButtons[0]).toMatch(/\sclass="min-h-11 sm:min-h-9"/);
  });

  it('操作列在窄档只渲染「更多」菜单（不再并排三个图标按钮）', () => {
    // 原版 `columns.compactActions ? (<ActionsMenu ...>) : (三个图标按钮)`
    // → 目标 `<ActionsMenu v-if="props.columns.compactActions">` + `<template v-else>`。
    for (const rel of [
      'sections/files/file-views-list-view.vue',
      'sections/files/file-views-tree-view.vue',
    ]) {
      const view = readAt(DASH, rel);
      // 第一个是窄档分支；宽档分支里三个图标按钮后面还跟着一个（与原版一致）。
      const menus = openingTags(view, 'ActionsMenu');
      expect(menus[0]).toContain('v-if="props.columns.compactActions"');
      expect(view).toMatch(
        /<ActionsMenu\s[^>]*\/>\s*<template v-else>\s*<Button/,
      );
    }
  });
});
