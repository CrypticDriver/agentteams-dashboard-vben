<script setup lang="ts">
import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Check, Copy } from '@lucide/vue';

const props = defineProps<{ language?: string }>();

const copied = ref(false);
const codeRef = ref<HTMLElement | null>(null);

function handleCopy() {
  void navigator.clipboard.writeText(
    (codeRef.value?.textContent ?? '').replace(/\n$/, ''),
  );
  copied.value = true;
  setTimeout(() => {
    copied.value = false;
  }, 2000);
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
        class="h-6 w-6 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 transition-opacity"
        :aria-label="copied ? '已复制' : '复制代码'"
        @click="handleCopy"
      >
        <Check v-if="copied" class="w-3.5 h-3.5" aria-hidden="true" />
        <Copy v-else class="w-3.5 h-3.5" aria-hidden="true" />
      </Button>
    </div>
    <pre
      class="p-3 overflow-x-auto m-0"
    ><code ref="codeRef" :class="`text-xs ${props.language ? `language-${props.language}` : ''}`"><slot></slot></code></pre>
  </div>
</template>
