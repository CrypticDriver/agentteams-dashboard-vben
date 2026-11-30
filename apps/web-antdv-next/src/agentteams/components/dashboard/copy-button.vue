<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';

import { Button } from '@/components/ui/button';
import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';
import { Check, Copy } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    disabled?: boolean;
    label?: string;
    successLabel?: string;
    text: string;
  }>(),
  {
    class: undefined,
    disabled: false,
    label: '复制',
    successLabel: '已复制',
  },
);

const { copied, copy } = useCopyToClipboard();
</script>

<template>
  <Button
    variant="ghost"
    size="sm"
    class="h-6 w-6 p-0"
    :class="[props.class]"
    :title="copied ? props.successLabel : props.label"
    :aria-label="copied ? props.successLabel : props.label"
    :disabled="props.disabled"
    @click="copy(props.text)"
  >
    <Check v-if="copied" class="w-3 h-3 text-emerald-500" aria-hidden="true" />
    <Copy v-else class="w-3 h-3" aria-hidden="true" />
  </Button>
</template>
