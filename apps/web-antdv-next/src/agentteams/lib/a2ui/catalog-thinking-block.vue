<script setup lang="ts">
import type { CatalogRenderProps } from './catalog-renderer';

import { computed, ref } from 'vue';

import { Brain, ChevronDown, ChevronRight, Loader2 } from '@lucide/vue';

const renderProps = defineProps<CatalogRenderProps>();

const content = computed(() =>
  typeof renderProps.props.content === 'string'
    ? renderProps.props.content
    : '',
);
const title = computed(() =>
  typeof renderProps.props.title === 'string' && renderProps.props.title
    ? renderProps.props.title
    : '思考过程',
);
const isStreaming = computed(() => renderProps.props.isStreaming === true);
const userOpen = ref<boolean | null>(null);
const open = computed(() => userOpen.value ?? isStreaming.value);
</script>

<template>
  <div
    class="my-2 rounded-lg border border-amber-500/20 bg-amber-500/5 overflow-hidden"
  >
    <button
      class="flex items-center gap-2 w-full px-3 py-2 text-left hover:bg-amber-500/10 transition-colors"
      @click="userOpen = !(userOpen ?? isStreaming)"
    >
      <Loader2
        v-if="isStreaming"
        class="w-4 h-4 text-amber-500 animate-spin"
        aria-hidden="true"
      />
      <Brain v-else class="w-4 h-4 text-amber-500" aria-hidden="true" />
      <span
        class="text-xs font-medium text-amber-600 dark:text-amber-400 flex-1"
        v-text="title"
      ></span>
      <span
        v-if="isStreaming"
        class="text-xs text-amber-500 animate-pulse mr-2"
        v-text="'思考中...'"
      ></span>
      <ChevronDown
        v-if="open"
        class="w-3.5 h-3.5 text-muted-foreground"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="w-3.5 h-3.5 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
    <div v-if="open && content" class="px-3 pb-3 border-t border-amber-500/10">
      <pre
        :class="`mt-2 text-xs text-muted-foreground whitespace-pre-wrap font-mono leading-relaxed ${isStreaming ? 'animate-pulse' : ''}`"
        v-text="content"
      ></pre>
    </div>
  </div>
</template>
