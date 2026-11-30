import {
  cleanup,
  mountBody,
  must,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { afterEach, expect, it, vi } from 'vitest';

import WorkerGatewayProbe from './worker-gateway-probe.vue';

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: { getWorker: vi.fn() },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function byText(text: string): HTMLElement {
  const found = queryAll('button').find(
    (item) => item.textContent?.trim() === text,
  );
  if (!found) throw new Error(`找不到按钮：${text}`);
  return found;
}

function bodyOf(fetcher: ReturnType<typeof vi.fn>, index: number): unknown {
  const init = fetcher.mock.calls[index]?.[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body));
}

it('probes the saved worker without forwarding any token, URL or model override', async () => {
  vi.mocked(agentteamsApi.getWorker).mockResolvedValue({
    model: 'saved-model',
    mcpServers: [{ name: 'github', url: 'https://gw/mcp', transport: 'http' }],
  } as never);
  const fetcher = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(Response.json({ success: true, message: 'verified' })),
    );
  vi.stubGlobal('fetch', fetcher);
  mountBody(WorkerGatewayProbe, { workerName: 'alice' });
  expect(must('[aria-label="网关验证说明"]')).toBeTruthy();
  userClick(byText('验证已保存模型'));
  await vi.waitFor(() =>
    expect(must('[role="status"]').textContent).toContain(
      'saved-model：验证通过',
    ),
  );
  expect(bodyOf(fetcher, 0)).toEqual({ kind: 'model' });
  userClick(byText('验证已保存 MCP'));
  await vi.waitFor(() =>
    expect(must('[role="status"]').textContent).toContain('github：验证通过'),
  );
  expect(bodyOf(fetcher, 1)).toEqual({ kind: 'mcp', server: 'github' });
});

it('reports an unsupported older Controller instead of success', async () => {
  vi.mocked(agentteamsApi.getWorker).mockResolvedValue({
    model: 'saved-model',
  } as never);
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('', { status: 404 })),
  );
  mountBody(WorkerGatewayProbe, { workerName: 'alice' });
  userClick(byText('验证已保存模型'));
  await vi.waitFor(() =>
    expect(must('[role="status"]').textContent).toContain(
      'Controller 暂不支持',
    ),
  );
});
