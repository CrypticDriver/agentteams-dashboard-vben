import type { Component } from 'vue';

import { Bot, Hammer, Library, Users } from '@lucide/vue';

export interface WorkspaceMenu {
  icon: Component;
  id: string;
  label: string;
  sections: string[];
}

export const workspaceMenus: WorkspaceMenu[] = [
  { id: 'chat', label: '助手', icon: Bot, sections: ['chat'] },
  { id: 'my-teams', label: '我的团队', icon: Users, sections: ['my-teams'] },
  {
    id: 'my-workbench',
    label: '工作台',
    icon: Hammer,
    sections: [
      'my-workbench',
      'tasks',
      'artifacts',
      'coding-runs',
      'loops',
      'tracing',
    ],
  },
  {
    id: 'models',
    label: '资产中心',
    icon: Library,
    sections: ['models', 'tools', 'skills', 'knowledge', 'files'],
  },
  {
    id: 'resources',
    label: '成员与团队',
    icon: Users,
    sections: ['resources', 'team-agents', 'humans', 'managers'],
  },
];

export function workspaceMenuFor(section: string) {
  return workspaceMenus.find((menu) => menu.sections.includes(section));
}
