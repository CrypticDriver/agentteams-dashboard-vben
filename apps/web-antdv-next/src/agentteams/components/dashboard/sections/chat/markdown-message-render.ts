import type { PluggableList } from 'unified';

import type { VNode } from 'vue';

import { Fragment, h } from 'vue';

import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';

type HastNodes = Parameters<typeof toJsxRuntime>[0];
type Child = null | string | undefined | VNode;
export type MarkdownChildren = Child | Child[];

export interface MarkdownRenderContext {
  children: MarkdownChildren;
  key: string | undefined;
  /** Element attributes (HTML casing), without `children`. */
  rest: Record<string, unknown>;
}

export type MarkdownRenderers = Record<
  string,
  (context: MarkdownRenderContext) => VNode
>;

/** Same pipeline as react-markdown's `createProcessor`. */
export function createMarkdownProcessor(
  remarkPlugins: PluggableList,
  rehypePlugins: PluggableList,
) {
  return unified()
    .use(remarkParse)
    .use(remarkPlugins)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypePlugins);
}

type MarkdownProcessor = ReturnType<typeof createMarkdownProcessor>;

const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i;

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

/** react-markdown's `post` visitor: leftover raw HTML → text, URL attributes → protocol filter. */
function transformTree(node: HastNodes): void {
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
      transformTree(child);
    }
  }
}

/**
 * react-markdown 的 `Markdown()` 等价实现：同步跑完管线，再把 hast 交给
 * hast-util-to-jsx-runtime 出 Vue 节点。`renderers` 对应原版的 `components`。
 */
export function renderMarkdown(
  processor: MarkdownProcessor,
  content: string,
  renderers: MarkdownRenderers = {},
): VNode {
  const tree = processor.runSync(processor.parse(content), content);
  transformTree(tree);

  const create = (
    type: unknown,
    elementProps: Record<string, unknown>,
    key?: string,
  ): VNode => {
    const { children: rawChildren, ...rest } = elementProps;
    const children = rawChildren as MarkdownChildren;
    if (type === Fragment) {
      const list = Array.isArray(children) ? children : [children];
      return h(Fragment, key === undefined ? null : { key }, list);
    }
    const tag = String(type);
    const render = Object.hasOwn(renderers, tag) ? renderers[tag] : undefined;
    if (render) return render({ children, key, rest });
    return h(tag, { ...rest, key }, children ?? undefined);
  };

  return toJsxRuntime(tree, {
    Fragment,
    elementAttributeNameCase: 'html',
    ignoreInvalidStyle: true,
    jsx: create,
    jsxs: create,
    passKeys: true,
  }) as VNode;
}
