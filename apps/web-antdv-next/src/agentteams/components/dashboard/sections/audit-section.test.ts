import type { AuditEventsResponse } from '@/hooks/use-audit-events';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import { useAuditEvents } from '@/hooks/use-audit-events';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AuditSection from './audit-section.vue';

vi.mock('@/hooks/use-audit-events', () => ({
  useAuditEvents: vi.fn(),
}));

const mockedUseAuditEvents = vi.mocked(useAuditEvents);

/** 原版 `mockReturnValue({ data, isLoading, isFetching, refetch })`；vue-query 的返回值是 ref。 */
function mockAudit(state: {
  data: unknown;
  isFetching: boolean;
  isLoading: boolean;
}) {
  mockedUseAuditEvents.mockReturnValue({
    data: ref(state.data),
    isLoading: ref(state.isLoading),
    isFetching: ref(state.isFetching),
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useAuditEvents>);
}

// ── 查询辅助（对应 testing-library 的 screen.*；语义同其默认匹配器）──────
const wrappers: VueWrapper[] = [];

function render() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchInterval: false } },
  });
  const wrapper = mount(AuditSection, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  });
  wrappers.push(wrapper);
  return { container: wrapper.element.parentElement as HTMLElement };
}

function cleanup() {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
}

type Matcher = RegExp | string;

function matches(text: string, matcher: Matcher): boolean {
  const normalized = text.replaceAll(/\s+/g, ' ').trim();
  return typeof matcher === 'string'
    ? normalized === matcher
    : matcher.test(normalized);
}

/** 元素自身文本节点的拼接（testing-library getNodeText 同口径）。 */
function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('');
}

function getAllByText(matcher: Matcher): Element[] {
  const found = [...document.body.querySelectorAll('*')].filter(
    (el) =>
      el.tagName !== 'SCRIPT' &&
      el.tagName !== 'STYLE' &&
      matches(ownText(el), matcher),
  );
  if (found.length === 0) throw new Error(`找不到：文本 ${String(matcher)}`);
  return found;
}

function getByText(matcher: Matcher): Element {
  const found = getAllByText(matcher);
  if (found.length > 1)
    throw new Error(`匹配到多个（${found.length}）：文本 ${String(matcher)}`);
  return found[0]!;
}

function queryByText(matcher: Matcher): Element | null {
  try {
    return getByText(matcher);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('找不到'))
      return null;
    throw error;
  }
}

function findByRole(role: string, name: string): Promise<Element> {
  return vi.waitFor(() => {
    const found = [
      ...document.body.querySelectorAll(`[role="${role}"]`),
    ].filter((el) => el.getAttribute('aria-label') === name);
    if (found.length !== 1)
      throw new Error(`role=${role} name=${name} 匹配到 ${found.length} 个`);
    return found[0]!;
  });
}

