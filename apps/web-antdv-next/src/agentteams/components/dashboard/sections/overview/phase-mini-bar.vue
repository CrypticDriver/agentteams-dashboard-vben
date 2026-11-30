<script setup lang="ts">
import { computed } from 'vue';

import { phaseMiniBarSegments } from '../overview-section';

const props = defineProps<{ workers: { phase: string }[] }>();

const segments = computed(() => phaseMiniBarSegments(props.workers));
</script>

<template>
  <div
    class="flex items-center gap-0.5 h-2 rounded-full overflow-hidden bg-muted/30 mt-1"
  >
    <div
      v-for="segment in segments"
      :key="segment.phase"
      class="h-full transition-all duration-500"
      :style="{ width: `${segment.pct}%`, backgroundColor: segment.color }"
      :title="`${segment.phase}: ${segment.count}`"
    ></div>
  </div>
</template>
