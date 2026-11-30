import {
  cleanup,
  mountBody,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ResourcesSection from './resources-section.vue';

// 原版改写 window.location.hash + 派发 hashchange；转写后页面读的是
// router-bridge 的虚拟 hash，这里用同等语义的假实现驱动。
const hashState = vi.hoisted(() => ({
  hash: '',
  listeners: new Set<() => void>(),
}));

vi.mock('@/core/router-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/router-bridge')>()),
  getHash: () => hashState.hash,
  onHashChange: (listener: () => void) => {
    hashState.listeners.add(listener);
    return () => {
      hashState.listeners.delete(listener);
    };
  },
}));

function stubView(text: string) {
  return async () => {
    const { defineComponent, h } = await import('vue');
    return { default: defineComponent(() => () => h('div', text)) };
  };
}

vi.mock('./workers-section.vue', stubView('workers-view'));
vi.mock('./teams-section.vue', stubView('teams-view'));
vi.mock('./humans-section.vue', stubView('humans-view'));
vi.mock('./managers-section.vue', stubView('managers-view'));

function setHash(hash: string) {
  hashState.hash = hash;
}

function dispatchHashChange() {
  for (const listener of hashState.listeners) listener();
}

function hasText(text: string): boolean {
  return (document.body.textContent ?? '').includes(text);
}

async function findText(text: string): Promise<void> {
  await vi.waitFor(() => {
    expect(hasText(text)).toBe(true);
  });
}

function queryRole(role: string, name?: string): Element | null {
  const nodes = [...document.querySelectorAll(`[role="${role}"]`)];
  if (name === undefined) return nodes[0] ?? null;
  return (
    nodes.find(
      (node) =>
        (node.getAttribute('aria-label') ?? node.textContent?.trim()) === name,
    ) ?? null
  );
}

describe('ResourcesSection deep-link tabs', () => {
  beforeEach(() => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    setHash('#console/resources/workers');
  });

  afterEach(() => {
    cleanup();
    hashState.listeners.clear();
    vi.restoreAllMocks();
  });

  it('keeps legacy resource links functional without content-area category tabs', async () => {
    setHash('#console/resources/humans');
    mountBody(ResourcesSection);
    await findText('humans-view');
    expect(queryRole('tablist')).toBeNull();
  });

  it('follows browser back/forward hash changes', async () => {
    setHash('#console/resources/humans');
    mountBody(ResourcesSection);
    await findText('humans-view');
    setHash('#console/resources/workers');
    dispatchHashChange();
    await settle();
    await findText('workers-view');
    expect(queryRole('tablist')).toBeNull();
  });

  it('keeps user and Manager administration hidden from a Team account', async () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    setHash('#console/resources/humans');
    mountBody(ResourcesSection);
    expect(queryRole('tab', '用户')).toBeNull();
    expect(queryRole('tab', 'Managers')).toBeNull();
    await findText('workers-view');
    expect(hasText('humans-view')).toBe(false);
  });
});
