import type { DashboardPluginApi } from '@/lib/plugins/types';

import type { Component, FunctionalComponent } from 'vue';

import { h } from 'vue';

import DiagnosticsPageView from './diagnostics-page.vue';
import HealthWidgetView from './health-widget.vue';

export { default as DiagnosisReport } from './diagnosis-report.vue';
export { analyzeWorkers, buildChecks, buildReport } from './lib/diagnostics';
export type { CheckResult } from './lib/diagnostics';

/**
 * 问天 (WenTian) — bundled plugin: runtime diagnostic assistant.
 *
 * Three extension points:
 *   - sidebar-menu : "问天诊断" entry (Stethoscope icon)
 *   - route        : standalone diagnostic page (health snapshot + merged AI
 *                    log-analysis diagnosis)
 *   - dashboard-widget : compact health-overview card on the overview page
 *
 * The merged "AI 日志分析诊断" flow POSTs to the wen-tian/logs SSE endpoint:
 * the server collects container logs / agent sessions / matrix messages using
 * the on-card collection settings, combines them with the user's symptom
 * description and a dashboard snapshot, and streams a structured markdown
 * report back. The LLM call runs server-side through the AI gateway so
 * plugins never hold credentials; the model alias is selectable (default =
 * server-side AGENTTEAMS_DEFAULT_MODEL, or any configured provider model).
 */

// ────────────────────────────────────────────
// Standalone page (extension point: route)
// ────────────────────────────────────────────

function createDiagnosticsPage(api: DashboardPluginApi): Component {
  const DiagnosticsPage: FunctionalComponent = () =>
    h(DiagnosticsPageView, { api });
  DiagnosticsPage.displayName = 'DiagnosticsPage';
  DiagnosticsPage.inheritAttrs = false;
  return DiagnosticsPage;
}

// ────────────────────────────────────────────
// Overview widget (extension point: dashboard-widget)
// ────────────────────────────────────────────

function createHealthWidget(api: DashboardPluginApi): Component {
  const WenTianHealthWidget: FunctionalComponent = () =>
    h(HealthWidgetView, { api });
  WenTianHealthWidget.displayName = 'WenTianHealthWidget';
  WenTianHealthWidget.inheritAttrs = false;
  return WenTianHealthWidget;
}

// ────────────────────────────────────────────
// Plugin lifecycle
// ────────────────────────────────────────────

const unregisterFns: Array<() => void> = [];

export function activate(api: DashboardPluginApi): void {
  const DiagnosticsPage = createDiagnosticsPage(api);
  const HealthWidget = createHealthWidget(api);

  unregisterFns.push(
    api.registerRoute({
      id: 'diagnose',
      title: '问天诊断',
      component: DiagnosticsPage,
    }),
  );

  // oxlint-disable-next-line unicorn/prefer-single-call -- 与原版一样逐个登记：后一个注册抛错时，前面的注销函数已经在表里
  unregisterFns.push(
    api.registerMenuItem({
      id: 'wen-tian-diagnose',
      label: '问天诊断',
      icon: 'stethoscope',
      target: { type: 'plugin-route', routeId: 'diagnose' },
    }),
  );

  // oxlint-disable-next-line unicorn/prefer-single-call -- 与原版一样逐个登记：后一个注册抛错时，前面的注销函数已经在表里
  unregisterFns.push(
    api.registerWidget({
      id: 'wen-tian-health',
      title: '环境健康概览',
      component: HealthWidget,
      size: 'md',
    }),
  );

  api.log.info('问天诊断插件已激活');
}

export function deactivate(): void {
  while (unregisterFns.length > 0) {
    const fn = unregisterFns.pop();
    fn?.();
  }
}

const wenTianPlugin = { activate, deactivate };

export default wenTianPlugin;