function waitFor<T>(fn: () => T): Promise<T> {
  return vi.waitFor(fn);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('AuditSection', () => {
  it('renders an inline notice when the API returns 403 for an L1 caller', async () => {
    mockAudit({
      data: {
        success: false,
        error: '需要审计权限',
        observedLevel: 1,
        requiredLevel: 2,
      },
      isLoading: false,
      isFetching: false,
    });
    render();
    await waitFor(() => {
      expect(getByText('需要审计权限')).toBeTruthy();
    });
    expect(getByText(/L1/)).toBeTruthy();
    expect(getByText(/≥ L2/)).toBeTruthy();
  });

  it('points to dev-mode hint when the server received no identity header', async () => {
    mockAudit({
      data: {
        success: false,
        error: '需要审计权限',
        observedLevel: null,
        requiredLevel: 2,
      },
      isLoading: false,
      isFetching: false,
    });
    render();
    await waitFor(() => {
      expect(getByText('需要审计权限')).toBeTruthy();
    });
    expect(getByText(/未收到身份头/)).toBeTruthy();
  });

  it('renders an empty state and explains the self-scope for an L2 auditor', async () => {
    mockAudit({
      data: { success: true, events: [], scope: 'self' } as AuditEventsResponse,
      isLoading: false,
      isFetching: false,
    });
    render();
    await waitFor(() => {
      expect(getByText('暂无审计事件')).toBeTruthy();
    });
    expect(getByText(/限定为你本人执行/)).toBeTruthy();
  });

  it('renders audit events with actor, entity, action and severity', async () => {
    mockAudit({
      data: {
        success: true,
        events: [
          {
            id: 'audit-1',
            timestamp: Date.UTC(2026, 7, 25, 10, 0, 0),
            actor: 'alice',
            actor_level: 3,
            entity_type: 'worker',
            entity_name: 'w-1',
            action: 'create',
            severity: 'info',
            source_ip: '10.0.0.1',
          },
          {
            id: 'audit-2',
            timestamp: Date.UTC(2026, 7, 25, 11, 0, 0),
            actor: 'observer',
            actor_level: 1,
            entity_type: 'system',
            entity_name: 'audit-target',
            action: 'rbac.deny.delete',
            details: '权限等级 1 不允许 "delete" worker 操作',
            severity: 'warning',
          },
        ],
      },
      isLoading: false,
      isFetching: false,
    });
    render();
    await waitFor(() => {
      expect(getByText('alice')).toBeTruthy();
    });
    expect(getByText('拒绝：delete')).toBeTruthy();
    expect(getByText('L3')).toBeTruthy();
    expect(getByText('10.0.0.1')).toBeTruthy();
    // Entity badges render the raw type string; both rows should be present.
    expect(getAllByText('worker').length).toBeGreaterThan(0);
    expect(getAllByText('system').length).toBeGreaterThan(0);
  });

  it('renders the controller source badge, kind badge and team attribution (B6)', async () => {
    mockAudit({
      data: {
        success: true,
        source: 'controller',
        scope: 'team',
        team: 'alpha-team',
        events: [
          {
            id: 'ctrl-0',
            timestamp: Date.UTC(2026, 8, 16, 8, 0, 0),
            actor: 'ctrl-admin',
            entity_type: 'human',
            entity_name: 'h1',
            action: 'capability_grant',
            severity: 'info',
            kind: 'capability',
            team: 'alpha-team',
          },
        ],
      },
      isLoading: false,
      isFetching: false,
    });
    render();
    await waitFor(() => {
      expect(getByText('数据源：Controller')).toBeTruthy();
    });
    // kind badge replaces the entity-type badge; team line is attributed.
    expect(getByText('capability')).toBeTruthy();
    expect(getByText('团队：alpha-team')).toBeTruthy();
    // team-scoped description (appears in the header description AND the row
    // team line — assert the exact description string instead)
    expect(getByText(/MinIO 持久存储/)).toBeTruthy();
    expect(getByText(/你的视图限定在团队「alpha-team」/)).toBeTruthy();
  });

  it('renders the local fallback badge plus the provenance note (B6)', async () => {
    mockAudit({
      data: {
        success: true,
        source: 'local',
        scope: 'all',
        note: 'Controller 不可达，显示本实例本地日志',
        events: [],
      },
      isLoading: false,
      isFetching: false,
    });
    render();
    await waitFor(() => {
      expect(getByText('数据源：本地日志')).toBeTruthy();
    });
    expect(getByText('Controller 不可达，显示本实例本地日志')).toBeTruthy();
  });

  // ── ARCH-01 / UI-06 consistency regression ──────────────────────────────

  it('renders a skeleton (not bare text) while loading (ARCH-01)', async () => {
    mockAudit({
      data: undefined,
      isLoading: true,
      isFetching: false,
    });
    render();
    const status = await findByRole('status', '加载中');
    expect(
      status.querySelectorAll('[data-slot="skeleton"]').length,
    ).toBeGreaterThan(0);
    // The old bare-text placeholder is gone.
    expect(queryByText('加载中...')).toBeNull();
  });

  it('renders audit rows with the shared shadcn Table primitives (UI-06)', async () => {
    mockAudit({
      data: {
        success: true,
        events: [
          {
            id: 'audit-1',
            timestamp: Date.UTC(2026, 7, 25, 10, 0, 0),
            actor: 'alice',
            actor_level: 3,
            entity_type: 'worker',
            entity_name: 'w-1',
            action: 'create',
            severity: 'info',
          },
        ],
      },
      isLoading: false,
      isFetching: false,
    });
    const { container } = render();
    await waitFor(() => {
      expect(getByText('alice')).toBeTruthy();
    });
    // shadcn Table marks its <table> host with data-slot="table".
    expect(container.querySelector('[data-slot="table"]')).not.toBeNull();
    expect(
      container.querySelector('[data-slot="table-header"]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-slot="table-body"]')).not.toBeNull();
    // No hand-rolled <table> without the shadcn wrapper.
    expect(
      container.querySelector('table:not([data-slot="table"])'),
    ).toBeNull();
  });
});
