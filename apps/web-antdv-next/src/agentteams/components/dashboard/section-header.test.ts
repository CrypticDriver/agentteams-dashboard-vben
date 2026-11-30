import { nextTick, ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SectionHeader from './section-header.vue';

afterEach(cleanup);

function refreshButton(): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === '刷新',
  );
}

describe('SectionHeader', () => {
  it('只有 title：不渲染说明、实时徽标、刷新按钮', () => {
    mountHost({
      components: { SectionHeader },
      template: `<SectionHeader title="Workers" />`,
    });
    expect(must('h1').textContent).toBe('Workers');
    expect(query('p')).toBeNull();
    expect(query('[data-slot="badge"]')).toBeNull();
    expect(refreshButton()).toBeUndefined();
  });

  it('description / isLive / actions 插槽', () => {
    mountHost({
      components: { SectionHeader },
      template: `
        <SectionHeader title="Workers" description="所有 Worker" is-live>
          <template #actions><button data-testid="create">新建</button></template>
        </SectionHeader>`,
    });
    expect(must('p').textContent?.trim()).toBe('所有 Worker');
    expect(must('[data-slot="badge"]').textContent?.trim()).toBe('实时');
    expect(must('[data-slot="badge"] span.animate-pulse')).not.toBeNull();
    expect(query('[data-testid="create"]')).not.toBeNull();
  });

  it('监听了 refresh 才出刷新按钮；刷新中禁用并转圈', async () => {
    const onRefresh = vi.fn();
    const isRefreshing = ref(false);
    mountHost({
      components: { SectionHeader },
      setup: () => ({ isRefreshing, onRefresh }),
      template: `
        <SectionHeader title="Workers" :is-refreshing="isRefreshing" @refresh="onRefresh">
          <template #actions><button data-testid="create">新建</button></template>
        </SectionHeader>`,
    });
    const button = refreshButton();
    expect(button).toBeDefined();
    expect(button?.disabled).toBe(false);
    expect(button?.querySelector('svg.animate-spin')).toBeNull();
    expect(
      button?.compareDocumentPosition(must('[data-testid="create"]')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    button?.click();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    isRefreshing.value = true;
    await nextTick();
    expect(button?.disabled).toBe(true);
    expect(button?.querySelector('svg.animate-spin')).not.toBeNull();
    button?.click();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
