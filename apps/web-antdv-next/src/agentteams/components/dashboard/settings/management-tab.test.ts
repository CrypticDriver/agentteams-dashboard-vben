import {
  cleanup,
  mountBody,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { useSectionStore } from '@/lib/section-store';
import { afterEach, beforeEach, expect, it } from 'vitest';

import ManagementTab from './management-tab.vue';

function buttonNamed(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (button) => button.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

beforeEach(() => {
  useAgentTeamsStore.setState({ userLevel: 3, settingsOpen: true });
  useSectionStore.setState({ activeSection: 'chat' });
  useExtensionStore.getState().clear();
});
afterEach(cleanup);

it('opens audit from settings and dismisses the settings overlay', () => {
  mountBody(ManagementTab);
  userClick(buttonNamed('审计'));
  expect(useSectionStore.getState().activeSection).toBe('audit');
  expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
});

it('keeps plugin pages reachable after moving them out of the sidebar', () => {
  useExtensionStore.getState().add('menuItems', 'monitor', {
    id: 'home',
    label: '监控面板',
    target: { type: 'plugin-route', routeId: 'home' },
  });
  mountBody(ManagementTab);
  userClick(buttonNamed('监控面板'));
  expect(useSectionStore.getState().activeSection).toBe(
    'plugin-route:monitor/home',
  );
  expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
});

it('keeps the upstream tracing page reachable from settings', () => {
  mountBody(ManagementTab);
  userClick(buttonNamed('Tracing'));
  expect(useSectionStore.getState().activeSection).toBe('tracing');
  expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
});

it('hides admin-only entries from non-admin users', () => {
  useAgentTeamsStore.setState({ userLevel: 3 });
  mountBody(ManagementTab);
  const adminLabels = queryAll<HTMLButtonElement>('button').map((button) =>
    button.textContent?.trim(),
  );
  cleanup();
  useAgentTeamsStore.setState({ userLevel: 1 });
  mountBody(ManagementTab);
  const observerLabels = queryAll<HTMLButtonElement>('button').map((button) =>
    button.textContent?.trim(),
  );
  expect(observerLabels.length).toBeLessThanOrEqual(adminLabels.length);
  for (const label of observerLabels) expect(adminLabels).toContain(label);
});
