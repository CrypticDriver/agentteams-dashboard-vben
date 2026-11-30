import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, expect, it } from 'vitest';

import McpOnboardingPanel from './mcp-onboarding-panel.vue';

afterEach(cleanup);

function text(): string {
  return document.body.textContent ?? '';
}

it('collapses by default and spells out the four independent states when expanded', async () => {
  mountHost({
    components: { McpOnboardingPanel },
    template: `<McpOnboardingPanel />`,
  });

  expect(text()).not.toMatch(/网关接入/);
  const toggle = must<HTMLButtonElement>('button');
  expect(toggle.textContent).toMatch(/接入与授权流程/);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');

  toggle.click();
  await settle(0);

  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const steps = queryAll('ol > li > span.font-medium').map(
    (el) => el.textContent,
  );
  expect(steps).toEqual(['网关接入', 'Consumer 授权', '登记地址', '调用验证']);
  // The guide must keep the registered/available distinction explicit (#132).
  expect(text()).toMatch(/已登记、已分配到 Worker、Consumer 已授权、验证通过/);
});

it('展开后的正文与原版逐字一致（含行内 code），再点一次收起', async () => {
  mountHost({
    components: { McpOnboardingPanel },
    template: `<McpOnboardingPanel />`,
  });
  const toggle = must<HTMLButtonElement>('button');
  toggle.click();
  await settle(0);

  const items = queryAll('ol > li').map((el) => el.textContent?.trim());
  expect(items).toEqual([
    '网关接入：在 Manager / Higress 创建 MCP 服务与路由，数据面端点为POST /mcp-servers/{name}/mcp（Streamable HTTP）。本页的登记不会创建网关服务。',
    'Consumer 授权：在「模型管理 → Consumers」确认目标 Worker 的 Consumer 已进入该服务的allowedConsumers。授权由管理员执行，范围明确。',
    '登记地址：回到本页登记网关地址，并在 Worker 的新建 / 编辑页把服务分配给该 Worker。自定义 Headers 保存在登记中，不下发给 Worker。',
    '调用验证：在 Worker 编辑页底部运行「已保存配置的网关验证」，以该 Worker 的 Consumer 身份完成 MCP 初始化，这才是可用性结论。',
  ]);
  expect(
    queryAll('ol code.font-mono.mx-1').map((el) => el.textContent),
  ).toEqual(['POST /mcp-servers/{name}/mcp', 'allowedConsumers']);
  expect(must('ol + p').textContent?.trim()).toBe(
    '四态相互独立：已登记、已分配到 Worker、Consumer 已授权、验证通过。本页的「测试连接」以 Dashboard 身份直连登记地址，只验证地址可达，不能替代第 4 步。',
  );

  toggle.click();
  await settle(0);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(text()).not.toMatch(/网关接入/);
});
