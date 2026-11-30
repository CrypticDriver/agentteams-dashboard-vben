import { defineComponent, h } from 'vue';

import {
  cleanup,
  mountBody,
  query,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import TracingDemoPage from './tracing-demo-page.vue';

vi.mock('@/components/dashboard/sections/tracing-section.vue', () => ({
  default: defineComponent({
    render: () => h('section', { 'data-testid': 'tracing-section' }),
  }),
}));

afterEach(cleanup);

describe('TracingDemoPage（原版 app/tracing-demo）', () => {
  it('独立标题区 + 链路追踪页', () => {
    const wrapper = mountBody(TracingDemoPage);

    expect(wrapper.element.tagName).toBe('MAIN');
    expect(query('h1')?.textContent).toBe('多运行时 Worker 链路追踪');
    expect(wrapper.text()).toContain('AgentTeams / Observability');
    expect(wrapper.text()).toContain('本机隔离演示');
    expect(wrapper.text()).toContain('fixture 标签表示使用测试模型响应');
    expect(
      wrapper.element.querySelector('[data-testid="tracing-section"]'),
    ).not.toBeNull();
  });
});
