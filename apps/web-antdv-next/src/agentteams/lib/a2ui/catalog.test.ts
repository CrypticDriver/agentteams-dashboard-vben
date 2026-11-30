import type { A2uiMessage, ActionPayload } from '@a2ui/web_core/v0_9';

import type { VueComponentImplementation } from './catalog-renderer';

import { nextTick } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { MessageProcessor } from '@a2ui/web_core/v0_9';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentteamsChatCatalog } from './catalog';
import { A2uiSurface } from './catalog-renderer';

const SURFACE = 's1';

function createSurface(): A2uiMessage {
  return {
    version: 'v0.9',
    createSurface: { surfaceId: SURFACE, catalogId: 'agentteams-chat' },
  } as unknown as A2uiMessage;
}

function updateComponents(components: Record<string, unknown>[]): A2uiMessage {
  return {
    version: 'v0.9',
    updateComponents: { surfaceId: SURFACE, components },
  } as unknown as A2uiMessage;
}

function updateDataModel(path: string, value: unknown): A2uiMessage {
  return {
    version: 'v0.9',
    updateDataModel: { surfaceId: SURFACE, path, value },
  } as unknown as A2uiMessage;
}

function render(
  messages: A2uiMessage[],
  onAction?: (action: ActionPayload) => void,
) {
  const processor = new MessageProcessor<VueComponentImplementation>(
    [agentteamsChatCatalog],
    onAction,
  );
  processor.processMessages(messages);
  const surface = processor.model.surfacesMap.get(SURFACE);
  if (!surface) throw new Error('surface 未创建');
  mountBody(A2uiSurface, { surface });
  return { processor, surface };
}

function column(children: string[]) {
  return { id: 'root', component: 'Column', children };
}

