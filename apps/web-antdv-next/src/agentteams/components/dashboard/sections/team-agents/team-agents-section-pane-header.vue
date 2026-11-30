<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { ArrowLeft } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    meta?: string;
    /** 传了才渲染「返回」（narrow 详情整页）。 */
    onBack?: () => void;
    title: string;
  }>(),
  { meta: undefined, onBack: undefined },
);
</script>

<template>
  <div
    class="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2"
  >
    <div class="flex min-w-0 items-center gap-1">
      <Button
        v-if="props.onBack"
        variant="ghost"
        size="sm"
        class="min-h-11 min-w-11 shrink-0 gap-1 px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        @click="props.onBack()"
      >
        <ArrowLeft class="size-3.5" aria-hidden="true" />
        返回
      </Button>
      <h2 class="truncate text-sm font-semibold">{{ props.title }}</h2>
    </div>
    <span
      v-if="props.meta"
      class="shrink-0 text-xs tabular-nums text-muted-foreground"
    >
      {{ props.meta }}
    </span>
  </div>
</template>
