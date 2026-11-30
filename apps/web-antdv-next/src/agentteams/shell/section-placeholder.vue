<script setup lang="ts">
import { computed } from 'vue';

import { pageBySection } from '@/routes';
import { Construction } from '@lucide/vue';

const props = defineProps<{
  /** 该页入口组件应放的位置。 */
  file: string;
  section: string;
}>();

const title = computed(
  () => pageBySection(props.section)?.title ?? props.section,
);
</script>

<template>
  <div
    class="flex flex-col items-center justify-center px-4 py-16"
    data-testid="at-section-placeholder"
    :data-section="props.section"
  >
    <div
      class="bg-muted mb-4 flex h-14 w-14 items-center justify-center rounded-full"
    >
      <Construction class="text-muted-foreground h-7 w-7" />
    </div>
    <p class="mb-1 text-lg font-medium">该页面尚未转写</p>
    <p class="text-muted-foreground mb-4 max-w-md text-center text-sm">
      {{ title }}
    </p>
    <p
      class="text-muted-foreground max-w-md text-center font-mono text-xs break-all"
    >
      {{ props.file }}
    </p>
  </div>
</template>
