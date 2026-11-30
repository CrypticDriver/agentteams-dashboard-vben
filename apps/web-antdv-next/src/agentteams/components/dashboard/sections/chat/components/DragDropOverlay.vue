<script setup lang="ts">
import type { DragDropOverlayProps } from './DragDropOverlay';

import { Upload } from '@lucide/vue';

const props = withDefaults(defineProps<DragDropOverlayProps>(), {
  description: undefined,
  label: '拖入文件以上传',
});
</script>

<template>
  <div
    v-if="props.active"
    data-testid="chat-drop-overlay"
    role="status"
    aria-live="polite"
    class="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-primary/10 backdrop-blur-sm"
  >
    <div
      class="flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-primary/60 bg-background/80 px-8 py-6 text-foreground shadow-lg"
    >
      <Upload class="h-8 w-8 text-primary" aria-hidden="true" />
      <span class="text-base font-medium">{{ props.label }}</span>
      <span v-if="props.description" class="text-xs text-muted-foreground">
        {{ props.description }}
      </span>
    </div>
  </div>
</template>
