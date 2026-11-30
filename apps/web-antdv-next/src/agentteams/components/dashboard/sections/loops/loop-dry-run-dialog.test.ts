import { mount } from '@vue/test-utils';

import { cleanup, settle } from '@/components/ui/_shared/test-helpers';
import { LOOP_TEMPLATES, templateToDraft } from '@/lib/loop-definition';
import { afterEach, describe, expect, it } from 'vitest';

import LoopDryRunDialog from './loop-dry-run-dialog.vue';

const wrappers: Array<{ unmount: () => void }> = [];

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function getAllByText(text: RegExp | string): HTMLElement[] {
  const found = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) => {
      const own = ownText(el);
      if (own === '') return false;
      return typeof text === 'string' ? own === text : text.test(own);
    },
  );
  if (found.length === 0) throw new Error(`找不到文本：${String(text)}`);
  return found;
}

// 预演对话框的可见行为（方案 v3 F-3）：步骤序列来自 simulateLoopDryRun，
// 面板必须把拓扑可达性与每一步的节点名摆出来，作者发布前才看得出断点。
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

describe('LoopDryRunDialog（F-3 预演）', () => {
  const firstTemplate = LOOP_TEMPLATES[0];
  if (!firstTemplate) throw new Error('LOOP_TEMPLATES 为空');
  const draft = templateToDraft(firstTemplate, '@me:example.org');

  it('打开时展示循环名、可达徽标与首尾步骤', async () => {
    const wrapper = mount(LoopDryRunDialog, {
      attachTo: document.body,
      props: { definition: draft, open: true },
    });
    wrappers.push(wrapper);
    await settle();

    expect(getAllByText('循环预演仿真 (Dry Run)')[0]).toBeTruthy();
    expect(getAllByText('拓扑可达 (Reachable)')[0]).toBeTruthy();
    expect(getAllByText(/推演执行序列/)[0]).toBeTruthy();
    // start 与 end 节点都应出现在推演序列里
    expect(getAllByText('开始').length).toBeGreaterThan(0);
    expect(getAllByText('结束').length).toBeGreaterThan(0);
  });

  it('definition 为空时不渲染对话框内容', async () => {
    const wrapper = mount(LoopDryRunDialog, {
      attachTo: document.body,
      props: { definition: null, open: true },
    });
    wrappers.push(wrapper);
    await settle();
    // toBeEmptyDOMElement：挂载点内没有元素、没有文本（注释节点不算）；
    // 弹层传送到 body，所以再确认 body 上也没有对话框。
    const container = wrapper.element.parentElement as HTMLElement;
    expect(container.children).toHaveLength(0);
    expect(container.textContent).toBe('');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
