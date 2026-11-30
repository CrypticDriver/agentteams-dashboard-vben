<script setup lang="ts">
import type { CatalogRenderProps } from './catalog-renderer';

import { computed } from 'vue';

import {
  createMarkdownProcessor,
  renderMarkdown,
} from '@/components/dashboard/sections/chat/markdown-message-render';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';

const renderProps = defineProps<CatalogRenderProps>();

const processor = createMarkdownProcessor([remarkGfm], [rehypeHighlight]);

const text = computed(() =>
  typeof renderProps.props.text === 'string' ? renderProps.props.text : '',
);
const isStreaming = computed(() => renderProps.props.isStreaming === true);

const Markdown = () => renderMarkdown(processor, text.value);
</script>

<template>
  <div
    :class="`prose prose-sm dark:prose-invert max-w-none ${isStreaming ? 'animate-pulse' : ''}`"
  >
    <Markdown />
    <span
      v-if="isStreaming"
      class="inline-block w-2 h-4 bg-foreground/60 animate-pulse ml-0.5"
    ></span>
  </div>
</template>
