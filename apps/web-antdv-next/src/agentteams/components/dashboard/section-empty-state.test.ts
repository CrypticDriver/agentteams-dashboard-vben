import { nextTick, ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { Bot } from '@lucide/vue';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SectionEmptyState from './section-empty-state.vue';

afterEach(cleanup);

function buttonByName(name: string): HTMLElement | undefined {
  return queryAll('button').find((el) => el.textContent?.trim() === name);
}

function hasText(text: string): boolean {
  return queryAll('p').some((el) => el.textContent?.trim() === text);
}

describe('SectionEmptyState（A-4 空态统一件）', () => {
  it('带主行动：渲染可点击的按钮，点它走传入的 onClick', () => {
    const onClick = vi.fn();
    mountHost({
      components: { SectionEmptyState },
      setup: () => ({ Bot, action: { label: '创建第一个 Worker', onClick } }),
      template: `
        <SectionEmptyState
          :icon="Bot"
          title="暂无 Worker"
          description="Manager 创建后会写入 shared/workers/"
          :action="action"
        />`,
    });
    buttonByName('创建第一个 Worker')?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('无主行动：只有列表为空、下一步不在这里时不硬造按钮', () => {
    mountHost({
      components: { SectionEmptyState },
      template: `<SectionEmptyState title="暂无审计事件" />`,
    });
    expect(query('button')).toBeNull();
    expect(hasText('暂无审计事件')).toBe(true);
  });

  it('description 可选：不传就不渲染这层文案', async () => {
    const description = ref<string | undefined>('至少一个团队才会出图');
    mountHost({
      components: { SectionEmptyState },
      setup: () => ({ description }),
      template: `<SectionEmptyState title="暂无团队数据" :description="description" />`,
    });
    expect(hasText('至少一个团队才会出图')).toBe(true);
    description.value = undefined;
    await nextTick();
    expect(hasText('至少一个团队才会出图')).toBe(false);
  });

  it('role=status：内容变化要以 polite 播报，图标只做装饰', () => {
    mountHost({
      components: { SectionEmptyState },
      setup: () => ({ Bot }),
      template: `<SectionEmptyState :icon="Bot" title="暂无 Human" />`,
    });
    const status = must('[role="status"]');
    const svg = status.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
  });

  it('class 透传：调用方的类合并到根节点', () => {
    mountHost({
      components: { SectionEmptyState },
      template: `<SectionEmptyState title="空" class="py-6" />`,
    });
    const tokens = must('[role="status"]').className.split(' ');
    expect(tokens).toContain('py-6');
    expect(tokens).not.toContain('py-10');
  });
});
