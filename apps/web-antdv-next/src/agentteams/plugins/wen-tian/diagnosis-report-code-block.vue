<script setup lang="ts">
import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Check, Copy } from '@lucide/vue';

const props = defineProps<{
  code: string;
  language?: string;
}>();

const copied = ref(false);

function handleCopy(): void {
  void navigator.clipboard.writeText(props.code).then(() => {
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 2000);
  });
}
</script>

<template>
  <div
    class="relative group my-2 rounded-lg overflow-hidden border bg-muted/50"
  >
    <div
      class="flex items-center justify-between px-3 py-1.5 bg-muted text-xs text-muted-foreground"
    >
      <span>{{ props.language || 'code' }}</span>
      <Button
        variant="ghost"
        size="icon"
        class="h-6 w-6 opacity-60 group-hover:opacity-100 transition-opacity"
        title="复制代码"
        @click="handleCopy"
      >
        <Check v-if="copied" class="w-3.5 h-3.5" />
        <Copy v-else class="w-3.5 h-3.5" />
      </Button>
    </div>
    <pre
      class="p-3 overflow-x-auto m-0 text-xs"
    ><code>{{ props.code }}</code></pre>
  </div>
</template>
