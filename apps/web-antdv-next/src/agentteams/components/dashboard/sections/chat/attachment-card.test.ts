import { cleanup, mountBody } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import AttachmentCard from './attachment-card.vue';

vi.mock('@/lib/matrix-store', () => ({
  useMatrixStore: () => ({ value: { homeserver: 'https://hs.test' } }),
}));

afterEach(cleanup);

function makePayload(
  overrides: Partial<{ filename: string; mimetype: string; url: string }> = {},
) {
  return {
    url: 'mxc://example.com/abc123',
    filename: 'full-reply.txt',
    mimetype: 'text/plain',
    ...overrides,
  };
}

function render(props: Record<string, unknown>) {
  const wrapper = mountBody(AttachmentCard, props);
  return { container: wrapper.element.parentElement as HTMLElement };
}

function normalize(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function queryByText(matcher: RegExp | string): Element | null {
  const found = [...document.body.querySelectorAll('*')].filter((el) => {
    const text = ownText(el);
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
  if (found.length > 1) throw new Error(`文本匹配到多个：${String(matcher)}`);
  return found[0] ?? null;
}

function getByText(matcher: RegExp | string): Element {
  const found = queryByText(matcher);
  if (!found) throw new Error(`找不到文本：${String(matcher)}`);
  return found;
}

function queryByRole(role: 'button' | 'link', name: RegExp): Element | null {
  const selector = role === 'button' ? 'button' : 'a[href]';
  const found = [...document.body.querySelectorAll(selector)].filter((el) =>
    name.test(normalize(el.textContent ?? '')),
  );
  if (found.length > 1) throw new Error(`role=${role} 匹配到多个`);
  return found[0] ?? null;
}

function getByRole(role: 'button' | 'link', name: RegExp): Element {
  const found = queryByRole(role, name);
  if (!found) throw new Error(`找不到 role=${role} name=${String(name)}`);
  return found;
}

async function waitFor<T>(get: () => null | T): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const found = get();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('等待超时');
}

describe('attachmentCard', () => {
  it('renders filename, friendly type and download link', () => {
    render({ payload: makePayload() });

    expect(document.body.contains(getByText('full-reply.txt'))).toBe(true);
    expect(document.body.contains(getByText('文本 · 全文附件'))).toBe(true);
    const link = getByRole('link', /下载/);
    // Media is proxied through the Next.js API (browsers cannot reach the
    // homeserver directly); ?download=true forces Content-Disposition.
    expect(link.getAttribute('href')).toBe(
      '/api/matrix/media/v3/download/example.com/abc123/?homeserver=https%3A%2F%2Fhs.test&download=true',
    );
  });

  it('renders an http url as the download link directly', () => {
    render({ payload: makePayload({ url: 'https://cdn.test/full.txt' }) });

    const link = getByRole('link', /下载/);
    expect(link.getAttribute('href')).toBe(
      'https://cdn.test/full.txt?download=true',
    );
  });

  it('shows no download link for an unusable url', () => {
    render({ payload: makePayload({ url: 'not-a-matrix-uri' }) });

    expect(queryByRole('link', /下载/)).toBeNull();
  });

  it('renders a single-line full-text link in compact mode', () => {
    const { container } = render({ payload: makePayload(), compact: true });

    expect(document.body.contains(getByText('全文附件 · full-reply.txt'))).toBe(
      true,
    );
    expect(document.body.contains(getByRole('link', /下载/))).toBe(true);
    // Compact mode is used inside the process fold: no preview affordance.
    expect(queryByRole('button', /预览/)).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('expands a text preview on demand and truncates above the limit', async () => {
    const longBody = 'x'.repeat(300 * 1024);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => longBody,
    }) as unknown as typeof fetch;

    render({ payload: makePayload() });
    (getByRole('button', /预览/) as HTMLElement).click();

    expect(
      document.body.contains(await waitFor(() => queryByText(/内容已截断/))),
    ).toBe(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/matrix/media/v3/download/example.com/abc123/?homeserver=https%3A%2F%2Fhs.test',
      undefined,
    );
  });

  it('shows an inline error when the preview download fails', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    }) as unknown as typeof fetch;

    render({ payload: makePayload() });
    (getByRole('button', /预览/) as HTMLElement).click();

    expect(
      document.body.contains(await waitFor(() => queryByText('预览加载失败'))),
    ).toBe(true);
  });

  it('renders an HTML attachment inline with a download link', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '<html><body><h1>Hello</h1></body></html>',
    }) as unknown as typeof fetch;

    render({
      payload: makePayload({ filename: 'index.html', mimetype: 'text/html' }),
    });

    const frame = await waitFor(() =>
      document.body.querySelector('[title="index.html"]'),
    );
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('sandbox')).toContain('allow-scripts');
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Hello</h1>');
    expect(document.body.contains(getByRole('link', /下载/))).toBe(true);
  });

  it('does not offer preview for binary mime types', () => {
    render({ payload: makePayload({ mimetype: 'application/zip' }) });

    expect(queryByRole('button', /预览/)).toBeNull();
    expect(document.body.contains(getByText('压缩包 · 全文附件'))).toBe(true);
  });
});