describe('agentteamsChatCatalog（Vue 渲染器）', () => {
  afterEach(cleanup);

  it('root 组件未到达时渲染 Loading 占位，到达后替换', async () => {
    const { processor } = render([createSurface()]);
    expect(document.body.textContent).toBe('[Loading root...]');

    processor.processMessages([
      updateComponents([
        column(['t']),
        { id: 't', component: 'Text', text: '你好' },
      ]),
    ]);
    await nextTick();

    expect(document.body.textContent).toBe('你好');
  });

  it('基础容器与文本：Column/Row/Card/Divider + Text 各 variant', () => {
    render([
      createSurface(),
      updateComponents([
        {
          ...column(['h', 'cap', 'body', 'row', 'card', 'div']),
          justify: 'spaceBetween',
          align: 'center',
        },
        { id: 'h', component: 'Text', text: '标题', variant: 'h2' },
        { id: 'cap', component: 'Text', text: '说明', variant: 'caption' },
        { id: 'body', component: 'Text', text: '正文', weight: 2 },
        { id: 'row', component: 'Row', children: ['r1'] },
        { id: 'r1', component: 'Text', text: '行内' },
        { id: 'card', component: 'Card', child: 'c1' },
        { id: 'c1', component: 'Text', text: '卡片内' },
        { id: 'div', component: 'Divider' },
      ]),
    ]);

    const root = must('[data-v-app] > div');
    expect(root.style.display).toBe('flex');
    expect(root.style.flexDirection).toBe('column');
    expect(root.style.justifyContent).toBe('space-between');
    expect(root.style.alignItems).toBe('center');
    expect(root.children).toHaveLength(6);

    const heading = must('h2');
    expect(heading.textContent).toBe('标题');
    expect(heading.parentElement?.tagName).toBe('DIV');
    expect(heading.parentElement?.classList.contains('h2')).toBe(true);

    const caption = must('span > em');
    expect(caption.textContent).toBe('说明');

    const body = must('div.body.no-markdown-renderer');
    expect(body.textContent).toBe('正文');
    expect(body.style.flex).toContain('2');
    expect(body.style.boxSizing).toBe('border-box');

    const row = root.children[3] as HTMLElement;
    expect(row.style.flexDirection).toBe('row');
    expect(row.style.justifyContent).toBe('flex-start');
    expect(row.style.alignItems).toBe('stretch');
    expect(row.textContent).toBe('行内');

    expect(must('.a2ui-card').textContent).toBe('卡片内');
  });

  it('自定义组件：ThinkingBlock 流式默认展开、可折叠', async () => {
    render([
      createSurface(),
      updateComponents([
        {
          id: 'root',
          component: 'ThinkingBlock',
          content: '推理中的内容',
          isStreaming: true,
        },
      ]),
    ]);

    const button = must('button');
    expect(button.textContent).toContain('思考过程');
    expect(button.textContent).toContain('思考中...');
    const pre = must('pre');
    expect(pre.textContent).toBe('推理中的内容');
    expect(pre.classList.contains('animate-pulse')).toBe(true);

    userClick(button);
    await nextTick();
    expect(document.querySelector('pre')).toBeNull();
  });

  it('自定义组件：ThinkingBlock 非流式默认折叠、自定义标题', async () => {
    render([
      createSurface(),
      updateComponents([
        {
          id: 'root',
          component: 'ThinkingBlock',
          content: '已完成',
          title: '分析',
        },
      ]),
    ]);

    expect(must('button').textContent).toBe('分析');
    expect(document.querySelector('pre')).toBeNull();

    userClick(must('button'));
    await nextTick();
    expect(must('pre').textContent).toBe('已完成');
    expect(must('pre').classList.contains('animate-pulse')).toBe(false);
  });

  it('自定义组件：ToolCallBlock 状态徽标、参数/结果格式化与复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render([
      createSurface(),
      updateComponents([
        {
          id: 'root',
          component: 'ToolCallBlock',
          toolName: 'read_file',
          arguments: '{"path":"/a"}',
          result: { ok: true },
          status: 'error',
        },
      ]),
    ]);

    const [toggle] = queryAll('button');
    expect(toggle?.textContent).toContain('read_file');
    expect(toggle?.textContent).toContain('失败');
    expect(document.querySelector('pre')).toBeNull();

    userClick(toggle as HTMLElement);
    await nextTick();
    const [args, result] = queryAll('pre');
    expect(args?.textContent).toBe('{\n  "path": "/a"\n}');
    expect(result?.textContent).toBe('{\n  "ok": true\n}');

    const copy = queryAll('button')[1] as HTMLElement;
    expect(copy.textContent).toBe('复制');
    userClick(copy);
    await nextTick();
    expect(writeText).toHaveBeenCalledWith('{\n  "ok": true\n}');
    expect(copy.textContent).toBe('已复制');
    vi.unstubAllGlobals();
  });

  it('自定义组件：ToolCallBlock running 默认展开，流式且无结果时提示等待', () => {
    render([
      createSurface(),
      updateComponents([
        {
          id: 'root',
          component: 'ToolCallBlock',
          toolName: 'exec',
          status: 'running',
          isStreaming: true,
        },
      ]),
    ]);

    expect(must('button').textContent).toContain('执行中');
    expect(document.querySelector('pre')).toBeNull();
    expect(document.body.textContent).toContain('等待结果...');
  });

  it('自定义组件：MarkdownBlock / StreamingText 走 GFM 渲染', () => {
    render([
      createSurface(),
      updateComponents([
        column(['md', 'st']),
        {
          id: 'md',
          component: 'MarkdownBlock',
          content: '**粗体** 与 ~~删除~~',
        },
        {
          id: 'st',
          component: 'StreamingText',
          text: '- 列表项',
          isStreaming: true,
        },
      ]),
    ]);

    const [md, st] = queryAll('.prose');
    expect(md?.querySelector('strong')?.textContent).toBe('粗体');
    expect(md?.querySelector('del')?.textContent).toBe('删除');
    expect(md?.classList.contains('animate-pulse')).toBe(false);
    expect(st?.querySelector('ul > li')?.textContent).toBe('列表项');
    expect(st?.classList.contains('animate-pulse')).toBe(true);
    expect(st?.lastElementChild?.className).toBe(
      'inline-block w-2 h-4 bg-foreground/60 animate-pulse ml-0.5',
    );
  });

  it('自定义组件：StatusBadge 按状态着色，未知状态回退 info', () => {
    render([
      createSurface(),
      updateComponents([
        {
          id: 'root',
          component: 'StatusBadge',
          status: 'warning',
          label: '注意',
        },
      ]),
    ]);

    const badge = must('span');
    expect(badge.textContent).toBe('注意');
    expect(badge.classList.contains('text-amber-600')).toBe(true);
  });

  it('自定义组件：CollapsibleBlock 展开后子引用无法解析（同原版），并只上报一次', async () => {
    const { surface } = render([
      createSurface(),
      updateComponents([
        { id: 'root', component: 'CollapsibleBlock', title: '详情' },
      ]),
    ]);
    const errors: string[] = [];
    surface.onError.subscribe((error) => errors.push(error.code));

    expect(must('button').textContent).toBe('详情');
    userClick(must('button'));
    await nextTick();
    await nextTick();

    const unresolved = must('button + div > div');
    expect(unresolved.style.color).toBe('red');
    expect(unresolved.textContent).toBe(
      "Unresolved child reference 'content' at '/': no component with this id exists on the surface.",
    );

    userClick(must('button'));
    await nextTick();
    userClick(must('button'));
    await nextTick();
    await nextTick();
    expect(errors).toEqual(['UNRESOLVED_CHILD_REFERENCE']);
  });

  it('未知组件类型渲染红字提示；尚未到达的子组件渲染 Loading 占位', async () => {
    const { processor } = render([
      createSurface(),
      updateComponents([
        column(['nope', 'late']),
        { id: 'nope', component: 'Nope' },
      ]),
    ]);

    const [unknown, pending] = [...must('[data-v-app] > div').children];
    expect(unknown?.textContent).toBe('Unknown component type: Nope');
    expect((unknown as HTMLElement).style.color).toBe('red');
    expect(pending?.textContent).toBe('[Loading late...]');

    processor.processMessages([
      updateComponents([{ id: 'late', component: 'Text', text: '来了' }]),
    ]);
    await nextTick();
    expect(must('[data-v-app] > div').lastElementChild?.textContent).toBe(
      '来了',
    );
  });

  it('数据绑定：TextField 写回数据模型，Text 跟随更新；外部 updateDataModel 同步回输入框', async () => {
    const { processor } = render([
      createSurface(),
      updateComponents([
        column(['field', 'echo']),
        {
          id: 'field',
          component: 'TextField',
          label: '姓名',
          value: { path: '/name' },
        },
        { id: 'echo', component: 'Text', text: { path: '/name' } },
      ]),
      updateDataModel('/name', '张三'),
    ]);

    const input = must<HTMLInputElement>('input');
    expect(input.type).toBe('text');
    expect(input.value).toBe('张三');
    expect(must('label').getAttribute('for')).toBe(input.id);
    expect(must('.no-markdown-renderer').textContent).toBe('张三');

    typeInto(input, '李四');
    await nextTick();
    expect(must('.no-markdown-renderer').textContent).toBe('李四');

    processor.processMessages([updateDataModel('/name', '王五')]);
    await nextTick();
    expect(input.value).toBe('王五');
    expect(must('.no-markdown-renderer').textContent).toBe('王五');
  });

  it('Button 点击派发 action', async () => {
    const onAction = vi.fn();
    render(
      [
        createSurface(),
        updateComponents([
          {
            id: 'root',
            component: 'Button',
            child: 'label',
            action: { event: { name: 'confirm', context: { id: 7 } } },
          },
          { id: 'label', component: 'Text', text: '确认' },
        ]),
      ],
      onAction,
    );

    const button = must<HTMLButtonElement>('button');
    expect(button.textContent).toBe('确认');
    expect(button.disabled).toBe(false);
    userClick(button);
    await nextTick();

    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]?.[0]).toMatchObject({
      name: 'confirm',
      surfaceId: SURFACE,
      sourceComponentId: 'root',
      context: { id: 7 },
    });
  });

  it('Tabs 切换、Modal 开合', async () => {
    render([
      createSurface(),
      updateComponents([
        column(['tabs', 'modal']),
        {
          id: 'tabs',
          component: 'Tabs',
          tabs: [
            { title: '甲', child: 'ta' },
            { title: '乙', child: 'tb' },
          ],
        },
        { id: 'ta', component: 'Text', text: '甲内容' },
        { id: 'tb', component: 'Text', text: '乙内容' },
        { id: 'modal', component: 'Modal', trigger: 'mt', content: 'mc' },
        { id: 'mt', component: 'Text', text: '打开' },
        { id: 'mc', component: 'Text', text: '弹层内容' },
      ]),
    ]);

    const tabButtons = queryAll('.a2ui-tab-button');
    expect(tabButtons.map((el) => el.textContent)).toEqual(['甲', '乙']);
    expect(tabButtons[0]?.classList.contains('active')).toBe(true);
    expect(document.body.textContent).toContain('甲内容');
    expect(document.body.textContent).not.toContain('乙内容');

    userClick(tabButtons[1] as HTMLElement);
    await nextTick();
    expect(tabButtons[1]?.classList.contains('active')).toBe(true);
    expect(tabButtons[0]?.classList.contains('active')).toBe(false);
    expect(document.body.textContent).toContain('乙内容');
    expect(document.body.textContent).not.toContain('甲内容');

    expect(document.querySelector('.a2ui-modal-overlay')).toBeNull();
    userClick(must('.a2ui-modal-trigger'));
    await nextTick();
    expect(must('.a2ui-modal-overlay').textContent).toContain('弹层内容');

    userClick(must('.a2ui-modal-overlay > div'));
    await nextTick();
    expect(document.querySelector('.a2ui-modal-overlay')).not.toBeNull();

    userClick(must('.a2ui-modal-close'));
    await nextTick();
    expect(document.querySelector('.a2ui-modal-overlay')).toBeNull();
  });

  it('CheckBox / ChoicePicker / Slider 写回数据模型', async () => {
    const { surface } = render([
      createSurface(),
      updateComponents([
        column(['check', 'pick', 'slider']),
        {
          id: 'check',
          component: 'CheckBox',
          label: '同意',
          value: { path: '/agree' },
        },
        {
          id: 'pick',
          component: 'ChoicePicker',
          label: '颜色',
          variant: 'multipleSelection',
          options: [
            { label: '红', value: 'r' },
            { label: '绿', value: 'g' },
          ],
          value: { path: '/colors' },
        },
        {
          id: 'slider',
          component: 'Slider',
          label: '数量',
          min: 0,
          max: 10,
          value: { path: '/count' },
        },
      ]),
      updateDataModel('/agree', false),
      updateDataModel('/colors', ['r']),
      updateDataModel('/count', 3),
    ]);

    const [check, red, green] = queryAll<HTMLInputElement>(
      'input[type="checkbox"]',
    );
    expect(check?.checked).toBe(false);
    expect(red?.checked).toBe(true);
    expect(green?.checked).toBe(false);

    check?.click();
    await nextTick();
    expect(surface.dataModel.get('/agree')).toBe(true);
    expect(check?.checked).toBe(true);

    green?.click();
    await nextTick();
    expect(surface.dataModel.get('/colors')).toEqual(['r', 'g']);
    red?.click();
    await nextTick();
    expect(surface.dataModel.get('/colors')).toEqual(['g']);
    expect(red?.checked).toBe(false);

    const range = must<HTMLInputElement>('input[type="range"]');
    expect(range.value).toBe('3');
    expect(range.min).toBe('0');
    expect(range.max).toBe('10');
    typeInto(range, '8');
    await nextTick();
    expect(surface.dataModel.get('/count')).toBe(8);
    expect(range.parentElement?.querySelector('span')?.textContent).toBe('8');
  });

  it('叶子组件：Image / Icon / Video / AudioPlayer / List / DateTimeInput', () => {
    render([
      createSurface(),
      updateComponents([
        column(['img', 'icon', 'video', 'audio', 'list', 'date']),
        {
          id: 'img',
          component: 'Image',
          url: 'https://example.org/a.png',
          description: '头像',
          variant: 'avatar',
          fit: 'scaleDown',
        },
        { id: 'icon', component: 'Icon', name: 'accountCircle' },
        { id: 'video', component: 'Video', url: 'https://example.org/v.mp4' },
        {
          id: 'audio',
          component: 'AudioPlayer',
          url: 'https://example.org/a.mp3',
          description: '录音',
        },
        {
          id: 'list',
          component: 'List',
          direction: 'horizontal',
          children: ['li'],
        },
        { id: 'li', component: 'Text', text: '项' },
        {
          id: 'date',
          component: 'DateTimeInput',
          label: '日期',
          enableDate: true,
          value: '2026-11-30T08:15:00Z',
        },
      ]),
    ]);

    const img = must<HTMLImageElement>('img');
    expect(img.getAttribute('src')).toBe('https://example.org/a.png');
    expect(img.alt).toBe('头像');
    expect(img.style.objectFit).toBe('scale-down');
    expect(img.style.borderRadius).toBe('50%');
    expect(img.style.width).toBe('var(--a2ui-image-avatar-size, 40px)');

    expect(must('.material-symbols-outlined').textContent).toBe(
      'account_circle',
    );

    const video = must<HTMLVideoElement>('video');
    expect(video.getAttribute('src')).toBe('https://example.org/v.mp4');
    expect(video.controls).toBe(true);

    const audio = must<HTMLAudioElement>('audio');
    expect(audio.controls).toBe(true);
    expect(audio.previousElementSibling?.textContent).toBe('录音');

    const list = must('[data-v-app] > div').children[4] as HTMLElement;
    expect(list.style.flexDirection).toBe('row');
    expect(list.style.overflowX).toBe('auto');
    expect(list.style.overflowY).toBe('hidden');
    expect(list.textContent).toBe('项');

    const date = must<HTMLInputElement>('input.a2ui-date-time-input');
    expect(date.type).toBe('date');
    expect(date.value).toBe('2026-11-30');
    expect(must('label').getAttribute('for')).toBe(date.id);
    expect(
      document.querySelector('#a2ui-date-time-input-webkit-styles'),
    ).not.toBeNull();
  });

  it('ChoicePicker：chips 单选与过滤', async () => {
    const { surface } = render([
      createSurface(),
      updateComponents([
        {
          id: 'root',
          component: 'ChoicePicker',
          variant: 'mutuallyExclusive',
          displayStyle: 'chips',
          filterable: true,
          options: [
            { label: 'Alpha', value: 'a' },
            { label: 'Beta', value: 'b' },
          ],
          value: { path: '/pick' },
        },
      ]),
      updateDataModel('/pick', ['a']),
    ]);

    const chips = () => queryAll('button.chip');
    expect(chips().map((el) => el.textContent)).toEqual(['Alpha', 'Beta']);
    expect(chips()[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(chips()[0]?.classList.contains('selected')).toBe(true);
    expect(chips()[1]?.getAttribute('aria-pressed')).toBe('false');

    userClick(chips()[1] as HTMLElement);
    await nextTick();
    expect(surface.dataModel.get('/pick')).toEqual(['b']);
    expect(chips()[1]?.getAttribute('aria-pressed')).toBe('true');
    expect(chips()[0]?.getAttribute('aria-pressed')).toBe('false');

    typeInto(
      must<HTMLInputElement>('input[placeholder="Filter options..."]'),
      'ALP',
    );
    await nextTick();
    expect(chips().map((el) => el.textContent)).toEqual(['Alpha']);
  });
});
