import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import MarkdownMessage from './markdown-message.vue';

vi.mock('./mermaid-renderer.vue', () => ({
  default: () => null,
}));

const wrappers: Array<{ unmount: () => void }> = [];

function render(props: Record<string, unknown>) {
  const queryClient = new QueryClient();
  const wrapper = mount(MarkdownMessage as Component, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    props,
  });
  wrappers.push(wrapper);
  const container = wrapper.element.parentElement as HTMLElement;
  return {
    container,
    rerender: (next: Record<string, unknown>) => wrapper.setProps(next),
  };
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

type TextMatcher = ((_content: string, _el: Element) => boolean) | string;

function getAllByText(matcher: TextMatcher): Element[] {
  const found = [...document.body.querySelectorAll('*')].filter((el) => {
    const text = ownText(el);
    return typeof matcher === 'string' ? text === matcher : matcher(text, el);
  });
  if (found.length === 0) throw new Error(`找不到文本：${String(matcher)}`);
  return found;
}

function getByText(matcher: TextMatcher): Element {
  const found = getAllByText(matcher);
  if (found.length > 1) throw new Error(`文本匹配到多个：${String(matcher)}`);
  return found[0] as Element;
}

function getByRole(role: 'button' | 'link', name: RegExp | string): Element {
  const selector = role === 'button' ? 'button, [role="button"]' : 'a[href]';
  const found = [...document.body.querySelectorAll(selector)].filter((el) => {
    const label = normalize(
      el.getAttribute('aria-label') ?? el.textContent ?? '',
    );
    return typeof name === 'string' ? label === name : name.test(label);
  });
  if (found.length !== 1) {
    throw new Error(
      `role=${role} name=${String(name)} 匹配到 ${found.length} 个`,
    );
  }
  return found[0] as Element;
}

async function findBy<T extends Element>(get: () => null | T): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const el = get();
    if (el) return el;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('等待元素超时');
}

function inDocument(el: Element | null | undefined): boolean {
  return !!el && document.body.contains(el);
}

