import type { DashboardPluginApi } from '@/lib/plugins/types';

import type { Component, FunctionalComponent } from 'vue';

import { h } from 'vue';

import ClusterHealthWidgetView from './cluster-health-widget.vue';
import MonitorPageView from './monitor-page.vue';

/**
 * Example plugin: cluster monitoring panel.
 *
 * Demonstrates the three most common extension points:
 *   - sidebar-menu : a "监控面板" entry below the built-in navigation
 *   - route        : a standalone page rendered in the dashboard shell
 *   - dashboard-widget : a compact card on the overview page
 *
 * All data is fetched through the plugin API (api.dashboard.*), never by
 * importing Dashboard internals — exactly how a third-party plugin works.
 */

function createMonitorPage(api: DashboardPluginApi): Component {
  const MonitorPage: FunctionalComponent = () => h(MonitorPageView, { api });
  MonitorPage.displayName = 'MonitorPage';
  MonitorPage.inheritAttrs = false;
  return MonitorPage;
}

function createHealthWidget(api: DashboardPluginApi): Component {
  const ClusterHealthWidget: FunctionalComponent = () =>
    h(ClusterHealthWidgetView, { api });
  ClusterHealthWidget.displayName = 'ClusterHealthWidget';
  ClusterHealthWidget.inheritAttrs = false;
  return ClusterHealthWidget;
}

// ────────────────────────────────────────────
// Plugin lifecycle
// ────────────────────────────────────────────

const unregisterFns: Array<() => void> = [];

export function activate(api: DashboardPluginApi): void {
  const MonitorPage = createMonitorPage(api);
  const ClusterHealthWidget = createHealthWidget(api);

  unregisterFns.push(
    api.registerRoute({
      id: 'monitor',
      title: '监控面板',
      component: MonitorPage,
    }),
  );

  // oxlint-disable-next-line unicorn/prefer-single-call -- 与原版一样逐个登记：后一个注册抛错时，前面的注销函数已经在表里
  unregisterFns.push(
    api.registerMenuItem({
      id: 'monitor',
      label: '监控面板',
      icon: 'activity',
      target: { type: 'plugin-route', routeId: 'monitor' },
    }),
  );

  // oxlint-disable-next-line unicorn/prefer-single-call -- 与原版一样逐个登记：后一个注册抛错时，前面的注销函数已经在表里
  unregisterFns.push(
    api.registerWidget({
      id: 'cluster-health',
      title: '集群健康概览',
      component: ClusterHealthWidget,
      size: 'md',
    }),
  );

  api.log.info('监控面板插件已激活');
}

export function deactivate(): void {
  while (unregisterFns.length > 0) {
    const fn = unregisterFns.pop();
    fn?.();
  }
}

const monitorPanelPlugin = { activate, deactivate };

export default monitorPanelPlugin;
