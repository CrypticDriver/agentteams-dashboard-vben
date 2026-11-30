<script setup lang="ts">
// 一个 Worker 的子会话分组（原版 SpawnWorkerGroup）。
import type { ProjectWorkerSpawns } from '@/lib/agentteams-projects-api';

import { computed, ref, useId } from 'vue';

import { Badge } from '@/components/ui/badge';
import {
  buildSpawnForest,
  countSpawnNodes,
  flattenSpawnTree,
} from '@/lib/spawns';
import { ChevronDown, ChevronRight, Users } from '@lucide/vue';

import { activationKeyDown } from './project-spawns-panel';
import SpawnNodeRow from './project-spawns-panel-node-row.vue';

const props = defineProps<{
  group: ProjectWorkerSpawns;
  projectId: string;
}>();

const collapsed = ref(new Set<string>());
const openMessages = ref(new Set<string>());
const open = ref(true);
const bodyId = useId();
const forest = computed(() => buildSpawnForest(props.group.spawns));
const rows = computed(() => flattenSpawnTree(forest.value, collapsed.value));

function toggleOpen() {
  open.value = !open.value;
}
const onToggleKeyDown = activationKeyDown(toggleOpen);

function toggled(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
</script>

<template>
  <div class="min-w-0">
    <button
      type="button"
      :aria-expanded="open"
      :aria-controls="bodyId"
      :aria-label="`展开或收起 ${group.worker}`"
      class="flex min-h-11 w-full min-w-0 flex-wrap items-center gap-1.5 text-left"
      @click="toggleOpen"
      @keydown="onToggleKeyDown"
    >
      <ChevronDown
        v-if="open"
        class="h-4 w-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="h-4 w-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <Users
        class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <span class="min-w-0 truncate text-xs font-semibold">
        {{ group.worker }}
      </span>
      <Badge variant="outline" class="text-xs text-muted-foreground">
        {{ countSpawnNodes(forest) }}
      </Badge>
    </button>
    <div :id="bodyId" :hidden="!open">
      <p v-if="rows.length === 0" class="pl-1 text-xs text-muted-foreground">
        该 Worker 暂无子会话
      </p>
      <template v-else>
        <SpawnNodeRow
          v-for="row in rows"
          :key="row.node.session_id"
          :node="row.node"
          :depth="row.depth"
          :has-children="row.hasChildren"
          :collapsed="collapsed.has(row.node.session_id)"
          :project-id="projectId"
          :messages-open="openMessages.has(row.node.session_id)"
          @toggle-collapse="collapsed = toggled(collapsed, row.node.session_id)"
          @toggle-messages="
            openMessages = toggled(openMessages, row.node.session_id)
          "
        />
      </template>
    </div>
  </div>
</template>
