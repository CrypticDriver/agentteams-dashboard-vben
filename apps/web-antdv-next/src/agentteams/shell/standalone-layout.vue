<script setup lang="ts">
/**
 * 独立运行模式（`VITE_AT_STANDALONE=true`）的外层布局：只有 Vben 的布局骨架，
 * 不调用宿主（yudao）的任何接口。AgentTeams 自己的登录由 `AtPage` 内的入口
 * 鉴权门处理。
 */
import type { MenuRecordRaw } from '@vben/types';

import { computed, watch } from 'vue';

import { BasicLayout, UserDropdown } from '@vben/layouts';
import { preferences } from '@vben/preferences';
import { useAccessStore } from '@vben/stores';

import { useAccess } from '@/core/access';
import { getSessionAdapter } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';

import { filterStandaloneMenus, rememberFullMenus } from './standalone-menu';

const accessStore = useAccessStore();
const { level } = useAccess();
const sessionUser = useAgentTeamsStore((s) => s.sessionUser);
const taskBoardVisible = useAgentTeamsStore((s) => s.taskBoardVisible);

// 路由守卫生成的完整侧栏菜单；按等级 / 开关过滤后再交给布局。
const allMenus: MenuRecordRaw[] = rememberFullMenus(accessStore.accessMenus);

watch(
  [level, taskBoardVisible],
  ([currentLevel, taskBoard]) => {
    accessStore.setAccessMenus(
      filterStandaloneMenus(allMenus, {
        level: currentLevel,
        taskBoardVisible: taskBoard,
      }),
    );
  },
  { immediate: true },
);

const avatar = computed(() => preferences.app.defaultAvatar);

async function handleLogout() {
  await getSessionAdapter().logout();
}
</script>

<template>
  <BasicLayout @clear-preferences-and-logout="handleLogout">
    <template #user-dropdown>
      <UserDropdown
        :avatar
        :text="sessionUser ?? ''"
        @logout="handleLogout"
        @clear-preferences-and-logout="handleLogout"
      />
    </template>
  </BasicLayout>
</template>