async function advance(times: number) {
  for (let i = 0; i < times; i++) {
    vi.advanceTimersByTime(12);
    await nextTick();
  }
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('markdownMessage', () => {
  it('renders plain text through markdown', () => {
    render({ content: 'hello **world**' });

    expect(
      inDocument(
        getByText(
          (_, el) => el.tagName === 'P' && el.textContent === 'hello world',
        ),
      ),
    ).toBe(true);
  });

  it('renders a code fence as a highlighted code block', () => {
    const { container } = render({ content: '```js\nconst a = 1;\n```' });

    expect(container.querySelector('pre code')).not.toBeNull();
  });

  it('preserves highlighted command text for display and copying', () => {
    const command = 'agt tracing worker demo-hermes --limit 5 --output table';
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { container } = render({
      content: `\`\`\`bash\n${command}\n\`\`\``,
    });
    expect(container.querySelector('pre code')?.textContent?.trim()).toBe(
      command,
    );
    expect(inDocument(getByText('bash'))).toBe(true);
    (getByRole('button', '复制代码') as HTMLElement).click();
    expect(writeText).toHaveBeenCalledWith(command);
  });

  it('preserves inline code text in task results and artifact paths', () => {
    const { container } = render({
      content: '文件：`shared/tasks/demo/result.txt`，结果：`95`',
    });

    expect(
      [...container.querySelectorAll('code')].map((node) => node.textContent),
    ).toEqual(['shared/tasks/demo/result.txt', '95']);
  });

  it('streaming + plain text uses the lightweight pre path with a cursor', async () => {
    vi.useFakeTimers();
    const { container } = render({
      content: '正在生成答案',
      isStreaming: true,
    });

    // Advance the typing effect to its full text (chained per-character timeouts;
    // each advance must flush so the re-scheduled timer is seen).
    await advance(10);

    expect(inDocument(container.querySelector('pre.whitespace-pre-wrap'))).toBe(
      true,
    );
    expect(inDocument(getByText('正在生成答案'))).toBe(true);
    expect(inDocument(container.querySelector('.animate-pulse'))).toBe(true);
  });

  it('streaming appends keep the typing head instead of resetting', async () => {
    vi.useFakeTimers();
    const { rerender } = render({ content: '正在生成', isStreaming: true });

    // Let the head finish the first word (4 chars), then stream an appended tail.
    await advance(10);
    expect(inDocument(getByText('正在生成'))).toBe(true);

    await rerender({ content: '正在生成答案', isStreaming: true });
    // An append must not reset the head to zero: two more ticks (2 chars) are
    // enough to land the full 6-char text only if the head kept its position.
    await advance(2);
    expect(inDocument(getByText('正在生成答案'))).toBe(true);
  });

  it('streaming + block-level features keeps the full markdown renderer', () => {
    const { container } = render({
      content: '```js\nconst a = 1;\n```',
      isStreaming: true,
    });

    expect(container.querySelector('pre.whitespace-pre-wrap')).toBeNull();
    expect(container.querySelector('pre code')).not.toBeNull();
  });

  it('renders a GFM table', () => {
    const { container } = render({
      content: '| 列1 | 列2 |\n| --- | --- |\n| A | B |',
    });

    const table = container.querySelector('table');
    expect(inDocument(table)).toBe(true);
    expect(inDocument(getByText('列1'))).toBe(true);
    expect(inDocument(getByText('列2'))).toBe(true);
    expect(inDocument(getByText('A'))).toBe(true);
    expect(inDocument(getByText('B'))).toBe(true);
  });

  it('adds table styling to HTML formatted content', () => {
    const { container } = render({
      content: String.raw`| 列1 | 列2 |\n| --- | --- |\n| A | B |`,
      formattedContent:
        '<table><thead><tr><th>列1</th><th>列2</th></tr></thead><tbody><tr><td>A</td><td>B</td></tr></tbody></table>',
    });

    // HTML formatted content takes precedence and should have table styling
    const table = container.querySelector('.matrix-message-content table');
    expect(inDocument(table)).toBe(true);
    expect(table?.className).toContain('border-collapse');
    expect(table?.className).toContain('border');
    expect(table?.parentElement?.className).toContain('overflow-x-auto');

    // Check that the HTML content is rendered (not parsed as markdown)
    const htmlContent = table?.innerHTML || '';
    expect(htmlContent).toContain('列1');
    expect(htmlContent).toContain('列2');
    expect(htmlContent).toContain('A');
    expect(htmlContent).toContain('B');
  });

  it('renders markdown pipes inside formatted_body as a GFM table when no real table element exists', () => {
    const { container } = render({
      content: '| 名称 | 值 |\n| --- | --- |\n| CPU | 90% |',
      formattedContent:
        '<p>| 名称 | 值 |<br />| --- | --- |<br />| CPU | 90% |</p>',
    });

    const table = container.querySelector('.matrix-message-content table');
    expect(inDocument(table)).toBe(true);
    const headers = table?.querySelectorAll('th') ?? [];
    expect(headers[0]?.textContent).toBe('名称');
    expect(headers[1]?.textContent).toBe('值');
    expect(table?.textContent).toContain('CPU');
    expect(table?.textContent).toContain('90%');
  });

  it('keeps the raw HTML path when formatted_body has no markdown table', () => {
    const { container } = render({
      content: 'hello **world**',
      formattedContent: '<p>hello <strong>world</strong></p>',
    });

    expect(container.querySelector('.matrix-message-content table')).toBeNull();
    const strong = container.querySelector('.matrix-message-content strong');
    expect(strong?.textContent).toBe('world');
  });

  it('renders manager-style fenced tables from formatted_body as real tables', () => {
    const { container } = render({
      content: '```\n| 维度 | 状态 |\n| ----- | --- |\n| 进行中任务 | 0 |\n```',
      formattedContent:
        '<p>🎯 任务与项目</p>\n<pre><code>| 维度    | 状态 |\n| ----- | --- |\n| 进行中任务 | 0  |\n</code></pre>',
    });

    const table = container.querySelector('.matrix-message-content table');
    expect(inDocument(table)).toBe(true);
    expect(table?.className).toContain('border-collapse');
    const ths = table?.querySelectorAll('th') ?? [];
    expect(ths[0]?.textContent).toBe('维度');
    expect(ths[1]?.textContent).toBe('状态');
    expect(table?.textContent).toContain('进行中任务');
  });

  it('renders fenced tables from a plain body as GFM tables', () => {
    const { container } = render({
      content:
        '汇报\n\n```\n| Team | 状态 |\n| --- | --- |\n| ceshi | Active |\n```',
    });

    const table = container.querySelector('.matrix-message-content table');
    expect(inDocument(table)).toBe(true);
    const ths = table?.querySelectorAll('th') ?? [];
    expect(ths[0]?.textContent).toBe('Team');
    expect(table?.textContent).toContain('ceshi');
    expect(table?.textContent).toContain('Active');
  });

  it('renders an image message as a clickable thumbnail', () => {
    const { container } = render({
      content: '截图.png',
      homeserver: 'https://hs.example.org',
      mediaUrl: 'mxc://example.org/abc123',
      msgType: 'm.image',
    });

    const img = container.querySelector('img');
    expect(inDocument(img)).toBe(true);
    expect(img?.getAttribute('src')).toBe(
      '/api/matrix/media/v3/download/example.org/abc123/?homeserver=https%3A%2F%2Fhs.example.org',
    );
    // The thumbnail is wrapped in a zoom-in trigger button.
    const trigger = img?.closest('button');
    expect(inDocument(trigger)).toBe(true);
    expect(trigger?.className).toContain('cursor-zoom-in');
    // A forced-download link is offered next to the caption.
    const links = [...container.querySelectorAll('a')];
    expect(
      links.some((a) => a.getAttribute('href')?.endsWith('download=true')),
    ).toBe(true);
  });

  it('opens the full-screen viewer when the thumbnail is clicked', async () => {
    const { container } = render({
      content: '架构图.png',
      homeserver: 'https://hs.example.org',
      mediaUrl: 'mxc://example.org/abc123',
      msgType: 'm.image',
    });

    const trigger = container.querySelector('img')?.closest('button');
    trigger?.click();

    const dialog = await findBy(() =>
      document.body.querySelector('[role="dialog"]'),
    );
    expect(inDocument(dialog)).toBe(true);
    // The viewer header shows the filename (the only copy once opened).
    expect(getAllByText('架构图.png').length).toBeGreaterThan(0);
  });

  it('renders a video message with a native video element', () => {
    const { container } = render({
      content: 'demo.mp4',
      homeserver: 'https://hs.example.org',
      mediaUrl: 'mxc://example.org/vid1',
      msgType: 'm.video',
    });

    const video = container.querySelector('video');
    expect(inDocument(video)).toBe(true);
    expect(video?.getAttribute('controls')).not.toBeNull();
    expect(video?.getAttribute('src')).toBe(
      '/api/matrix/media/v3/download/example.org/vid1/?homeserver=https%3A%2F%2Fhs.example.org',
    );
  });

  it('renders an audio message with a native audio element', () => {
    const { container } = render({
      content: 'voice.ogg',
      homeserver: 'https://hs.example.org',
      mediaUrl: 'mxc://example.org/aud1',
      msgType: 'm.audio',
    });

    const audio = container.querySelector('audio');
    expect(inDocument(audio)).toBe(true);
    expect(audio?.getAttribute('controls')).not.toBeNull();
  });

  it('renders a file message with a forced download link and size', () => {
    const { container } = render({
      content: 'report.pdf',
      homeserver: 'https://hs.example.org',
      mediaInfo: { mimetype: 'application/pdf', size: 2048 },
      mediaUrl: 'mxc://example.org/doc1',
      msgType: 'm.file',
    });

    const link = container.querySelector('a');
    expect(inDocument(link)).toBe(true);
    expect(link?.getAttribute('href')).toBe(
      '/api/matrix/media/v3/download/example.org/doc1/?homeserver=https%3A%2F%2Fhs.example.org&download=true',
    );
    expect(inDocument(getByText('(2.0 KB)'))).toBe(true);
  });

  it('renders an HTML file message inline with a download link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () => '<html><body><h1>Hello</h1></body></html>',
      }),
    );

    render({
      content: 'index.html',
      homeserver: 'https://hs.example.org',
      mediaInfo: { mimetype: 'text/html', size: 1234 },
      mediaUrl: 'mxc://example.org/page1',
      msgType: 'm.file',
    });

    const frame = await findBy(() =>
      document.body.querySelector('[title="index.html"]'),
    );
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('sandbox')).toContain('allow-scripts');
    expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('<h1>Hello</h1>');

    const link = getByRole('link', /下载 index\.html/);
    expect(link.getAttribute('href')).toBe(
      '/api/matrix/media/v3/download/example.org/page1/?homeserver=https%3A%2F%2Fhs.example.org&download=true',
    );
  });

  it('linkifies bare mxc:// URIs in plain text bodies', () => {
    render({
      content: '产物已上传: mxc://example.org/xyz789 可下载',
      homeserver: 'https://hs.example.org',
    });

    const link = getByRole('link', /mxc:\/\/example\.org\/xyz789/);
    expect(link.getAttribute('href')).toBe(
      '/api/matrix/media/v3/download/example.org/xyz789/?homeserver=https%3A%2F%2Fhs.example.org&download=true',
    );
  });
});
