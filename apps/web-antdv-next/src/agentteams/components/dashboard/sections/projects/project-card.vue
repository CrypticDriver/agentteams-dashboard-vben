<script setup lang="ts">
import type { ProjectSummary } from '@/lib/agentteams-projects-api';

import ProjectStatusBadge from './status-views.vue';

// ----- Project card (card view) -----

defineProps<{
  project: ProjectSummary;
  selected: boolean;
}>();

const emit = defineEmits<{ select: [] }>();
</script>

<template>
  <button
    type="button"
    :class="`w-full text-left rounded-lg border p-3 text-xs transition-colors ${
      selected
        ? 'border-primary/50 bg-primary/5'
        : 'border-muted hover:bg-muted/50'
    }`"
    @click="emit('select')"
  >
    <div class="flex items-center justify-between gap-2">
      <span class="font-semibold truncate">{{ project.title }}</span>
      <ProjectStatusBadge :status="project.status" />
    </div>
    <p class="text-xs text-muted-foreground font-mono mt-1 truncate">
      {{ project.project_id }}
    </p>
    <p class="text-xs text-muted-foreground mt-1">
      {{ project.team_id ? `团队 ${project.team_id} · ` : ''
      }}{{ project.plan_type ?? 'dag' }} · {{ project.mode ?? 'project' }}
    </p>
  </button>
</template>
