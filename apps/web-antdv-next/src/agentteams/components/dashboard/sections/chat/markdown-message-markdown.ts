import type { VNode } from 'vue';

import type {
  MarkdownRenderContext,
  MarkdownRenderers,
} from './markdown-message-render';

import { defineComponent, h } from 'vue';

import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

import { QUOTE_CLASS } from './markdown-message';
import MarkdownMessageCodeBlock from './markdown-message-code-block.vue';
import {
  createMarkdownProcessor,
  renderMarkdown,
} from './markdown-message-render';
import { chatMarkdownSchema } from './sanitize-schema';

const processor = createMarkdownProcessor(
  [remarkGfm, remarkMath],
  [
    rehypeRaw,
    [rehypeSanitize, chatMarkdownSchema],
    rehypeHighlight,
    rehypeKatex,
  ],
);

function wrap(tag: string, className: string) {
  return ({ children, key }: MarkdownRenderContext): VNode =>
    h(tag, { class: className, key }, children ?? undefined);
}

const RENDERERS: MarkdownRenderers = {
  code({ children, key, rest }) {
    const { class: classValue, ...others } = rest;
    const className = typeof classValue === 'string' ? classValue : undefined;
    const language = /\blanguage-(\S+)/.exec(className ?? '')?.[1];
    if (className?.includes('language-')) {
      return h(
        MarkdownMessageCodeBlock,
        { language, key },
        { default: () => children },
      );
    }
    return h(
      'code',
      { class: 'bg-muted px-1 py-0.5 rounded text-xs', ...others, key },
      children ?? undefined,
    );
  },
  pre: wrap('div', 'my-1'),
  p: wrap('p', 'mb-1 last:mb-0 leading-relaxed'),
  h1: wrap('h1', 'text-base font-semibold mt-2 mb-1 first:mt-0'),
  h2: wrap('h2', 'text-sm font-semibold mt-2 mb-1 first:mt-0'),
  h3: wrap('h3', 'text-sm font-semibold mt-1.5 mb-0.5 first:mt-0'),
  h4: wrap('h4', 'text-sm font-medium mt-1 mb-0.5 first:mt-0'),
  ul: wrap('ul', 'list-disc pl-4 mb-1'),
  ol: wrap('ol', 'list-decimal pl-4 mb-1'),
  li: wrap('li', 'mb-0.5'),
  a: ({ children, key, rest }) =>
    h(
      'a',
      {
        href: rest.href,
        target: '_blank',
        rel: 'noopener noreferrer',
        class: 'text-primary underline underline-offset-2',
        key,
      },
      children ?? undefined,
    ),
  table: ({ children, key }) =>
    h('div', { class: 'overflow-x-auto my-2', key }, [
      h(
        'table',
        { class: 'text-xs border-collapse border border-border' },
        children ?? undefined,
      ),
    ]),
  th: wrap('th', 'border border-border px-2 py-1 bg-muted'),
  td: wrap('td', 'border border-border px-2 py-1'),
  blockquote: wrap('blockquote', QUOTE_CLASS),
  hr: ({ key }) => h('hr', { class: 'border-border my-2', key }),
  img: ({ key, rest }) =>
    h('img', {
      src: rest.src,
      alt: rest.alt,
      class: 'max-w-full max-h-64 rounded-lg object-contain my-2',
      loading: 'lazy',
      key,
    }),
  details: wrap(
    'details',
    'my-2 rounded-lg border border-border/50 overflow-hidden',
  ),
  summary: wrap(
    'summary',
    'px-3 py-2 cursor-pointer hover:bg-accent/50 transition-colors text-sm font-medium',
  ),
  input({ key, rest }) {
    const { type, checked, ...others } = rest;
    if (type === 'checkbox') {
      return h('input', {
        type: 'checkbox',
        checked,
        readonly: true,
        class: 'mr-1 rounded border-border',
        ...others,
        key,
      });
    }
    return h('input', { type, ...others, key });
  },
};

export const MarkdownMessageMarkdown = defineComponent({
  name: 'MarkdownMessageMarkdown',
  props: {
    content: { type: String, required: true },
  },
  setup(props) {
    return () => renderMarkdown(processor, props.content, RENDERERS);
  },
});
