<script setup lang="ts">
import type { VNode } from 'vue';

import { computed, Fragment, h } from 'vue';

import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

import ReportCodeBlock from './diagnosis-report-code-block.vue';

// ────────────────────────────────────────────
// Report rendering
// ────────────────────────────────────────────

/** Rich markdown renderer tuned for the AI diagnosis report. */
const props = defineProps<{
  content: string;
  streaming?: boolean;
}>();

type HastNodes = Parameters<typeof toJsxRuntime>[0];
type Child = null | string | undefined | VNode;
type Children = Child | Child[];

interface RenderContext {
  children: Children;
  key: string | undefined;
  /** Element attributes (HTML casing), without `children`. */
  rest: Record<string, unknown>;
}

// 原版用 react-markdown（默认配置 + remark-gfm）。这里按它的内部流程拼同一条管线：
// remark-parse → remark-gfm → remark-rehype（allowDangerousHtml）→ 原样 HTML 降级为
// 文本 → URL 属性过滤 → 交给各框架通用的 hast-util-to-jsx-runtime 出节点。
const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true });

const SAFE_PROTOCOL = /^(?:https?|ircs?|mailto|xmpp)$/i;

/** Same rule as react-markdown's `defaultUrlTransform`. */
function defaultUrlTransform(value: string): string {
  const colon = value.indexOf(':');
  const questionMark = value.indexOf('?');
  const numberSign = value.indexOf('#');
  const slash = value.indexOf('/');

  if (
    // If there is no protocol, it’s relative.
    colon === -1 ||
    // If the first colon is after a `?`, `#`, or `/`, it’s not a protocol.
    (slash !== -1 && colon > slash) ||
    (questionMark !== -1 && colon > questionMark) ||
    (numberSign !== -1 && colon > numberSign) ||
    // It is a protocol, it should be allowed.
    SAFE_PROTOCOL.test(value.slice(0, colon))
  ) {
    return value;
  }

  return '';
}

/** HTML attributes that hold URLs (`null` = on every element). */
const URL_ATTRIBUTES: Record<string, null | string[]> = {
  action: ['form'],
  cite: ['blockquote', 'del', 'ins', 'q'],
  data: ['object'],
  formAction: ['button', 'input'],
  href: ['a', 'area', 'base', 'link'],
  icon: ['menuitem'],
  itemId: null,
  manifest: ['html'],
  ping: ['a', 'area'],
  poster: ['video'],
  src: [
    'audio',
    'embed',
    'iframe',
    'img',
    'input',
    'script',
    'source',
    'track',
    'video',
  ],
};

/** Raw HTML becomes plain text, URL attributes go through the protocol filter. */
function sanitizeTree(node: HastNodes): void {
  if (node.type === 'element') {
    for (const [key, test] of Object.entries(URL_ATTRIBUTES)) {
      if (!Object.hasOwn(node.properties, key)) continue;
      if (test === null || test.includes(node.tagName)) {
        node.properties[key] = defaultUrlTransform(
          String(node.properties[key] || ''),
        );
      }
    }
  }
  if (node.type !== 'element' && node.type !== 'root') return;
  for (const [index, child] of node.children.entries()) {
    if (child.type === 'raw') {
      node.children[index] = { type: 'text', value: child.value };
    } else {
      sanitizeTree(child);
    }
  }
}

function wrap(tag: string, className: string) {
  return ({ children, key }: RenderContext): VNode =>
    h(tag, { class: className, key }, children ?? undefined);
}

const RENDERERS: Record<string, (context: RenderContext) => VNode> = {
  h1: wrap('h3', 'text-lg font-bold mt-3 mb-2 pb-1.5 border-b'),
  h2: wrap(
    'h4',
    'text-base font-semibold mt-4 mb-2 pb-1.5 border-b flex items-center gap-1.5',
  ),
  h3: wrap('h5', 'text-sm font-semibold mt-3 mb-1.5'),
  p: wrap('p', 'leading-relaxed mb-2 last:mb-0'),
  ul: wrap('ul', 'list-disc pl-5 mb-2 space-y-1'),
  ol: wrap('ol', 'list-decimal pl-5 mb-2 space-y-1'),
  li: wrap('li', 'leading-relaxed'),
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
  blockquote: wrap(
    'blockquote',
    'border-l-4 border-primary/40 pl-3 my-2 text-muted-foreground italic',
  ),
  hr: ({ key }) => h('hr', { class: 'my-3 border-border', key }),
  table: ({ children, key }) =>
    h('div', { class: 'overflow-x-auto my-2 rounded-md border', key }, [
      h(
        'table',
        { class: 'w-full text-xs border-collapse' },
        children ?? undefined,
      ),
    ]),
  thead: wrap('thead', 'bg-muted/60'),
  th: wrap(
    'th',
    'border-b px-2.5 py-1.5 text-left font-semibold whitespace-nowrap',
  ),
  td: wrap('td', 'border-b border-border/60 px-2.5 py-1.5 align-top'),
  code: ({ children, key, rest }) => {
    const { class: className, ...others } = rest;
    const code = String(children).replace(/\n$/, '');
    if (typeof className === 'string' && className.includes('language-')) {
      return h(ReportCodeBlock, {
        code,
        key,
        language: className.replace('language-', ''),
      });
    }
    // 与原版一致：这一支不带子节点（原版把 children 解构掉后没有再传回去），
    // 所以行内代码与不带语言的代码块渲染为空的 <code>。见 parity 文档 B2c 的偏差说明。
    return h('code', {
      class: 'bg-muted px-1 py-0.5 rounded text-xs font-mono',
      ...others,
      key,
    });
  },
  pre: wrap('div', 'my-1'),
};

function create(
  type: unknown,
  elementProps: Record<string, unknown>,
  key?: string,
): VNode {
  const { children: rawChildren, ...rest } = elementProps;
  const children = rawChildren as Children;
  if (type === Fragment) {
    const list = Array.isArray(children) ? children : [children];
    return h(Fragment, key === undefined ? null : { key }, list);
  }
  const tag = String(type);
  const render = RENDERERS[tag];
  if (render) return render({ children, key, rest });
  return h(tag, { ...rest, key }, children ?? undefined);
}

const tree = computed<VNode>(() => {
  const hast = processor.runSync(processor.parse(props.content));
  sanitizeTree(hast);
  return toJsxRuntime(hast, {
    Fragment,
    elementAttributeNameCase: 'html',
    ignoreInvalidStyle: true,
    jsx: create,
    jsxs: create,
    passKeys: true,
  }) as VNode;
});

const ReportBody = (): VNode => tree.value;
</script>

<template>
  <div class="text-sm">
    <ReportBody />
    <span
      v-if="props.streaming"
      class="inline-block w-2 h-4 ml-0.5 align-text-bottom rounded-sm bg-primary animate-pulse"
    ></span>
  </div>
</template>
