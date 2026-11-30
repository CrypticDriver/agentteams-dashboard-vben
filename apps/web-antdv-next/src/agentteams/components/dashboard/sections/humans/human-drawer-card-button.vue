<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';

const props = defineProps<{
  disabled?: boolean;
  subtitle: string;
  title: string;
}>();

const emit = defineEmits<{
  click: [];
}>();
</script>

<template>
  <button
    type="button"
    :disabled="props.disabled"
    class="flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    @click="emit('click')"
  >
    <span class="mt-0.5 shrink-0 text-muted-foreground">
      <slot name="icon"></slot>
    </span>
    <span class="min-w-0 flex-1">
      <span class="block text-sm font-medium">{{ props.title }}</span>
      <span class="mt-0.5 block break-words text-xs text-muted-foreground">
        {{ props.subtitle }}
      </span>
    </span>
    <ChevronRight
      class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
  </button>
</template>
