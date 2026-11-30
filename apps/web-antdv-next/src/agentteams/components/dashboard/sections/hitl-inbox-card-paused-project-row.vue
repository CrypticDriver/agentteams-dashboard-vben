<script setup lang="ts">
// 原版 hitl-inbox-card.tsx 内的 `PausedProjectRow`。
import type { ProjectSummary } from '@/lib/agentteams-projects-api';
import type { PendingProjectKey } from '@/lib/hitl-inbox';

import { Badge } from '@/components/ui/badge';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { GitBranch, PauseCircle } from '@lucide/vue';

const props = defineProps<{ project: ProjectSummary }>();

function openProject(key: PendingProjectKey) {
  useHitlInboxStore.getState().setPendingProjectKey(key);
  // The projects section was merged into the task board (项目 view); the
  // pending key is consumed there to open the selected project's workflow.
  useSectionStore.getState().setActiveSection('tasks');
}
</script>

<template>
  <button
    type="button"
    class="w-full text-left rounded-lg border border-violet-500/20 bg-violet-500/5 hover:bg-violet-500/10 px-3 py-2 transition-colors"
    @click="
      openProject({ id: props.project.project_id, team: props.project.team_id })
    "
  >
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm font-medium truncate flex items-center gap-1.5">
        <PauseCircle
          class="w-3.5 h-3.5 text-violet-500 shrink-0"
          aria-hidden="true"
        />
        {{ props.project.title }}
      </span>
      <Badge
        variant="outline"
        class="text-xs h-4 px-1.5 border-violet-500/30 text-violet-600 dark:text-violet-400"
      >
        已暂停
      </Badge>
    </div>
    <div class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
      <GitBranch class="w-3 h-3 shrink-0" aria-hidden="true" />
      <span class="truncate font-mono">{{ props.project.project_id }}</span>
      <span v-if="props.project.team_id" class="truncate">
        · {{ props.project.team_id }}
      </span>
    </div>
  </button>
</template>
