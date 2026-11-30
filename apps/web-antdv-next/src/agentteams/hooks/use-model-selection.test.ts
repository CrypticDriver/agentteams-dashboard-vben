import { effectScope } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { useModelSelection } from './use-model-selection';

const state = vi.hoisted(() => ({
  modelsError: null as Error | null,
  routesError: null as Error | null,
}));

vi.mock('@/hooks/use-agentteams-models', async () => {
  const { ref } = await import('vue');
  return {
    useModels: () => ({
      data: ref(),
      isLoading: ref(false),
      error: ref(state.modelsError),
    }),
    useAiRoutes: () => ({
      data: ref(),
      isLoading: ref(false),
      error: ref(state.routesError),
    }),
    useSglangModels: () => ({
      data: ref(),
      isLoading: ref(false),
      error: ref(null),
    }),
  };
});

const scopes: Array<ReturnType<typeof effectScope>> = [];

function render() {
  const scope = effectScope();
  scopes.push(scope);
  return scope.run(() => useModelSelection())!;
}

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
});

describe('useModelSelection sessionIssue', () => {
  it('turns a missing Console session into an actionable admin-login hint', () => {
    state.modelsError = new Error(
      'A valid Higress Console session is required',
    );
    state.routesError = null;

    const result = render();

    expect(result.sessionIssue.value).toContain('需要管理员 Console 登录');
    expect(result.options.value.length).toBeGreaterThan(0);
  });

  it('maps the Controller/Console "Login required" sentence the same way', () => {
    state.modelsError = new Error('Login required');
    state.routesError = null;

    const result = render();

    expect(result.sessionIssue.value).toContain('需要管理员 Console 登录');
  });

  it('keeps unrelated failures verbatim instead of blaming the session', () => {
    state.modelsError = null;
    state.routesError = new Error(
      '后端地址全部不可达 (all 2 backend address(es) unreachable)',
    );

    const result = render();

    expect(result.sessionIssue.value).toBe(
      '后端地址全部不可达 (all 2 backend address(es) unreachable)',
    );
  });

  it('reports no issue while the catalog loads normally', () => {
    state.modelsError = null;
    state.routesError = null;

    const result = render();

    expect(result.sessionIssue.value).toBeNull();
  });
});
