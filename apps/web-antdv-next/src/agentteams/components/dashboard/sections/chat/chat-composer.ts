import type { Component } from 'vue';

import {
  Drama,
  Hash,
  HelpCircle,
  PersonStanding,
  Trash2,
  Users,
} from '@lucide/vue';

/** A single @mention that was inserted into the input */
export interface MentionEntry {
  displayName: string; // e.g. worker
  placeholder: string; // e.g. @worker  (what appears in the textarea)
  userId: string; // e.g. @worker:matrix.server
}

/** Composer-level edit session for the "ArrowUp edits my last message" flow */
export interface ComposerEditSession {
  eventId: string;
  initialText: string;
}

/** 成员候选：@ 提及下拉的数据源。 */
export interface ComposerMember {
  avatarUrl?: string;
  displayName: string;
  userId: string;
}

export interface SlashCommand {
  description: string;
  icon: Component;
  id: string;
  label: string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { id: 'help', label: '/help', description: '显示帮助信息', icon: HelpCircle },
  { id: 'clear', label: '/clear', description: '清空当前输入', icon: Trash2 },
  {
    id: 'members',
    label: '/members',
    description: '切换成员列表',
    icon: Users,
  },
  {
    id: 'me',
    label: '/me',
    description: '以动作形式发送 (如 /me 正在重启)',
    icon: Drama,
  },
  {
    id: 'shrug',
    label: '/shrug',
    description: String.raw`追加 ¯\_(ツ)_/¯ 发送`,
    icon: PersonStanding,
  },
  {
    id: 'topic',
    label: '/topic',
    description: '设置房间主题 (需参数)',
    icon: Hash,
  },
];
