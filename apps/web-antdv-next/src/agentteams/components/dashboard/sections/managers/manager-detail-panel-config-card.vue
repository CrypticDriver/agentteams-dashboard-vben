<script setup lang="ts">
import type { Component } from 'vue';

import { ChevronRight } from '@lucide/vue';

const props = defineProps<{
  disabled: boolean;
  icon: Component;
  summary: string;
  title: string;
}>();

const emit = defineEmits<{
  click: [];
}>();
</script>

<template>
  <button
    type="button"
    :aria-label="props.title"
    :disabled="props.disabled"
    class="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border bg-card p-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
    @click="emit('click')"
  >
    <component
      :is="props.icon"
      class="size-4 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
    <span class="min-w-0 flex-1">
      <span class="block text-xs font-semibold">{{ props.title }}</span>
      <span
        class="block truncate text-xs text-muted-foreground"
        :title="props.summary"
      >
        {{ props.summary }}
      </span>
    </span>
    <ChevronRight
      v-if="!props.disabled"
      class="size-3.5 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
  </button>
</template>
