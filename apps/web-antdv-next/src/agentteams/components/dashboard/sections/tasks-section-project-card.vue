<script setup lang="ts">
import type { BoardProject } from '@/hooks/use-task-board';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  handleActivate,
  INTERACTIVE_CARD_CLASS,
} from '@/lib/interaction-states';
import {
  AlertTriangle,
  Crown,
  Layers,
  ListTodo,
  Loader2,
  Users,
} from '@lucide/vue';

import MetaEditorEntry from './projects/meta-editor-entry.vue';
import ProjectStatusBadge from './tasks-section-project-status-badge.vue';

const props = defineProps<{
  project: BoardProject;
  selected: boolean;
  taskCount: number;
}>();

const emit = defineEmits<{ metaSaved: []; select: [id: string] }>();

const allItems = computed(() => props.project.phases.flatMap((p) => p.items));
const done = computed(() => allItems.value.filter((i) => i.done).length);
const total = computed(() => allItems.value.length);
const inProgress = computed(
  () => allItems.value.filter((i) => i.inProgress).length,
);
const blocked = computed(() => allItems.value.filter((i) => i.blocked).length);
const progressPct = computed(() =>
  total.value === 0 ? 0 : Math.round((done.value / total.value) * 100),
);

function select() {
  emit('select', props.project.runId);
}
const onKeydown = handleActivate(select);
</script>

<template>
  <Card
    role="button"
    tabindex="0"
    :aria-pressed="selected"
    :class="`glass-card ${INTERACTIVE_CARD_CLASS} ${
      selected ? 'border-violet-500/50 ring-1 ring-violet-500/30' : ''
    }`"
    @click="select"
    @keydown="onKeydown"
  >
    <CardContent class="p-4 space-y-3">
      <div class="flex items-start gap-2 flex-wrap">
        <ProjectStatusBadge :status="project.status" />
        <Badge variant="outline" class="text-xs gap-1">
          <Layers class="h-2.5 w-2.5" aria-hidden="true" />
          {{ project.phases.length }} 阶段
        </Badge>
        <Badge variant="outline" class="text-xs gap-1">
          <ListTodo class="h-2.5 w-2.5" aria-hidden="true" />
          {{ taskCount }} 任务
        </Badge>
      </div>
      <div>
        <div class="flex items-center gap-2 flex-wrap">
          <p class="text-sm font-semibold">{{ project.name }}</p>
          <!-- 项目 meta 编辑入口（仅 Controller API 项目有 meta 端点；
               405/404 → 入口自隐藏） -->
          <MetaEditorEntry
            v-if="project.source === 'api'"
            kind="project"
            :id="project.runId"
            :title="project.name"
            :team-id="project.teamId"
            @saved="emit('metaSaved')"
          />
        </div>
        <p class="text-xs text-muted-foreground font-mono mt-0.5">
          {{ project.runId }}
        </p>
      </div>
      <div class="space-y-1">
        <div
          class="flex items-center justify-between text-xs text-muted-foreground"
        >
          <span>plan 进度</span>
          <span>{{ done }}/{{ total }} · {{ progressPct }}%</span>
        </div>
        <Progress :value="progressPct" class="h-1.5" />
      </div>
      <div
        class="flex items-center gap-2 text-xs text-muted-foreground flex-wrap"
      >
        <span v-if="project.leader" class="flex items-center gap-1">
          <Crown class="h-3 w-3" aria-hidden="true" />
          {{ project.leader }}
        </span>
        <span v-if="project.workers.length > 0" class="flex items-center gap-1">
          <Users class="h-3 w-3" aria-hidden="true" />
          {{ project.workers.length }} Worker
        </span>
        <span
          v-if="inProgress > 0"
          class="flex items-center gap-1 text-violet-600 dark:text-violet-400"
        >
          <Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" />
          {{ inProgress }} 进行中
        </span>
        <span
          v-if="blocked > 0"
          class="flex items-center gap-1 text-red-600 dark:text-red-400"
        >
          <AlertTriangle class="h-3 w-3" aria-hidden="true" />
          {{ blocked }} 阻塞
        </span>
      </div>
    </CardContent>
  </Card>
</template>
