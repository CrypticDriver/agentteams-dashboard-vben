import type { DashboardPluginApi } from '@/lib/plugins/types';

import { nextTick, ref } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useMatrixStore } from '@/lib/matrix-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DiagnosticsPage from './diagnostics-page.vue';

// 原版没有这个页面的测试。这里补的是转写核对：数据加载、诊断流（SSE）、ZIP 导出、
// 复制报告几条主要交互，按原版 diagnostics-page.tsx 的行为逐条对。

const toastMock = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));

vi.mock('@/core/toast', () => ({ toast: toastMock }));

const selection = vi.hoisted(() => ({
  options: null as unknown,
  sessionIssue: null as unknown,
}));

vi.mock('@/hooks/use-model-selection', () => ({
  useModelSelection: () => selection,
}));

selection.options = ref([]);
selection.sessionIssue = ref(null);

interface FakeApi {
  api: DashboardPluginApi;
  getClusterStatus: ReturnType<typeof vi.fn>;
  httpGet: ReturnType<typeof vi.fn>;
  listWorkers: ReturnType<typeof vi.fn>;
}

function makeApi(): FakeApi {
  const getClusterStatus = vi.fn(async () => ({
    totalWorkers: 3,
    totalTeams: 2,
    totalHumans: 1,
    kubeMode: true,
  }));
  const listWorkers = vi.fn(async () => [
    { name: 'w-1', phase: 'Running' },
    { name: 'w-2', phase: 'Ready' },
    { name: 'w-3', phase: 'Failed', message: 'image pull failed' },
  ]);
  const httpGet = vi.fn(async () => ({
    minio: { healthy: true },
    matrix: { healthy: true },
    higress: { healthy: false },
  }));
  const api = {
    pluginId: 'wen-tian',
    dashboard: {
      getClusterStatus,
      getVersion: vi.fn(async () => ({
        controller: '1.4.1',
        dashboard: '1.4.1',
      })),
      listWorkers,
      listTeams: vi.fn(async () => [
        { name: 't-1', phase: 'Active', totalWorkers: 2, readyWorkers: 2 },
        { name: 't-2', phase: 'Pending', totalWorkers: 1, readyWorkers: 0 },
      ]),
      listHumans: vi.fn(async () => [{ name: 'h-1', phase: 'Active' }]),
    },
    http: { get: httpGet },
  } as unknown as DashboardPluginApi;
  return { api, getClusterStatus, httpGet, listWorkers };
}

function sseStream() {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  const encoder = new TextEncoder();
  return {
    stream,
    send(event: string, data: unknown): void {
      controller?.enqueue(
        encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
      );
    },
    close(): void {
      try {
        controller?.close();
      } catch {
        // 已经关过了
      }
    },
  };
}

interface FetchCall {
  init: RequestInit | undefined;
  url: string;
}

function stubFetch(handler: (call: FetchCall) => Promise<Response> | Response) {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call = { url: String(input), init };
      calls.push(call);
      return handler(call);
    }),
  );
  return calls;
}

function bodyOf(call: FetchCall | undefined): Record<string, unknown> {
  return JSON.parse(String(call?.init?.body)) as Record<string, unknown>;
}

function headersOf(call: FetchCall | undefined): Record<string, string> {
  return (call?.init?.headers ?? {}) as Record<string, string>;
}

function buttonByText(text: string): HTMLButtonElement {
  const button = queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === text,
  );
  if (!button) throw new Error(`找不到按钮：${text}`);
  return button;
}

/** 按钮存在且可点（运行中按钮文案会变，找不到时算 false）。 */
function buttonEnabled(text: string): boolean {
  return queryAll<HTMLButtonElement>('button').some(
    (el) => el.textContent?.trim() === text && !el.disabled,
  );
}

function bodyText(): string {
  return (document.body.textContent ?? '').replaceAll(/\s+/g, ' ');
}

/** 各统计卡片：label → [value, sub]。 */
function stats(): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const value of queryAll('div.font-bold.leading-tight')) {
    const [label, sub] = [...(value.parentElement?.children ?? [])]
      .slice(1)
      .map((el) => el.textContent?.trim() ?? '');
    result[label ?? ''] = [value.textContent?.trim() ?? '', sub ?? ''];
  }
  return result;
}

async function waitFor(check: () => boolean, timeout = 2000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('waitFor 超时');
    await settle(10);
  }
}

async function mountPage(fake = makeApi()) {
  const wrapper = mountBody(DiagnosticsPage, { api: fake.api });
  // 先让 onMounted 里置上的 loading 渲染出来，再等它落回去。
  await nextTick();
  await waitFor(() => buttonEnabled('刷新'));
  return { fake, wrapper };
}

async function fillSymptom(text: string): Promise<void> {
  typeInto(must<HTMLTextAreaElement>('textarea'), text);
  await settle(0);
}

