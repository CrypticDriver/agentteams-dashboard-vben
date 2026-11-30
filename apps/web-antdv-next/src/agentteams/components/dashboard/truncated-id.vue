<script setup lang="ts">
import { computed } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const props = defineProps<{
  label: string;
  value: string;
}>();

const truncated = computed(() =>
  props.value.length > 16
    ? `${props.value.slice(0, 8)}...${props.value.slice(-4)}`
    : props.value,
);
</script>

<template>
  <span
    v-if="!props.value || props.value === '-'"
    class="text-xs text-muted-foreground"
  >
    -
  </span>
  <div v-else class="flex items-center gap-1 min-w-0 ml-2">
    <Tooltip>
      <TooltipTrigger>
        <span class="font-mono text-xs truncate max-w-[60%] cursor-help">
          {{ truncated }}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <p class="font-mono text-xs break-all">{{ props.value }}</p>
        <p class="text-xs text-muted-foreground mt-1">
          点击复制按钮复制完整 {{ props.label }}
        </p>
      </TooltipContent>
    </Tooltip>
    <CopyButton :text="props.value" />
  </div>
</template>
