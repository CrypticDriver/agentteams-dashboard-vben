import {
  cleanup,
  mountHost,
  query,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import HtmlPreview from './html-preview.vue';

afterEach(cleanup);

function renderPreview(
  props: Record<string, unknown>,
): HTMLIFrameElement | null {
  mountHost({
    components: { HtmlPreview },
    setup: () => ({ props }),
    template: `<HtmlPreview v-bind="props" />`,
  });
  return query<HTMLIFrameElement>('iframe');
}

describe('HtmlPreview', () => {
  it('runs the document in an opaque-origin sandbox', () => {
    const frame = renderPreview({ html: '<p>hi</p>', title: 'demo' });

    expect(frame).not.toBeNull();
    expect(frame?.getAttribute('sandbox')).toContain('allow-scripts');
    expect(frame?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(frame?.getAttribute('srcdoc')).toContain('<p>hi</p>');
  });

  it('injects a base href into an existing head', () => {
    const frame = renderPreview({
      html: '<html><head><title>x</title></head><body></body></html>',
      title: 'demo',
      baseHref: 'https://example.com/a.html',
    });
    const doc = frame?.getAttribute('srcdoc') ?? '';

    expect(doc.indexOf('<base href="https://example.com/a.html"')).toBeLessThan(
      doc.indexOf('<title>'),
    );
  });

  it('escapes the base href and handles documents without a head', () => {
    const frame = renderPreview({
      html: '<p>hi</p>',
      title: 'demo',
      baseHref: 'https://example.com/"><script>',
    });
    const doc = frame?.getAttribute('srcdoc') ?? '';

    expect(doc).toContain('&quot;&gt;&lt;script&gt;');
    expect(doc).not.toContain('"><script>');
  });

  it('sandbox / referrerpolicy / title 逐字一致；class 传入时整体替换缺省类', () => {
    const frame = renderPreview({ html: '<p>hi</p>', title: 'demo' });
    expect(frame?.getAttribute('sandbox')).toBe(
      'allow-scripts allow-forms allow-modals allow-popups allow-downloads',
    );
    expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame?.getAttribute('title')).toBe('demo');
    expect(frame?.className).toBe(
      'h-[60vh] min-h-[320px] w-full rounded-md border bg-white',
    );
    cleanup();

    const custom = renderPreview({
      html: '<p>hi</p>',
      title: 'demo',
      class: 'h-full w-full',
    });
    expect(custom?.className).toBe('h-full w-full');
  });
});