const matrixInitial = useMatrixStore.getState();

describe('wen-tian DiagnosticsPage', () => {
  beforeEach(() => {
    toastMock.error.mockClear();
    toastMock.success.mockClear();
    toastMock.warning.mockClear();
    useMatrixStore.setState({
      isLoggedIn: false,
      accessToken: '',
      homeserver: '',
    });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useMatrixStore.setState({
      isLoggedIn: matrixInitial.isLoggedIn,
      accessToken: matrixInitial.accessToken,
      homeserver: matrixInitial.homeserver,
    });
  });

  it('loads the six data sources on mount and fills the summary stats', async () => {
    const fake = makeApi();
    let release: (value: unknown) => void = () => {};
    fake.getClusterStatus.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    mountBody(DiagnosticsPage, { api: fake.api });
    await settle(0);
    // 加载中：刷新 / 复制报告都禁用，部署模式还是占位。
    expect(buttonByText('刷新').disabled).toBe(true);
    expect(buttonByText('复制报告').disabled).toBe(true);
    expect(stats()['部署模式']?.[0]).toBe('--');

    release({ totalWorkers: 3, totalTeams: 2, totalHumans: 1, kubeMode: true });
    await waitFor(() => buttonEnabled('刷新'));
    expect(fake.httpGet).toHaveBeenCalledWith(
      '/api/agentteams/infrastructure/',
    );
    expect(stats()).toEqual({
      Workers: ['3', '2 运行中'],
      团队: ['2', '1 活跃'],
      Humans: ['1', '1 活跃'],
      部署模式: ['K8s', ''],
    });
    expect(must('h2').textContent).toBe('问天诊断');
    expect(bodyText()).toContain('内置插件');
    expect(query('.text-destructive.border')).toBeNull();
  });

  it('shows the load error and recovers on refresh', async () => {
    const fake = makeApi();
    fake.getClusterStatus.mockRejectedValueOnce(new Error('controller 不可达'));
    await mountPage(fake);
    expect(bodyText()).toContain('数据加载失败：controller 不可达');
    expect(stats().Workers).toEqual(['0', '0 运行中']);

    userClick(buttonByText('刷新'));
    await waitFor(() => stats().Workers?.[0] === '3');
    expect(bodyText()).not.toContain('数据加载失败');
    expect(fake.listWorkers).toHaveBeenCalledTimes(2);
  });

  it('falls back to the generic message for a non-Error rejection', async () => {
    const fake = makeApi();
    fake.getClusterStatus.mockRejectedValueOnce('oops');
    await mountPage(fake);
    expect(bodyText()).toContain('数据加载失败：加载失败');
  });

  it('keeps the diagnose button disabled until a symptom is entered', async () => {
    await mountPage();
    const run = buttonByText('AI 日志分析诊断');
    expect(run.disabled).toBe(true);
    await fillSymptom('   ');
    expect(run.disabled).toBe(true);
    await fillSymptom('Worker 一直 Pending');
    expect(run.disabled).toBe(false);
    expect(bodyText()).toContain(
      '未登录 Matrix，将跳过房间消息（仅收集容器日志与 Agent 会话）。',
    );
  });

  it('streams progress, chunks and the final result', async () => {
    const sse = sseStream();
    const calls = stubFetch(() => new Response(sse.stream, { status: 200 }));
    await mountPage();
    await fillSymptom('  Worker 一直 Pending  ');
    userClick(buttonByText('AI 日志分析诊断'));
    await waitFor(() => calls.length === 1);

    // 请求：地址、方法、body 与原版一致；没登录 Matrix 时不带 Authorization。
    expect(calls[0]?.url).toBe('/api/agentteams/wen-tian/logs/');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.credentials).toBe('same-origin');
    expect(headersOf(calls[0])).toEqual({ 'Content-Type': 'application/json' });
    const body = bodyOf(calls[0]);
    expect(body.symptom).toBe('Worker 一直 Pending');
    expect(body.range).toBe('1h');
    expect(body.redact).toBe(true);
    expect('container' in body).toBe(false);
    expect('room' in body).toBe(false);
    expect('homeserver' in body).toBe(false);
    expect('model' in body).toBe(false);
    expect(String(body.snapshot)).toContain('w-3');

    // 运行态：按钮文案、初始进度、输入禁用。
    expect(buttonByText('诊断中…').disabled).toBe(true);
    expect(bodyText()).toContain('0%');
    expect(bodyText()).toContain('准备中…');
    expect(must<HTMLTextAreaElement>('textarea').disabled).toBe(true);
    expect(buttonByText('仅收集日志 ZIP').disabled).toBe(true);

    sse.send('progress', {
      phase: 'collect',
      pct: 40,
      message: '收集容器日志',
    });
    await waitFor(() => bodyText().includes('40%'));
    expect(bodyText()).toContain('收集容器日志');

    // 进度消息为空时用兜底文案。
    sse.send('progress', { phase: 'analyze', pct: 60 });
    await waitFor(() => bodyText().includes('60%'));
    expect(bodyText()).toContain('正在收集日志并分析…');

    sse.send('chunk', { content: '## 初步' });
    sse.send('chunk', { content: '结论' });
    await waitFor(() => query('h4')?.textContent === '初步结论');
    expect(bodyText()).toContain('AI 诊断报告');
    // 流式输出中带光标，还没有模型 / 时间。
    expect(query('span.animate-pulse.bg-primary')).not.toBeNull();
    expect(bodyText()).not.toContain('· 默认模型 ·');

    sse.send('result', { answer: '## 最终报告\n\n镜像拉取失败' });
    await waitFor(() => query('h4')?.textContent === '最终报告');
    expect(bodyText()).toContain('· 默认模型 ·');
    expect(toastMock.success).toHaveBeenCalledWith('AI 日志分析诊断完成');

    sse.close();
    await waitFor(() => buttonEnabled('AI 日志分析诊断'));
    expect(query('span.animate-pulse.bg-primary')).toBeNull();
    expect(must<HTMLTextAreaElement>('textarea').disabled).toBe(false);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('sends the collection settings, the model and the Matrix session', async () => {
    useMatrixStore.setState({
      isLoggedIn: true,
      accessToken: 'syt_token',
      homeserver: 'https://matrix.example.com',
    });
    const sse = sseStream();
    const calls = stubFetch(() => new Response(sse.stream, { status: 200 }));
    await mountPage();
    expect(bodyText()).toContain('已登录 Matrix，诊断与日志包将包含房间消息。');

    await fillSymptom('模型调用报 429');
    typeInto(
      must<HTMLInputElement>('input[placeholder="例如 agentteams-worker"]'),
      ' agentteams-worker ',
    );
    typeInto(
      must<HTMLInputElement>('input[placeholder="例如 Worker"]'),
      'Worker',
    );
    await settle(0);

    // 时间范围
    userClick(must('button[aria-label="日志时间范围"]'));
    await settle();
    userClick(must('[role="option"][data-value="6h"]'));
    await settle();

    // PII 脱敏关掉
    userClick(must('button[role="switch"]'));
    await settle(0);

    // 自定义模型别名
    userClick(must('button[aria-label="诊断模型"]'));
    await settle();
    userClick(must('[role="option"][data-value="__custom__"]'));
    await settle();
    typeInto(
      must<HTMLInputElement>('input[aria-label="诊断模型别名"]'),
      'my-model',
    );
    await settle(0);

    userClick(buttonByText('AI 日志分析诊断'));
    await waitFor(() => calls.length === 1);
    expect(headersOf(calls[0])).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer syt_token',
    });
    const body = bodyOf(calls[0]);
    expect(body).toMatchObject({
      range: '6h',
      redact: false,
      container: 'agentteams-worker',
      room: 'Worker',
      homeserver: 'https://matrix.example.com',
      symptom: '模型调用报 429',
      model: 'my-model',
    });

    sse.send('result', { answer: '完成' });
    await waitFor(() => bodyText().includes('· my-model ·'));
    sse.close();
    await waitFor(() => buttonEnabled('AI 日志分析诊断'));
  });

  it('reports an error event from the stream', async () => {
    const sse = sseStream();
    stubFetch(() => new Response(sse.stream, { status: 200 }));
    await mountPage();
    await fillSymptom('团队创建失败');
    userClick(buttonByText('AI 日志分析诊断'));
    await waitFor(() => query('button[disabled]') !== null);

    sse.send('chunk', { content: '半截输出' });
    sse.send('error', { error: '模型网关 429' });
    await waitFor(() => bodyText().includes('模型网关 429'));
    expect(must('p.text-destructive').textContent).toBe('模型网关 429');
    expect(toastMock.error).toHaveBeenCalledWith('AI 日志分析诊断失败');
    // 已经收到的部分保留，按钮恢复。
    expect(bodyText()).toContain('半截输出');
    expect(buttonByText('AI 日志分析诊断').disabled).toBe(false);
    sse.close();
  });

  it('reports an HTTP failure with the status and body excerpt', async () => {
    stubFetch(() => new Response('upstream down', { status: 502 }));
    await mountPage();
    await fillSymptom('Matrix 房间没生成');
    userClick(buttonByText('AI 日志分析诊断'));
    await waitFor(() => query('p.text-destructive') !== null);
    expect(must('p.text-destructive').textContent).toBe(
      'HTTP 502: upstream down',
    );
    expect(toastMock.error).toHaveBeenCalledWith('AI 日志分析诊断失败');
    expect(bodyText()).not.toContain('AI 诊断报告');
  });

  it('aborts the in-flight stream on unmount without reporting an error', async () => {
    const first = sseStream();
    const calls = stubFetch(() => new Response(first.stream, { status: 200 }));
    const { wrapper } = await mountPage();
    await fillSymptom('Worker 一直 Pending');
    userClick(buttonByText('AI 日志分析诊断'));
    await waitFor(() => calls.length === 1);
    expect(calls[0]?.init?.signal?.aborted).toBe(false);

    wrapper.unmount();
    expect(calls[0]?.init?.signal?.aborted).toBe(true);
    first.close();
    await settle(20);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('copies the diagnosis answer', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const sse = sseStream();
    stubFetch(() => new Response(sse.stream, { status: 200 }));
    await mountPage();
    await fillSymptom('Worker 一直 Pending');
    userClick(buttonByText('AI 日志分析诊断'));
    await settle(20);
    sse.send('result', { answer: '结论：镜像拉取失败' });
    sse.close();
    await waitFor(() => buttonEnabled('AI 日志分析诊断'));

    // 页头一个「复制报告」，报告面板里一个。
    const copyButtons = queryAll<HTMLButtonElement>('button').filter(
      (el) => el.textContent?.trim() === '复制报告',
    );
    expect(copyButtons).toHaveLength(2);
    userClick(copyButtons[1] as HTMLButtonElement);
    await settle(0);
    expect(writeText).toHaveBeenCalledWith('结论：镜像拉取失败');
    expect(toastMock.success).toHaveBeenCalledWith('诊断报告已复制到剪贴板');
  });

  it('copies the summary report from the header button', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await mountPage();
    userClick(buttonByText('复制报告'));
    await settle(0);

    const lines = String(writeText.mock.calls[0]?.[0]).split('\n');
    expect(lines[0]).toBe('# 问天诊断报告');
    expect(lines[1]).toMatch(/^生成时间：\d{4}-\d{2}-\d{2}T/);
    expect(lines.slice(2)).toEqual([
      '',
      'Workers: 3 (运行中 2)',
      '团队: 2 (活跃 1)',
      'Humans: 1 (活跃 1)',
      '部署模式: K8s',
      'Controller: 1.4.1',
      'Dashboard: 1.4.1',
    ]);
    expect(toastMock.success).toHaveBeenCalledWith('诊断报告已复制到剪贴板');
  });

  it('reports a clipboard failure', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error('denied');
        }),
      },
    });
    await mountPage();
    userClick(buttonByText('复制报告'));
    await settle(0);
    expect(toastMock.error).toHaveBeenCalledWith('复制失败，请手动复制');
  });

  it('downloads the log ZIP with the filename from Content-Disposition', async () => {
    const calls = stubFetch(
      () =>
        new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: {
            'content-disposition': 'attachment; filename="debug-20261130.zip"',
          },
        }),
    );
    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicked: Array<{ download: string; href: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      function (this: HTMLAnchorElement) {
        clicked.push({ download: this.download, href: this.href });
      },
    );

    await mountPage();
    userClick(buttonByText('仅收集日志 ZIP'));
    await waitFor(() => clicked.length === 1);

    expect(calls[0]?.url).toBe('/api/agentteams/debug-log/');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(headersOf(calls[0])).toEqual({ 'Content-Type': 'application/json' });
    expect(bodyOf(calls[0])).toEqual({ range: '1h', redact: true });
    expect(clicked[0]).toEqual({
      download: 'debug-20261130.zip',
      href: 'blob:mock-url',
    });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    await waitFor(() => buttonEnabled('仅收集日志 ZIP'));
    expect(toastMock.success).toHaveBeenCalledWith(
      '日志包已下载：debug-20261130.zip',
    );
    // 临时 <a> 用完就移除。
    expect(query('a[download]')).toBeNull();
  });

  it('surfaces the server error when the ZIP export fails', async () => {
    const responses = [
      Response.json({ error: '日志目录不可读' }, { status: 500 }),
      new Response('<html>bad gateway</html>', { status: 502 }),
    ];
    stubFetch(() => responses.shift() as Response);
    await mountPage();

    userClick(buttonByText('仅收集日志 ZIP'));
    await waitFor(() => toastMock.error.mock.calls.length === 1);
    expect(toastMock.error).toHaveBeenLastCalledWith('日志目录不可读');

    // 非 JSON 的错误体：保留 HTTP 状态。
    await waitFor(() => buttonEnabled('仅收集日志 ZIP'));
    userClick(buttonByText('仅收集日志 ZIP'));
    await waitFor(() => toastMock.error.mock.calls.length === 2);
    expect(toastMock.error).toHaveBeenLastCalledWith('HTTP 502');
  });
});
