/**
 * section id → 页面组件，对应原版 `agent-teams-dashboard.tsx` 的 `sectionMap`。
 *
 * 组件按 1:1 镜像路径放在 `@/components/dashboard/sections/**`，这里用
 * `import.meta.glob` 懒加载：文件还没转写时不会导致构建失败，页面显示
 * "该页面尚未转写"占位；文件落地后无需改这里。
 */
import type { Component } from 'vue';

import { defineAsyncComponent } from 'vue';

import { isPluginSectionId } from '@/lib/plugins/types';

import SectionPlaceholder from './section-placeholder.vue';

type SectionModule = { default: Component };
type SectionLoader = () => Promise<SectionModule>;

/** 只收页面入口文件，不把 sections 目录下每个子组件都变成懒加载入口。 */
const loaders: Record<string, SectionLoader> = import.meta.glob<SectionModule>([
  '../components/dashboard/sections/*-section.vue',
  '../components/dashboard/sections/team-agents/team-agents-section.vue',
  '../components/dashboard/sections/mcps/mcp-servers-section.vue',
  '../components/dashboard/sections/chat/ChatSection.vue',
  '../components/plugins/plugin-route-view.vue',
  '../components/replay/replay-page.vue',
  '../components/tracing-demo/tracing-demo-page.vue',
]);

const SECTIONS_DIR = '../components/dashboard/sections';

/** section id → 入口文件（相对本目录）。 */
export const SECTION_FILES: Record<string, string> = {
  artifacts: `${SECTIONS_DIR}/artifacts-section.vue`,
  audit: `${SECTIONS_DIR}/audit-section.vue`,
  chat: `${SECTIONS_DIR}/chat/ChatSection.vue`,
  'coding-runs': `${SECTIONS_DIR}/coding-runs-section.vue`,
  files: `${SECTIONS_DIR}/files-section.vue`,
  humans: `${SECTIONS_DIR}/humans-section.vue`,
  knowledge: `${SECTIONS_DIR}/knowledge-section.vue`,
  loops: `${SECTIONS_DIR}/loops-section.vue`,
  managers: `${SECTIONS_DIR}/managers-section.vue`,
  models: `${SECTIONS_DIR}/models-section.vue`,
  'my-teams': `${SECTIONS_DIR}/chat/ChatSection.vue`,
  'my-workbench': `${SECTIONS_DIR}/my-workbench-section.vue`,
  overview: `${SECTIONS_DIR}/overview-section.vue`,
  resources: `${SECTIONS_DIR}/resources-section.vue`,
  skills: `${SECTIONS_DIR}/resource-center-section.vue`,
  tasks: `${SECTIONS_DIR}/tasks-section.vue`,
  'team-agents': `${SECTIONS_DIR}/team-agents/team-agents-section.vue`,
  teams: `${SECTIONS_DIR}/team-agents/team-agents-section.vue`,
  tools: `${SECTIONS_DIR}/mcps/mcp-servers-section.vue`,
  tracing: `${SECTIONS_DIR}/tracing-section.vue`,
  workers: `${SECTIONS_DIR}/team-agents/team-agents-section.vue`,
};

/** 回放页（原版 `app/replay/[id]`）在本表里的 section id；不进 section store。 */
export const REPLAY_SECTION = 'replay';
/** 链路追踪演示页（原版 `app/tracing-demo`）；同样不进 section store。 */
export const TRACING_DEMO_SECTION = 'tracing-demo';

/** 不套外壳的页面（原版 `app/` 下独立于 `page.tsx` 的两个路由）。 */
export function isBareSection(section: string): boolean {
  return section === REPLAY_SECTION || section === TRACING_DEMO_SECTION;
}

const PLUGIN_ROUTE_VIEW_FILE = '../components/plugins/plugin-route-view.vue';
const REPLAY_PAGE_FILE = '../components/replay/replay-page.vue';
const TRACING_DEMO_PAGE_FILE =
  '../components/tracing-demo/tracing-demo-page.vue';

export interface ResolvedSection {
  /** 页面组件（懒加载）；未转写时是占位组件。 */
  component: Component;
  /** 会话类页面（助手 / 我的团队）：占满整列，不套滚动容器。 */
  conversation: boolean;
  /** 入口文件（相对 `shell/`）。 */
  file: string;
  /** 入口文件是否已存在。 */
  ported: boolean;
  /** 传给页面组件的 props（原版外壳传的那几个）。 */
  props: Record<string, unknown>;
}

/** section 的入口文件；未知 section 同原版回落到总览。 */
export function sectionFile(section: string): string {
  if (section === REPLAY_SECTION) return REPLAY_PAGE_FILE;
  if (section === TRACING_DEMO_SECTION) return TRACING_DEMO_PAGE_FILE;
  if (isPluginSectionId(section)) return PLUGIN_ROUTE_VIEW_FILE;
  return SECTION_FILES[section] ?? (SECTION_FILES.overview as string);
}

export function isConversationSection(section: string): boolean {
  return section === 'chat' || section === 'my-teams';
}

/** 入口文件是否已转写。 */
export function hasSection(section: string): boolean {
  return sectionFile(section) in loaders;
}

function sectionProps(section: string): Record<string, unknown> {
  if (isPluginSectionId(section)) return { sectionId: section };
  if (isConversationSection(section)) {
    return { view: section === 'my-teams' ? 'teams' : 'assistants' };
  }
  return {};
}

const asyncComponents = new Map<string, Component>();

function asyncComponentFor(file: string, loader: SectionLoader): Component {
  let component = asyncComponents.get(file);
  if (!component) {
    component = defineAsyncComponent(loader);
    asyncComponents.set(file, component);
  }
  return component;
}

export function resolveSection(section: string): ResolvedSection {
  const file = sectionFile(section);
  const loader = loaders[file];
  const conversation = isConversationSection(section);
  if (!loader) {
    return {
      component: SectionPlaceholder,
      conversation,
      file,
      ported: false,
      props: { file: file.replace('../', 'src/agentteams/'), section },
    };
  }
  return {
    component: asyncComponentFor(file, loader),
    conversation,
    file,
    ported: true,
    props: sectionProps(section),
  };
}
