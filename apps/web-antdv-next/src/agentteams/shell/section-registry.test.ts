import { atAliases, atPages } from '@/routes';
import { describe, expect, it } from 'vitest';

import {
  hasSection,
  isBareSection,
  isConversationSection,
  REPLAY_SECTION,
  resolveSection,
  sectionFile,
  TRACING_DEMO_SECTION,
} from './section-registry';

const SECTIONS = '../components/dashboard/sections';

describe('sectionFile（原版 sectionMap）', () => {
  it.each([
    ['overview', `${SECTIONS}/overview-section.vue`],
    ['chat', `${SECTIONS}/chat/ChatSection.vue`],
    ['my-teams', `${SECTIONS}/chat/ChatSection.vue`],
    ['my-workbench', `${SECTIONS}/my-workbench-section.vue`],
    ['tasks', `${SECTIONS}/tasks-section.vue`],
    ['artifacts', `${SECTIONS}/artifacts-section.vue`],
    ['coding-runs', `${SECTIONS}/coding-runs-section.vue`],
    ['loops', `${SECTIONS}/loops-section.vue`],
    ['resources', `${SECTIONS}/resources-section.vue`],
    ['team-agents', `${SECTIONS}/team-agents/team-agents-section.vue`],
    ['workers', `${SECTIONS}/team-agents/team-agents-section.vue`],
    ['teams', `${SECTIONS}/team-agents/team-agents-section.vue`],
    ['humans', `${SECTIONS}/humans-section.vue`],
    ['managers', `${SECTIONS}/managers-section.vue`],
    ['skills', `${SECTIONS}/resource-center-section.vue`],
    ['models', `${SECTIONS}/models-section.vue`],
    ['tools', `${SECTIONS}/mcps/mcp-servers-section.vue`],
    ['knowledge', `${SECTIONS}/knowledge-section.vue`],
    ['files', `${SECTIONS}/files-section.vue`],
    ['audit', `${SECTIONS}/audit-section.vue`],
    ['tracing', `${SECTIONS}/tracing-section.vue`],
  ])('%s → %s', (section, file) => {
    expect(sectionFile(section)).toBe(file);
  });

  it('清单里的每个页面与别名都有入口文件', () => {
    const overview = sectionFile('overview');
    const sections = [
      ...atPages.map((page) => page.section),
      ...atAliases.map((alias) => alias.section),
    ];
    for (const section of sections) {
      expect(sectionFile(section)).toMatch(/\.vue$/);
    }
    expect(
      sections.filter(
        (section) =>
          section !== 'overview' && sectionFile(section) === overview,
      ),
    ).toEqual([]);
  });

  it('未知 section 回落到总览（原版同）', () => {
    expect(sectionFile('nope')).toBe(sectionFile('overview'));
  });

  it('插件页与回放页', () => {
    expect(sectionFile('plugin-route:acme/board')).toBe(
      '../components/plugins/plugin-route-view.vue',
    );
    expect(sectionFile(REPLAY_SECTION)).toBe(
      '../components/replay/replay-page.vue',
    );
  });

  it('链路追踪演示页：独立入口文件，和回放页一样不套外壳', () => {
    expect(sectionFile(TRACING_DEMO_SECTION)).toBe(
      '../components/tracing-demo/tracing-demo-page.vue',
    );
    expect(hasSection(TRACING_DEMO_SECTION)).toBe(true);
    expect(resolveSection(TRACING_DEMO_SECTION).props).toEqual({});
    expect(isBareSection(TRACING_DEMO_SECTION)).toBe(true);
    expect(isBareSection(REPLAY_SECTION)).toBe(true);
    for (const page of atPages) {
      expect(isBareSection(page.section)).toBe(false);
    }
  });
});

describe('resolveSection', () => {
  it('只有助手 / 我的团队是会话类页面', () => {
    expect(isConversationSection('chat')).toBe(true);
    expect(isConversationSection('my-teams')).toBe(true);
    for (const page of atPages) {
      expect(resolveSection(page.section).conversation).toBe(
        page.section === 'chat' || page.section === 'my-teams',
      );
    }
    expect(resolveSection(REPLAY_SECTION).conversation).toBe(false);
  });

  it('未转写的页面给占位组件并带上待转写的文件路径；已转写的给原版外壳的 props', () => {
    const cases: Array<[section: string, props: Record<string, unknown>]> = [
      ['chat', { view: 'assistants' }],
      ['my-teams', { view: 'teams' }],
      ['tasks', {}],
      ['plugin-route:acme/board', { sectionId: 'plugin-route:acme/board' }],
      [REPLAY_SECTION, {}],
    ];
    for (const [section, props] of cases) {
      const resolved = resolveSection(section);
      expect(resolved.file).toBe(sectionFile(section));
      expect(resolved.ported).toBe(hasSection(section));
      expect(resolved.component).toBeTruthy();
      expect(resolved.props).toEqual(
        resolved.ported
          ? props
          : {
              file: sectionFile(section).replace('../', 'src/agentteams/'),
              section,
            },
      );
    }
  });

  it('同一入口文件复用同一个组件', () => {
    expect(resolveSection('workers').component).toBe(
      resolveSection('team-agents').component,
    );
    expect(resolveSection('chat').component).toBe(
      resolveSection('my-teams').component,
    );
  });
});
