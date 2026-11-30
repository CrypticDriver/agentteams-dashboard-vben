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

const content = computed(() =>
  typeof renderProps.props.content === 'string'
    ? renderProps.props.content
    : '',
);

const Markdown = () => renderMarkdown(processor, content.value);
</script>

<template>
  <div class="prose prose-sm dark:prose-invert max-w-none">
    <Markdown />
  </div>
</template>
