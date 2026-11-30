import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanup, renderComposable } from './test-utils';
import { useHumans } from './use-agentteams-humans';
import { useManagers } from './use-agentteams-managers';

const api = vi.hoisted(() => ({ listManagers: vi.fn(), listHumans: vi.fn() }));
vi.mock('@/lib/agentteams-api', () => ({ agentteamsApi: api }));

function render() {
  return renderComposable(
    () => ({ managers: useManagers(), humans: useHumans() }),
    new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.listManagers.mockResolvedValue([]);
  api.listHumans.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  useAgentTeamsStore.setState({ userLevel: 3 });
});

describe('admin-only resource queries', () => {
  it.each([1, 2])(
    'does not query global Managers or Humans for dashboard level %s',
    (userLevel) => {
      useAgentTeamsStore.setState({ userLevel });
      render();
      expect(api.listManagers).not.toHaveBeenCalled();
      expect(api.listHumans).not.toHaveBeenCalled();
    },
  );

  it('keeps both resources available to admins', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    const { result } = render();
    await vi.waitFor(() =>
      expect(
        result.managers.isSuccess.value && result.humans.isSuccess.value,
      ).toBe(true),
    );
    expect(api.listManagers).toHaveBeenCalledOnce();
    expect(api.listHumans).toHaveBeenCalledOnce();
  });
});
