<script setup lang="ts">
// 子会话树的一行（原版 SpawnNodeRow；递归行在渲染前已拍平）。
import type { SpawnNode } from '@/lib/agentteams-projects-api';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { spawnDescendantCount, spawnRowName } from '@/lib/spawns';
import { ChevronDown, ChevronRight, MessageSquare } from '@lucide/vue';

import { fmtSpawnTime, STATUS_META } from './project-spawns-panel';
import SpawnSessionMessages from './project-spawns-panel-session-messages.vue';

const props = defineProps<{
  collapsed: boolean;
  depth: number;
  hasChildren: boolean;
  messagesOpen: boolean;
  node: SpawnNode;
  projectId: string;
}>();

const emit = defineEmits<{
  toggleCollapse: [];
  toggleMessages: [];
}>();

const meta = computed(() => STATUS_META[props.node.status]);
const last = computed(() => fmtSpawnTime(props.node.last_activity));
const created = computed(() => fmtSpawnTime(props.node.created_at));
const descendants = computed(() => spawnDescendantCount(props.node));
const tools = computed(() => props.node.allowedTools ?? []);
const skills = computed(() => props.node.skills ?? []);
</script>

<template>
  <div class="min-w-0">
    <div
      class="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1"
      :style="{ paddingLeft: `${depth * 14}px` }"
    >
      <button
        v-if="hasChildren"
        type="button"
        :aria-expanded="!collapsed"
        :aria-label="`展开或收起 ${spawnRowName(node)}`"
        class="flex size-11 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
        @click="emit('toggleCollapse')"
      >
        <ChevronRight v-if="collapsed" class="h-4 w-4" aria-hidden="true" />
        <ChevronDown v-else class="h-4 w-4" aria-hidden="true" />
      </button>
      <span v-else class="w-11 shrink-0" aria-hidden="true"></span>
      <span
        aria-hidden="true"
        title="子会话状态"
        :class="`size-2 shrink-0 rounded-full ${meta.dot}`"
      ></span>
      <span
        class="min-w-0 flex-1 truncate text-xs font-medium"
        :title="node.session_id"
      >
        {{ spawnRowName(node) }}
      </span>
      <Badge variant="outline" :class="`shrink-0 text-xs ${meta.badge}`">
        {{ meta.label }}
      </Badge>
      <Badge
        v-if="descendants > 0"
        variant="outline"
        class="shrink-0 text-xs text-muted-foreground"
      >
        {{ descendants }} 子会话
      </Badge>
      <span
        v-if="last"
        class="shrink-0 text-xs text-muted-foreground"
        :title="`最近活动 ${node.last_activity}`"
      >
        {{ last }}
      </span>
      <span
        v-if="created"
        class="shrink-0 text-xs text-muted-foreground"
        :title="`创建于 ${node.created_at}`"
      >
        创建 {{ created }}
      </span>
      <Button
        variant="ghost"
        size="sm"
        :aria-expanded="messagesOpen"
        class="min-h-11 shrink-0 gap-1 text-xs"
        @click="emit('toggleMessages')"
      >
        <MessageSquare class="h-3.5 w-3.5" aria-hidden="true" /> 消息
      </Button>
    </div>

    <div
      v-if="tools.length > 0 || skills.length > 0"
      class="flex flex-wrap items-center gap-1 pb-1"
      :style="{ paddingLeft: `${depth * 14 + 52}px` }"
    >
      <template v-if="tools.length > 0">
        <span class="text-xs text-muted-foreground">工具白名单</span>
        <Badge
          v-for="tool in tools"
          :key="`tool-${tool}`"
          variant="outline"
          class="text-xs"
        >
          {{ tool }}
        </Badge>
      </template>
      <template v-if="skills.length > 0">
        <span class="ml-2 text-xs text-muted-foreground">技能白名单</span>
        <Badge
          v-for="skill in skills"
          :key="`skill-${skill}`"
          variant="outline"
          class="border-sky-500/40 text-xs text-sky-700 dark:text-sky-400"
        >
          {{ skill }}
        </Badge>
      </template>
    </div>

    <div
      v-if="messagesOpen"
      class="min-w-0 pb-2"
      :style="{ paddingLeft: `${depth * 14 + 52}px` }"
    >
      <SpawnSessionMessages
        :project-id="projectId"
        :session-id="node.session_id"
      />
    </div>
  </div>
</template>
