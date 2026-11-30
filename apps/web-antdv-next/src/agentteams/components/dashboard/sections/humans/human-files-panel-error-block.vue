<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { describeHumanFileError } from '@/lib/human-files-api';
import { cn } from '@/lib/utils';
import { History, ShieldAlert } from '@lucide/vue';

const props = defineProps<{
  error: unknown;
}>();

const emit = defineEmits<{
  retry: [];
}>();

const state = computed(() => describeHumanFileError(props.error));
</script>

<template>
  <div
    role="alert"
    :class="
      cn(
        'flex items-center gap-2 rounded-lg border p-3 text-xs',
        state.kind === 'error'
          ? 'border-destructive/30 bg-destructive/5 text-destructive'
          : 'border-amber-500/30 bg-amber-500/5 text-amber-600 dark:text-amber-400',
      )
    "
  >
    <component
      :is="state.kind === 'forbidden' ? ShieldAlert : History"
      class="h-4 w-4 shrink-0"
      aria-hidden="true"
    />
    <span class="min-w-0 flex-1 break-words">{{ state.message }}</span>
    <Button
      v-if="state.kind === 'error'"
      variant="ghost"
      size="sm"
      @click="emit('retry')"
    >
      重试
    </Button>
  </div>
</template>
