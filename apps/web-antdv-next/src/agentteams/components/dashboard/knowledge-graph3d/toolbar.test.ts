import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import Graph3DToolbar from './toolbar.vue';

afterEach(cleanup);

function mountToolbar(ready: boolean) {
  const events: string[] = [];
  const autoRotate = ref(false);
  mountHost({
    components: { Graph3DToolbar },
    setup() {
      return { autoRotate, events, ready };
    },
    template: `
      <Graph3DToolbar
        v-model:auto-rotate="autoRotate"
        :ready="ready"
        @zoom-in="events.push('zoomIn')"
        @zoom-out="events.push('zoomOut')"
        @fit="events.push('fit')"
        @exit3d="events.push('exit3d')"
      />
    `,
  });
  const button = (text: string): HTMLButtonElement => {
    const found = queryAll<HTMLButtonElement>('button').find(
      (b) => b.textContent?.trim() === text,
    );
    if (!found) throw new Error(`找不到按钮：${text}`);
    return found;
  };
  return { autoRotate, button, events };
}

describe('Graph3DToolbar', () => {
  it('就绪后缩放 / 适配 / 自动旋转可用，并各自抛事件', async () => {
    const { autoRotate, button, events } = mountToolbar(true);

    const zoomIn = must<HTMLButtonElement>('button[aria-label="放大"]');
    const zoomOut = must<HTMLButtonElement>('button[aria-label="缩小"]');
    expect(zoomIn.textContent?.trim()).toBe('＋');
    expect(zoomOut.textContent?.trim()).toBe('－');
    expect(zoomIn.disabled).toBe(false);

    userClick(zoomIn);
    userClick(zoomOut);
    userClick(button('适配视图'));
    userClick(button('回到 2D'));
    expect(events).toEqual(['zoomIn', 'zoomOut', 'fit', 'exit3d']);

    const rotate = must<HTMLButtonElement>('#graph3d-rotate');
    expect(rotate.getAttribute('role')).toBe('switch');
    expect(rotate.getAttribute('aria-checked')).toBe('false');
    userClick(rotate);
    await settle(0);
    expect(autoRotate.value).toBe(true);
    expect(rotate.getAttribute('aria-checked')).toBe('true');
    userClick(rotate);
    await settle(0);
    expect(autoRotate.value).toBe(false);
  });

  it('未就绪时缩放 / 适配 / 自动旋转禁用，回到 2D 仍可点', () => {
    const { autoRotate, button, events } = mountToolbar(false);
    const zoomIn = must<HTMLButtonElement>('button[aria-label="放大"]');
    const zoomOut = must<HTMLButtonElement>('button[aria-label="缩小"]');
    const rotate = must<HTMLButtonElement>('#graph3d-rotate');
    expect(zoomIn.disabled).toBe(true);
    expect(zoomOut.disabled).toBe(true);
    expect(button('适配视图').disabled).toBe(true);
    expect(rotate.disabled).toBe(true);

    // 禁用按钮收不到真实点击：用原生 click()（jsdom 对手工派发的事件不拦）
    zoomIn.click();
    zoomOut.click();
    button('适配视图').click();
    rotate.click();
    expect(events).toEqual([]);
    expect(autoRotate.value).toBe(false);

    expect(button('回到 2D').disabled).toBe(false);
    userClick(button('回到 2D'));
    expect(events).toEqual(['exit3d']);
  });

  it('自动旋转文字关联到开关；引擎标注带完整 title', () => {
    mountToolbar(true);
    const label = must<HTMLLabelElement>('label[for="graph3d-rotate"]');
    expect(label.textContent?.trim()).toBe('自动旋转');
    const credit = must('span[title]');
    expect(credit.getAttribute('title')).toBe(
      '3d-force-graph (MIT) + three.js (MIT)',
    );
    expect(credit.textContent?.trim()).toBe(
      '引擎：3d-force-graph (MIT) + three.js (MIT)',
    );
  });
});
