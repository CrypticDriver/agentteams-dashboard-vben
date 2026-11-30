import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import DiagnosisReport from './diagnosis-report.vue';

// 原版没有单独的测试文件（只在 index.test.tsx 里测了两条）。这里补的是转写核对：
// react-markdown 换成手拼的 unified 管线后，各标签的输出要和原版的 components 映射一致。

describe('DiagnosisReport markdown mapping', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('demotes headings by two levels and keeps the original classes', () => {
    mountBody(DiagnosisReport, { content: '# 一级\n\n## 二级\n\n### 三级' });
    expect(must('h3').textContent).toBe('一级');
    expect(must('h3').className).toBe(
      'text-lg font-bold mt-3 mb-2 pb-1.5 border-b',
    );
    expect(must('h4').textContent).toBe('二级');
    expect(must('h4').className).toBe(
      'text-base font-semibold mt-4 mb-2 pb-1.5 border-b flex items-center gap-1.5',
    );
    expect(must('h5').textContent).toBe('三级');
    expect(must('h5').className).toBe('text-sm font-semibold mt-3 mb-1.5');
    expect(query('h1')).toBeNull();
    expect(query('h2')).toBeNull();
  });

  it('renders paragraphs, lists, blockquotes and rules', () => {
    mountBody(DiagnosisReport, {
      content: '段落\n\n- a\n- b\n\n1. x\n2. y\n\n> 引用\n\n---',
    });
    expect(must('p').className).toBe('leading-relaxed mb-2 last:mb-0');
    expect(must('ul').className).toBe('list-disc pl-5 mb-2 space-y-1');
    expect(must('ol').className).toBe('list-decimal pl-5 mb-2 space-y-1');
    expect(queryAll('ul > li').map((li) => li.textContent)).toEqual(['a', 'b']);
    expect(queryAll('ol > li').map((li) => li.textContent)).toEqual(['x', 'y']);
    expect(must('li').className).toBe('leading-relaxed');
    expect(must('blockquote').className).toBe(
      'border-l-4 border-primary/40 pl-3 my-2 text-muted-foreground italic',
    );
    expect(must('blockquote').textContent).toContain('引用');
    expect(must('hr').className).toBe('my-3 border-border');
  });

  it('opens links in a new tab and blanks out unsafe protocols', () => {
    mountBody(DiagnosisReport, {
      content:
        '[文档](https://example.com/a?b=c) [相对](/docs/x) [坏](javascript:alert(1))',
    });
    const links = queryAll<HTMLAnchorElement>('a');
    expect(links).toHaveLength(3);
    expect(links[0]?.getAttribute('href')).toBe('https://example.com/a?b=c');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[0]?.className).toBe(
      'text-primary underline underline-offset-2',
    );
    expect(links[1]?.getAttribute('href')).toBe('/docs/x');
    // react-markdown 的 defaultUrlTransform：协议不在白名单里就置空。
    expect(links[2]?.getAttribute('href')).toBe('');
  });

  it('renders GFM tables inside the scroll wrapper', () => {
    mountBody(DiagnosisReport, {
      content: '| 项 | 值 |\n| --- | --- |\n| a | 1 |',
    });
    const table = must('table');
    expect(table.className).toBe('w-full text-xs border-collapse');
    expect(table.parentElement?.className).toBe(
      'overflow-x-auto my-2 rounded-md border',
    );
    expect(must('thead').className).toBe('bg-muted/60');
    expect(queryAll('th').map((th) => th.textContent)).toEqual(['项', '值']);
    expect(must('th').className).toBe(
      'border-b px-2.5 py-1.5 text-left font-semibold whitespace-nowrap',
    );
    expect(queryAll('td').map((td) => td.textContent)).toEqual(['a', '1']);
    expect(must('td').className).toBe(
      'border-b border-border/60 px-2.5 py-1.5 align-top',
    );
  });

  it('supports other GFM syntax (strikethrough, task list)', () => {
    mountBody(DiagnosisReport, { content: '~~旧~~\n\n- [x] 已完成' });
    expect(must('del').textContent).toBe('旧');
    const checkbox = must<HTMLInputElement>('input[type="checkbox"]');
    expect(checkbox.checked).toBe(true);
    expect(checkbox.disabled).toBe(true);
  });

  it('shows raw HTML as text instead of injecting it', () => {
    mountBody(DiagnosisReport, {
      content: '前 <b id="raw-b">粗</b> 后\n\n<script>window.__x = 1</script>',
    });
    expect(query('#raw-b')).toBeNull();
    expect(query('script')).toBeNull();
    expect(document.body.textContent).toContain('<b id="raw-b">');
    expect(document.body.textContent).toContain('<script>window.__x = 1');
  });

  it('renders fenced code with a language through the copyable block', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    mountBody(DiagnosisReport, {
      content: '```bash\nkubectl get pods\necho ok\n```',
    });
    const block = must('pre').parentElement as HTMLElement;
    expect(block.className).toBe(
      'relative group my-2 rounded-lg overflow-hidden border bg-muted/50',
    );
    // 原版的 `pre` 映射成 <div class="my-1">，代码块套在它里面。
    expect(block.parentElement?.className).toBe('my-1');
    expect(must('pre code').textContent).toBe('kubectl get pods\necho ok');
    expect(block.querySelector('span')?.textContent).toBe('bash');

    const button = must('button[title="复制代码"]');
    const iconBefore = button.querySelector('svg')?.outerHTML;
    userClick(button);
    await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledWith('kubectl get pods\necho ok');
    const iconCopied = button.querySelector('svg')?.outerHTML;
    expect(iconCopied).not.toBe(iconBefore);

    // 2 秒后图标换回去。
    await vi.advanceTimersByTimeAsync(2000);
    expect(button.querySelector('svg')?.outerHTML).toBe(iconBefore);
  });

  it('keeps the original behaviour for code without a language: an empty <code>', () => {
    // 原版的 code 映射把 children 解构掉后没有传回去，行内代码和不带语言的代码块
    // 渲染出来是空的 <code>。转写保持一致（parity 文档里单列为待主控决定的原版缺陷）。
    mountBody(DiagnosisReport, { content: '执行 `kubectl get pods` 看看' });
    const inline = must('code');
    expect(inline.className).toBe(
      'bg-muted px-1 py-0.5 rounded text-xs font-mono',
    );
    expect(inline.textContent).toBe('');
    expect(must('p').textContent).toBe('执行  看看');
    cleanup();

    mountBody(DiagnosisReport, { content: '```\nplain\n```' });
    expect(query('pre')).toBeNull();
    expect(must('div.my-1 > code').textContent).toBe('');
  });

  it('toggles the streaming cursor and re-renders when content grows', async () => {
    const wrapper = mountBody(DiagnosisReport, {
      content: '## 诊断',
      streaming: true,
    });
    const root = must('div.text-sm');
    const cursor = root.lastElementChild as HTMLElement;
    expect(cursor.tagName).toBe('SPAN');
    expect(cursor.className).toBe(
      'inline-block w-2 h-4 ml-0.5 align-text-bottom rounded-sm bg-primary animate-pulse',
    );

    await wrapper.setProps({
      content: '## 诊断\n\n新增一段',
      streaming: false,
    });
    await settle(0);
    expect(must('p').textContent).toBe('新增一段');
    expect(query('span.animate-pulse')).toBeNull();
  });
});
