import type { SkillEntry } from '@/lib/skill-center-types';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import SkillDetailDialog from './skill-detail-dialog.vue';
import {
  BUILTIN,
  button,
  clean,
  DEPLOY,
  NACOS_REVIEW,
  RELEASE,
} from './skills-test-server';

// 原版没有这个文件的测试；转写时补。

afterEach(cleanup);

async function open(skill: null | SkillEntry) {
  const wrapper = mountBody(SkillDetailDialog, { open: true, skill });
  await settle();
  return wrapper;
}

/** 弹窗正文里各个 <p> 的文本：描述、来源、版本、文件数、创建时间。 */
function values(): string[] {
  return queryAll('[role="dialog"] p').map((el) => clean(el));
}

describe('SkillDetailDialog', () => {
  it('skill 为空时什么都不渲染', async () => {
    await open(null);
    expect(query('[role="dialog"]')).toBeNull();
    expect(document.body.textContent?.trim()).toBe('');
  });

  it('自定义技能：标题是技能名，依次显示描述 / 来源 / 版本 / 文件数 / 创建时间', async () => {
    await open(DEPLOY);
    const title = must('[data-slot="dialog-title"]');
    expect(clean(title)).toBe('deploy-checklist');
    expect(title.className).toContain('font-mono');
    expect(
      queryAll('[role="dialog"] span.text-muted-foreground').map((el) =>
        clean(el),
      ),
    ).toEqual(['描述', '来源', '版本', '文件数', '创建时间']);
    expect(values()).toEqual([
      '发布前检查清单',
      '自定义',
      '1.2.0',
      '3',
      new Date(DEPLOY.createdAt).toLocaleString('zh-CN'),
    ]);
  });

  it('没有描述显示「无」，没有版本显示「—」', async () => {
    await open(RELEASE);
    expect(values().slice(0, 3)).toEqual(['无', '自定义', '—']);
  });

  it('Nacos 技能来源带别名；没有别名时显示「Nacos (—)」', async () => {
    await open(NACOS_REVIEW);
    expect(values()[1]).toBe('Nacos (corp-nacos)');
    cleanup();

    await open({ ...NACOS_REVIEW, sourceAlias: undefined });
    expect(values()[1]).toBe('Nacos (—)');
  });

  it('内置技能来源显示「内置」', async () => {
    await open(BUILTIN);
    expect(values()[1]).toBe('内置');
  });

  it('点「关闭」发 update:open(false)', async () => {
    const wrapper = await open(DEPLOY);
    userClick(button('关闭', must('[role="dialog"]')));
    await settle(0);
    expect(wrapper.emitted('update:open')).toEqual([[false]]);
  });

  it('open 为 false 时不渲染弹窗内容', async () => {
    mountBody(SkillDetailDialog, { open: false, skill: DEPLOY });
    await settle();
    expect(query('[role="dialog"]')).toBeNull();
  });
});
