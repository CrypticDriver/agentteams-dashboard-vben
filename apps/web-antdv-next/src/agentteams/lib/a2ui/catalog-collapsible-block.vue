<script setup lang="ts">
import type { CatalogRenderProps } from './catalog-renderer';

import { computed, ref } from 'vue';

import { ChevronDown, ChevronRight } from '@lucide/vue';

const renderProps = defineProps<CatalogRenderProps>();

const title = computed(() =>
  typeof renderProps.props.title === 'string' ? renderProps.props.title : '',
);
const open = ref((renderProps.props.defaultOpen as boolean) ?? false);

const Content = () => renderProps.buildChild('content');
</script>

<template>
  <div class="my-2 rounded-lg border border-border/50 overflow-hidden">
    <button
      class="flex items-center gap-2 w-full px-3 py-2 text-left hover:bg-accent/50 transition-colors"
      @click="open = !open"
    >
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
      <span class="text-xs font-medium">{{ title }}</span>
    </button>
    <div v-if="open" class="px-3 pb-3 border-t border-border/30">
      <Content />
    </div>
  </div>
</template>
