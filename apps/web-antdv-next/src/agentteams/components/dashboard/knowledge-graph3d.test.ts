import type * as THREE from 'three';

import type { G3DLinkInput, G3DNodeInput } from './knowledge-graph3d/types';

import { ref, shallowRef } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import KnowledgeGraph3D from './knowledge-graph3d.vue';

// ── 引擎替身 ────────────────────────────────────────────────────────────
// jsdom 没有 WebGL，真引擎建不起来。替身记录每次链式调用的入参，相机 /
// 场景用真 three 对象（纯数学，不碰 GPU），这样组件的挂载、回调、卸载
// 顺序都能逐条核对。
type Fn = (...args: never[]) => unknown;

interface FakeControls {
  addEventListener: ReturnType<typeof vi.fn>;
  autoRotate: boolean;
  maxDistance: number;
  minDistance: number;
  removeEventListener: ReturnType<typeof vi.fn>;
  target: { x: number; y: number; z: number };
}

interface FakeGraph {
  calls: Map<string, unknown[][]>;
  cameraObject: THREE.PerspectiveCamera;
  config: unknown;
  controlsObject: FakeControls;
  el: HTMLElement;
}

const engine = vi.hoisted(() => ({
  instances: [] as FakeGraph[],
  throwOnCreate: '',
}));

vi.mock('3d-force-graph', async () => {
  const three = await import('three');
  function ForceGraph3D(el: HTMLElement, config: unknown) {
    if (engine.throwOnCreate) throw new Error(engine.throwOnCreate);
    const calls = new Map<string, unknown[][]>();
    const record = (name: string, args: unknown[]) => {
      const list = calls.get(name) ?? [];
      list.push(args);
      calls.set(name, list);
    };
    const cameraObject = new three.PerspectiveCamera();
    cameraObject.position.set(0, 0, 300);
    const controlsObject: FakeControls = {
      addEventListener: vi.fn(),
      autoRotate: false,
      maxDistance: 0,
      minDistance: 0,
      removeEventListener: vi.fn(),
      target: { x: 0, y: 0, z: 0 },
    };
    const scene = new three.Scene();
    const renderer = { toneMappingExposure: 1 };
    const force = { distance: vi.fn(), strength: vi.fn() };
    const base: FakeGraph = { calls, cameraObject, config, controlsObject, el };
    const methods: Record<string, (...args: unknown[]) => unknown> = {
      camera: () => cameraObject,
      cameraPosition: (pos, lookAt, ms) => {
        if (!pos) {
          const { x, y, z } = cameraObject.position;
          return { x, y, z };
        }
        record('cameraPosition', [pos, lookAt, ms]);
        const next = pos as { x: number; y: number; z: number };
        cameraObject.position.set(next.x, next.y, next.z);
        return proxy;
      },
      controls: () => controlsObject,
      d3Force: () => force,
      renderer: () => renderer,
      scene: () => scene,
    };
    const proxy: FakeGraph = new Proxy(base, {
      get(target, prop) {
        if (typeof prop !== 'string') return undefined;
        if (prop in target) return target[prop as keyof FakeGraph];
        const method = methods[prop];
        if (method) return method;
        return (...args: unknown[]) => {
          record(prop, args);
          return proxy;
        };
      },
    });
    // 真引擎会往容器里塞自己的 DOM
    el.append(document.createElement('canvas'));
    engine.instances.push(proxy);
    return proxy;
  }
  return { default: ForceGraph3D };
});

// 真 SpriteText 要 canvas 2D 上下文（jsdom 没有）：换成只记录入参的替身。
vi.mock('three-spritetext', async () => {
  const three = await import('three');
  class FakeSpriteText extends three.Object3D {
    color: string;
    text: string;
    constructor(text: string, _height: number, color: string) {
      super();
      this.text = text;
      this.color = color;
    }
  }
  return { default: FakeSpriteText };
});

class ResizeObserverStub {
  static instances: ResizeObserverStub[] = [];
  disconnect = vi.fn();
  observe = vi.fn();
  unobserve = vi.fn();
  constructor(private readonly callback: ResizeObserverCallback) {
    ResizeObserverStub.instances.push(this);
  }
  emit(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

function stubWebgl(mode: 'missing' | 'ok' | 'throws'): void {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    if (mode === 'throws') throw new Error('blocked');
    return (mode === 'ok' ? {} : null) as ReturnType<
      HTMLCanvasElement['getContext']
    >;
  });
}

beforeEach(() => {
  engine.instances = [];
  engine.throwOnCreate = '';
  ResizeObserverStub.instances = [];
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove('dark');
});

// ── 夹具 ────────────────────────────────────────────────────────────────
const NODES: G3DNodeInput[] = [
  { id: 'root', name: '团队', virtual: true },
  { id: 'a', name: 'a.md', path: 'notes/a.md' },
  {
    agent: 'w1',
    id: 'docs/b.md',
    name: 'b.md',
    path: 'docs/b.md',
    resolved: false,
  },
  { id: 'c', name: 'c' },
];
const LINKS: G3DLinkInput[] = [
  { source: 'root', target: 'a' },
  { source: 'a', target: 'docs/b.md' },
  { source: 'docs/b.md', target: 'a' },
  { source: 'a', target: 'ghost' },
];

interface Datum extends G3DNodeInput {
  _deg: number;
  val: number;
}
interface GraphData {
  links: Array<{ _bi?: boolean; source: string; target: string }>;
  nodes: Datum[];
}

function mountGraph(
  options: {
    height?: number;
    links?: G3DLinkInput[];
    nodes?: G3DNodeInput[];
  } = {},
) {
  const nodes = shallowRef(options.nodes ?? NODES);
  const links = shallowRef(options.links ?? LINKS);
  const tick = ref(0);
  const events = {
    exit: 0,
    open: [] as G3DNodeInput[],
    select: [] as string[],
  };
  const wrapper = mountHost({
    components: { KnowledgeGraph3D },
    setup() {
      return {
        colorFor: (n: G3DNodeInput) => (n.id === 'c' ? '#00ff00' : '#3366cc'),
        events,
        height: options.height,
        links,
        nodes,
        tick,
      };
    },
    // isRoot / isDirect 故意写成内联函数：宿主每次重渲染都会换一个新函数
    template: `
      <div :data-tick="tick">
        <KnowledgeGraph3D
          :nodes="nodes"
          :links="links"
          :color-for="colorFor"
          :is-root="(n) => n.virtual === true"
          :is-direct="() => false"
          :height="height"
          @open-node="events.open.push($event)"
          @select="events.select.push($event)"
          @exit3d="events.exit++"
        />
      </div>
    `,
  });
  return { events, links, nodes, tick, wrapper };
}

function graph(): FakeGraph {
  const g = engine.instances[0];
  if (!g) throw new Error('引擎没有被创建');
  return g;
}

function callsOf(name: string): unknown[][] {
  return graph().calls.get(name) ?? [];
}

function lastArgs(name: string): unknown[] {
  const args = callsOf(name).at(-1);
  if (!args) throw new Error(`引擎方法没被调用：${name}`);
  return args;
}

/** 取组件注册给引擎的回调 / accessor。 */
function handler<T extends Fn>(name: string): T {
  return lastArgs(name)[0] as T;
}

function currentData(): GraphData {
  return lastArgs('graphData')[0] as GraphData;
}

function datum(id: string): Datum {
  const found = currentData().nodes.find((n) => n.id === id);
  if (!found) throw new Error(`数据里没有节点：${id}`);
  return found;
}

/** 模拟引擎建球：对当前数据逐个调用 nodeThreeObject accessor。 */
function buildObjects(): Map<string, THREE.Group> {
  const accessor = handler<(n: Datum) => THREE.Group>('nodeThreeObject');
  return new Map(currentData().nodes.map((n) => [n.id, accessor(n)]));
}

/** 节点 Group 的子对象顺序：core / pick / orbit / glow / label。 */
function part(obj: THREE.Group | undefined, index: number): THREE.Mesh {
  const child = obj?.children[index];
  if (!child) throw new Error(`节点对象缺少第 ${index} 个子对象`);
  return child as THREE.Mesh;
}
function core(obj: THREE.Group | undefined): THREE.MeshStandardMaterial {
  return part(obj, 0).material as THREE.MeshStandardMaterial;
}
function pick(obj: THREE.Group | undefined): THREE.Mesh {
  return part(obj, 1);
}
function orbit(obj: THREE.Group | undefined): THREE.Mesh {
  return part(obj, 2);
}
function glow(obj: THREE.Group | undefined): THREE.Mesh {
  return part(obj, 3);
}

function buttonByText(text: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (b) => b.textContent?.trim() === text,
  );
  if (!found) throw new Error(`找不到按钮：${text}`);
  return found;
}

const OVERLAY_TEXT = '3D 布局计算中…';
const FALLBACK_CARD_CLASS =
  'my-10 rounded-md border border-amber-300 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200';

describe('KnowledgeGraph3D：无 WebGL 降级', () => {
  it('拿不到 WebGL 上下文：显示降级卡片，不建引擎，可回到 2D', async () => {
    stubWebgl('missing');
    const { events } = mountGraph();
    await settle();
    expect(engine.instances).toHaveLength(0);
    expect(ResizeObserverStub.instances).toHaveLength(0);

    const card = must('div.my-10');
    expect(card.className).toBe(FALLBACK_CARD_CLASS);
    const lines = [...card.querySelectorAll('p')].map((p) => p.textContent);
    expect(lines).toEqual([
      '当前浏览器/设备不支持 WebGL，3D 图谱不可用',
      '已自动保留 2D 图谱视图',
    ]);
    expect(queryAll('button')).toHaveLength(1);
    expect(document.body.textContent).not.toContain(OVERLAY_TEXT);

    userClick(buttonByText('回到 2D'));
    expect(events.exit).toBe(1);
  });

  it('先试 webgl2 再试 webgl', () => {
    stubWebgl('missing');
    mountGraph();
    const spy = vi.mocked(HTMLCanvasElement.prototype.getContext);
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['webgl2', 'webgl']);
  });

  it('探测抛异常同样降级', () => {
    stubWebgl('throws');
    mountGraph();
    expect(engine.instances).toHaveLength(0);
    expect(must('div.my-10 p').textContent).toBe(
      '当前浏览器/设备不支持 WebGL，3D 图谱不可用',
    );
  });
});

describe('KnowledgeGraph3D：初始化', () => {
  beforeEach(() => stubWebgl('ok'));

  it('在独占容器里建引擎，灌入派生数据，就绪后撤掉加载遮罩', async () => {
    mountGraph();
    const g = graph();
    expect(engine.instances).toHaveLength(1);
    expect(g.config).toEqual({ controlType: 'orbit' });
    expect(g.el.className).toBe('absolute inset-0');

    const box = g.el.parentElement as HTMLElement;
    expect(box.className).toBe('relative border border-border/60');
    expect(box.style.width).toBe('100%');
    expect(box.style.height).toBe('480px');
    expect(box.style.borderRadius).toBe('8px');
    expect(box.style.overflow).toBe('hidden');

    // 容器宽度量不到时按 960 起建；高度取 props 默认值
    expect(callsOf('width')).toEqual([[960]]);
    expect(callsOf('height')).toEqual([[480]]);
    expect(lastArgs('numDimensions')).toEqual([3]);
    expect(lastArgs('nodeId')).toEqual(['id']);
    expect(lastArgs('nodeRelSize')).toEqual([1]);
    expect(lastArgs('nodeOpacity')).toEqual([1]);
    expect(lastArgs('nodeResolution')).toEqual([24]);
    expect(lastArgs('nodeThreeObjectExtend')).toEqual([false]);
    expect(lastArgs('linkOpacity')).toEqual([0.64]);
    expect(lastArgs('linkResolution')).toEqual([4]);
    expect(lastArgs('linkDirectionalArrowRelPos')).toEqual([0.94]);
    expect(lastArgs('linkDirectionalArrowLength')).toEqual([4.2]);
    expect(lastArgs('linkDirectionalArrowResolution')).toEqual([10]);
    expect(lastArgs('enableNodeDrag')).toEqual([false]);
    expect(lastArgs('enableNavigationControls')).toEqual([true]);
    expect(lastArgs('d3AlphaDecay')).toEqual([0.038]);
    expect(lastArgs('d3VelocityDecay')).toEqual([0.3]);
    expect(lastArgs('warmupTicks')).toEqual([52]);
    expect(lastArgs('cooldownTicks')).toEqual([160]);
    expect(handler<() => string>('nodeColor')()).toBe('#ffffff');
    expect(handler<() => string>('nodeLabel')()).toBe('');

    // 先灌空图，配完场景再灌真实数据
    const dataCalls = callsOf('graphData');
    expect(dataCalls).toHaveLength(2);
    expect(dataCalls[0]).toEqual([{ links: [], nodes: [] }]);
    const data = dataCalls[1]?.[0] as GraphData;
    expect(data.nodes.map((n) => n.id)).toEqual([
      'root',
      'a',
      'docs/b.md',
      'c',
    ]);
    // val = 半径³；_deg = 度数（含指向不存在节点的边）
    expect(data.nodes.map((n) => n._deg)).toEqual([1, 4, 2, 0]);
    expect(datum('root').val).toBeCloseTo(4.8 ** 3, 10);
    expect(datum('a').val).toBeCloseTo((2.7 + Math.sqrt(4) * 0.24) ** 3, 10);
    expect(datum('c').val).toBeCloseTo(2.7 ** 3, 10);
    expect(handler<(n: Datum) => number>('nodeVal')(datum('c'))).toBe(
      datum('c').val,
    );
    // 端点不在节点集里的边被丢弃；双向边只在 source<target 那条标 _bi
    expect(data.links).toEqual([
      { _bi: false, source: 'root', target: 'a' },
      { _bi: true, source: 'a', target: 'docs/b.md' },
      { _bi: false, source: 'docs/b.md', target: 'a' },
    ]);
    const curvature = handler<(l: unknown) => number>('linkCurvature');
    expect(data.links.map((l) => curvature(l))).toEqual([0, 0.12, 0]);

    // 场景配置：相机、zoom 初值、拾取球联动
    expect(g.cameraObject.fov).toBe(44);
    expect(g.controlsObject.minDistance).toBe(78);
    expect(g.controlsObject.addEventListener).toHaveBeenCalledTimes(1);
    expect(g.controlsObject.addEventListener.mock.calls[0]?.[0]).toBe('change');

    // 引擎 DOM 之后挂 hover 提示框（初始隐藏）
    expect(g.el.children).toHaveLength(2);
    expect(g.el.children[0]?.tagName).toBe('CANVAS');
    const tip = g.el.children[1] as HTMLElement;
    expect(tip.style.display).toBe('none');
    expect(tip.style.pointerEvents).toBe('none');

    // 就绪前：遮罩在、缩放/适配/旋转禁用、回到 2D 可点
    expect(document.body.textContent).toContain(OVERLAY_TEXT);
    const spinner = must('svg.animate-spin');
    expect(spinner.getAttribute('class')).toContain(
      'h-5 w-5 animate-spin text-muted-foreground',
    );
    expect(spinner.getAttribute('aria-hidden')).toBe('true');
    expect(must<HTMLButtonElement>('button[aria-label="放大"]').disabled).toBe(
      true,
    );
    expect(buttonByText('适配视图').disabled).toBe(true);
    expect(buttonByText('回到 2D').disabled).toBe(false);

    await settle(60);
    expect(document.body.textContent).not.toContain(OVERLAY_TEXT);
    expect(must<HTMLButtonElement>('button[aria-label="放大"]').disabled).toBe(
      false,
    );
    expect(buttonByText('适配视图').disabled).toBe(false);
    expect(document.body.textContent).toContain(
      '拖拽旋转 · 滚轮缩放 · 右键平移 · 点节点选中（邻接高亮）并打开预览 · 点空白取消',
    );

    // 就绪后数据 watch 首跑：同一份数据再灌一次（原版同款）
    expect(callsOf('graphData')).toHaveLength(3);
    expect(lastArgs('graphData')[0]).toBe(data);
    // 初始 rAF fit + 就绪后 rAF fit：节点还没坐标 → 退回 zoomToFit(0, 64)
    expect(callsOf('zoomToFit')).toEqual([
      [0, 64],
      [0, 64],
    ]);
  });

  it('height 传值时容器与引擎都用它', () => {
    mountGraph({ height: 320 });
    expect((graph().el.parentElement as HTMLElement).style.height).toBe(
      '320px',
    );
    expect(callsOf('height')).toEqual([[320]]);
  });

  it('节点为空时不建引擎，遮罩保持', async () => {
    mountGraph({ links: [], nodes: [] });
    await settle(40);
    expect(engine.instances).toHaveLength(0);
    expect(document.body.textContent).toContain(OVERLAY_TEXT);
  });

  it('引擎构造抛异常：清空容器并显示初始化失败卡片，可回到 2D', async () => {
    engine.throwOnCreate = 'WebGL context lost';
    const { events } = mountGraph();
    // 置位走宏任务：同步阶段还是主视图
    expect(query('div.my-10')).toBeNull();
    await settle();

    const card = must('div.my-10');
    expect(card.className).toBe(FALLBACK_CARD_CLASS);
    const lines = [...card.querySelectorAll('p')];
    expect(lines.map((p) => p.textContent)).toEqual([
      '3D 图谱初始化失败，已回退 2D',
      'WebGL context lost',
    ]);
    expect(lines[1]?.className).toBe('mt-1 font-mono opacity-80');
    expect(query('button[aria-label="放大"]')).toBeNull();
    expect(ResizeObserverStub.instances).toHaveLength(0);

    userClick(buttonByText('回到 2D'));
    expect(events.exit).toBe(1);
  });

  it('场景级配色在初始化时定格为回退色；节点视觉在建球时读当前主题', async () => {
    document.documentElement.classList.add('dark');
    mountGraph();
    await settle(40);
    expect(callsOf('backgroundColor')).toEqual([['#ffffff']]);
    expect(handler<() => string>('linkColor')()).toBe('rgba(0,0,0,0.42)');
    expect(handler<() => string>('linkDirectionalArrowColor')()).toBe(
      'rgba(0,0,0,0.5)',
    );
    const tip = graph().el.children[1] as HTMLElement;
    expect(tip.style.color).toBe('rgb(41, 37, 34)');

    const objs = buildObjects();
    const glowMat = glow(objs.get('a')).material as THREE.MeshBasicMaterial;
    expect(glowMat.color.getHexString()).toBe('ff8a33');
    const label = objs.get('a')?.children[4] as unknown as { color: string };
    expect(label.color).toBe('rgba(255,255,255,0.88)');
  });
});

describe('KnowledgeGraph3D：交互', () => {
  beforeEach(() => stubWebgl('ok'));

  async function mountReady() {
    const mounted = mountGraph();
    await settle(60);
    const objs = buildObjects();
    const click = handler<(n: Datum) => void>('onNodeClick');
    const hover =
      handler<(n: Datum | null, prev: Datum | null) => void>('onNodeHover');
    return { ...mounted, click, hover, objs };
  }

  it('建球时给每个节点挂标签并登记视觉表（root 轨道环可见）', async () => {
    const { objs } = await mountReady();
    expect(objs.size).toBe(4);
    for (const obj of objs.values()) expect(obj.children).toHaveLength(5);
    expect(orbit(objs.get('root')).visible).toBe(true);
    expect(orbit(objs.get('a')).visible).toBe(false);
    expect(core(objs.get('c')).color.getHexString()).toBe('00ff00');
    expect(core(objs.get('root')).wireframe).toBe(false);
  });

  it('点普通节点：选中 + 外抛 select / open-node，邻居保持、其余变暗；再点取消', async () => {
    const { click, events, objs } = await mountReady();
    click(datum('a'));
    expect(events.select).toEqual(['a']);
    expect(events.open).toEqual([datum('a')]);
    await settle(0);

    const a = objs.get('a');
    expect(core(a).color.getHexString()).toBe('d9650b');
    expect(core(a).emissive.getHexString()).toBe('d9650b');
    expect(core(a).emissiveIntensity).toBe(0.32);
    expect(orbit(a).visible).toBe(true);
    expect((orbit(a).material as THREE.MeshBasicMaterial).opacity).toBe(0.78);
    expect(glow(a).visible).toBe(true);
    expect((glow(a).material as THREE.MeshBasicMaterial).opacity).toBe(0.13);

    // 邻居（root、docs/b.md）保持本色；root 是 virtual → 仍半透明
    const b = objs.get('docs/b.md');
    expect(core(b).color.getHexString()).toBe('3366cc');
    expect(core(b).opacity).toBe(1);
    expect(core(b).transparent).toBe(false);
    expect(core(objs.get('root')).opacity).toBe(0.74);
    expect(orbit(objs.get('root')).visible).toBe(true);

    // 非邻居 c 变暗
    const c = objs.get('c');
    expect(core(c).color.getHexString()).toBe('c7bfb8');
    expect(core(c).emissive.getHexString()).toBe('00ff00');
    expect(core(c).opacity).toBe(0.24);
    expect(core(c).transparent).toBe(true);
    expect((orbit(c).material as THREE.MeshBasicMaterial).opacity).toBe(0.12);

    // 再点同一节点：取消选中，不再开预览，视觉复原
    click(datum('a'));
    expect(events.select).toEqual(['a', '']);
    expect(events.open).toHaveLength(1);
    await settle(0);
    expect(core(a).color.getHexString()).toBe('3366cc');
    expect(core(a).emissiveIntensity).toBe(0.03);
    expect(glow(a).visible).toBe(false);
    expect(orbit(a).visible).toBe(false);
    expect(core(c).color.getHexString()).toBe('00ff00');
    expect(core(c).opacity).toBe(1);
    expect(core(c).transparent).toBe(false);
  });

  it('点 root：相机聚焦（600ms），不选中、不开预览', async () => {
    const { click, events } = await mountReady();
    Object.assign(datum('root'), { x: 1, y: 2, z: 3 });
    click(datum('root'));
    expect(callsOf('centerAt')).toEqual([[1, 2, 3, 600]]);
    expect(events.select).toEqual([]);
    expect(events.open).toEqual([]);
  });

  it('点空白：清选中并外抛 select("")', async () => {
    const { click, events, objs } = await mountReady();
    click(datum('c'));
    await settle(0);
    expect(glow(objs.get('c')).visible).toBe(true);

    handler<() => void>('onBackgroundClick')();
    expect(events.select).toEqual(['c', '']);
    await settle(0);
    expect(glow(objs.get('c')).visible).toBe(false);
    expect(core(objs.get('a')).opacity).toBe(1);
  });

  it('hover：提亮节点、手型光标、提示框显示名称 / 路径 / Worker / 未解析标注', async () => {
    const { hover, objs } = await mountReady();
    const el = graph().el;
    const tip = el.children[1] as HTMLElement;
    const b = objs.get('docs/b.md');

    hover(datum('docs/b.md'), null);
    expect(el.style.cursor).toBe('pointer');
    expect(tip.style.display).toBe('block');
    expect(tip.textContent).toBe(
      [
        'b.md',
        'docs/b.md',
        'Worker：w1',
        '未解析引用（文件不存在，不可点开）',
      ].join('\n'),
    );
    expect(core(b).emissiveIntensity).toBe(0.5);
    expect(glow(b).visible).toBe(true);
    expect((glow(b).material as THREE.MeshBasicMaterial).opacity).toBe(0.3);

    // path 与 id 不同 → 第二行显示 path；换节点时前一个复原
    hover(datum('a'), datum('docs/b.md'));
    expect(tip.textContent).toBe('a.md\nnotes/a.md');
    expect(core(b).emissiveIntensity).toBe(0.03);
    expect(glow(b).visible).toBe(false);
    expect(core(objs.get('a')).emissiveIntensity).toBe(0.5);

    // 名称与 id 相同且无 path → 只有一行
    hover(datum('c'), datum('a'));
    expect(tip.textContent).toBe('c');

    hover(null, datum('c'));
    expect(el.style.cursor).toBe('default');
    expect(tip.style.display).toBe('none');
    expect(core(objs.get('c')).emissiveIntensity).toBe(0.03);
  });

  it('hover root 不提示也不提亮；hover 已选中节点不改它的选中视觉', async () => {
    const { click, hover, objs } = await mountReady();
    const el = graph().el;
    const tip = el.children[1] as HTMLElement;

    hover(datum('root'), null);
    expect(el.style.cursor).toBe('default');
    expect(tip.style.display).toBe('none');
    expect(core(objs.get('root')).emissiveIntensity).toBe(0.14);

    click(datum('a'));
    await settle(0);
    hover(datum('a'), null);
    expect(tip.style.display).toBe('block');
    expect(core(objs.get('a')).emissiveIntensity).toBe(0.32);
    expect(
      (glow(objs.get('a')).material as THREE.MeshBasicMaterial).opacity,
    ).toBe(0.13);
  });

  it('提示框跟手移动，贴边时翻到指针另一侧', async () => {
    const { hover } = await mountReady();
    const el = graph().el;
    const tip = el.children[1] as HTMLElement;
    el.getBoundingClientRect = () =>
      ({ height: 300, left: 10, top: 20, width: 400 }) as DOMRect;
    const move = (clientX: number, clientY: number) =>
      el.dispatchEvent(new MouseEvent('pointermove', { clientX, clientY }));

    // 提示框隐藏时只记位置，不摆放
    move(110, 70);
    expect(tip.style.left).toBe('0px');
    hover(datum('a'), null);
    expect(tip.style.left).toBe('114px');
    expect(tip.style.top).toBe('62px');

    move(210, 120);
    expect(tip.style.left).toBe('214px');
    expect(tip.style.top).toBe('112px');

    // 右下角：x+14 / y+12 会出界 → 翻到左上（jsdom 量不到提示框尺寸，按 0 算）
    move(405, 315);
    expect(tip.style.left).toBe('385px');
    expect(tip.style.top).toBe('287px');
  });

  it('工具条：缩放按相机到 target 的位移比例移动，适配视图 650ms', async () => {
    await mountReady();
    userClick(must('button[aria-label="放大"]'));
    expect(lastArgs('cameraPosition')).toEqual([
      { x: 0, y: 0, z: 240 },
      undefined,
      240,
    ]);
    userClick(must('button[aria-label="缩小"]'));
    expect(lastArgs('cameraPosition')).toEqual([
      { x: 0, y: 0, z: 300 },
      undefined,
      240,
    ]);

    const before = callsOf('zoomToFit').length;
    userClick(buttonByText('适配视图'));
    expect(callsOf('zoomToFit')).toHaveLength(before + 1);
    expect(lastArgs('zoomToFit')).toEqual([650, 64]);
  });

  it('工具条：自动旋转开关写到 controls.autoRotate', async () => {
    await mountReady();
    const rotate = must('#graph3d-rotate');
    userClick(rotate);
    await settle(0);
    expect(graph().controlsObject.autoRotate).toBe(true);
    expect(rotate.getAttribute('aria-checked')).toBe('true');
    userClick(rotate);
    await settle(0);
    expect(graph().controlsObject.autoRotate).toBe(false);
  });

  it('工具条：回到 2D 外抛 exit3d', async () => {
    const { events } = await mountReady();
    userClick(buttonByText('回到 2D'));
    expect(events.exit).toBe(1);
  });

  it('相机变化时拾取球按相机距离缩放，夹在 [12, 34]', async () => {
    const { objs } = await mountReady();
    const g = graph();
    const onChange = g.controlsObject.addEventListener.mock.calls[0]?.[1] as
      | (() => void)
      | undefined;
    expect(onChange).toBeTypeOf('function');

    g.cameraObject.position.set(0, 0, 400);
    onChange?.();
    expect(pick(objs.get('a')).scale.x).toBeCloseTo(22, 10);
    expect(pick(objs.get('c')).scale.z).toBeCloseTo(22, 10);

    g.cameraObject.position.set(0, 0, 50);
    onChange?.();
    expect(pick(objs.get('a')).scale.x).toBe(12);

    g.cameraObject.position.set(0, 0, 5000);
    onChange?.();
    expect(pick(objs.get('a')).scale.x).toBe(34);
  });

  it('引擎收敛后 60ms 做一次 480ms 平滑 fit', async () => {
    await mountReady();
    const before = callsOf('zoomToFit').length;
    handler<() => void>('onEngineStop')();
    expect(callsOf('zoomToFit')).toHaveLength(before);
    await settle(90);
    expect(callsOf('zoomToFit')).toHaveLength(before + 1);
    expect(lastArgs('zoomToFit')).toEqual([480, 64]);
  });

  it('自持点击层：原地按下抬起命中拾取球时走同一个激活出口', async () => {
    const { events, objs } = await mountReady();
    const g = graph();
    const el = g.el;
    el.getBoundingClientRect = () =>
      ({ height: 200, left: 0, top: 0, width: 200 }) as DOMRect;
    g.cameraObject.position.set(0, 0, 100);
    g.cameraObject.lookAt(0, 0, 0);
    g.cameraObject.updateMatrixWorld();
    g.cameraObject.updateProjectionMatrix();
    // 只把 c 的拾取球放到视线上
    for (const [id, obj] of objs) {
      obj.position.set(id === 'c' ? 0 : 500, 0, 0);
      obj.updateMatrixWorld(true);
    }
    const fire = (type: string) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        button: 0,
        clientX: 100,
        clientY: 100,
      });
      Object.defineProperty(event, 'pointerId', { value: 7 });
      el.dispatchEvent(event);
    };
    fire('pointerdown');
    fire('pointerup');
    expect(events.select).toEqual(['c']);
    expect(events.open).toEqual([datum('c')]);
  });
});

describe('KnowledgeGraph3D：尺寸与数据变化', () => {
  beforeEach(() => stubWebgl('ok'));

  it('容器尺寸变化：按实测宽度改引擎尺寸，下一帧 220ms 重 fit', async () => {
    mountGraph();
    await settle(60);
    const g = graph();
    const ro = ResizeObserverStub.instances[0];
    expect(ResizeObserverStub.instances).toHaveLength(1);
    expect(ro?.observe).toHaveBeenCalledWith(g.el);

    g.el.getBoundingClientRect = () => ({ width: 640.4 }) as DOMRect;
    const fits = callsOf('zoomToFit').length;
    ro?.emit();
    expect(lastArgs('width')).toEqual([640]);
    expect(lastArgs('height')).toEqual([480]);
    await settle(60);
    expect(callsOf('zoomToFit')).toHaveLength(fits + 1);
    expect(lastArgs('zoomToFit')).toEqual([220, 64]);

    // 量不到宽度时按 960
    g.el.getBoundingClientRect = () => ({ width: 0 }) as DOMRect;
    ro?.emit();
    expect(lastArgs('width')).toEqual([960]);
  });

  it('有选中节点时尺寸变化不重 fit（保护选中视角）', async () => {
    mountGraph();
    await settle(60);
    buildObjects();
    handler<(n: Datum) => void>('onNodeClick')(datum('a'));
    await settle(0);
    const fits = callsOf('zoomToFit').length;
    ResizeObserverStub.instances[0]?.emit();
    await settle(60);
    expect(callsOf('zoomToFit')).toHaveLength(fits);
    expect(callsOf('width')).toHaveLength(2);
  });

  it('nodes / links 变化：换图、清选中（不外抛 select）、立即 fit', async () => {
    const { events, links, nodes } = mountGraph();
    await settle(60);
    const objs = buildObjects();
    const click = handler<(n: Datum) => void>('onNodeClick');
    click(datum('a'));
    await settle(0);
    expect(events.select).toEqual(['a']);
    const dataCalls = callsOf('graphData').length;
    const fits = callsOf('zoomToFit').length;

    nodes.value = [
      { id: 'a', name: 'a.md' },
      { id: 'd', name: 'd.md' },
    ];
    links.value = [{ source: 'a', target: 'd' }];
    await settle(60);

    expect(callsOf('graphData')).toHaveLength(dataCalls + 1);
    expect(currentData().nodes.map((n) => n.id)).toEqual(['a', 'd']);
    expect(currentData().links).toEqual([
      { _bi: false, source: 'a', target: 'd' },
    ]);
    expect(lastArgs('zoomToFit')).toEqual([0, 64]);
    expect(callsOf('zoomToFit')).toHaveLength(fits + 1);
    // 内部选中被清掉但不外抛
    expect(events.select).toEqual(['a']);
    // 旧图的视觉表已清空：旧对象不再被选中 watch 改写
    const stale = core(objs.get('c'));
    stale.opacity = 0.5;

    // 选中已清：再点 a 是「选中」而不是「取消」
    buildObjects();
    click(datum('a'));
    expect(events.select).toEqual(['a', 'a']);
    await settle(0);
    expect(stale.opacity).toBe(0.5);
  });

  it('宿主重渲染只换了内联函数 props：不换图、不清选中', async () => {
    const { events, tick } = mountGraph();
    await settle(60);
    buildObjects();
    const click = handler<(n: Datum) => void>('onNodeClick');
    click(datum('a'));
    await settle(0);
    const dataCalls = callsOf('graphData').length;

    tick.value += 1;
    await settle(40);
    expect(must('[data-tick]').dataset.tick).toBe('1');
    expect(callsOf('graphData')).toHaveLength(dataCalls);

    // 选中还在：再点 a 是取消
    click(datum('a'));
    expect(events.select).toEqual(['a', '']);
  });
});

describe('KnowledgeGraph3D：卸载', () => {
  beforeEach(() => stubWebgl('ok'));

  it('断开尺寸监听、摘掉指针与 controls 监听、销毁引擎并清空容器', async () => {
    const { events, wrapper } = mountGraph();
    await settle(60);
    const objs = buildObjects();
    const g = graph();
    const el = g.el;
    const removed = vi.spyOn(el, 'removeEventListener');
    const ro = ResizeObserverStub.instances[0];
    const onChange = g.controlsObject.addEventListener.mock.calls[0]?.[1];
    expect(callsOf('_destructor')).toHaveLength(0);

    wrapper.unmount();

    expect(ro?.disconnect).toHaveBeenCalledTimes(1);
    expect(removed.mock.calls.map((c) => c[0]).toSorted()).toEqual([
      'pointerdown',
      'pointermove',
      'pointerup',
    ]);
    expect(g.controlsObject.removeEventListener).toHaveBeenCalledTimes(1);
    expect(g.controlsObject.removeEventListener).toHaveBeenCalledWith(
      'change',
      onChange,
    );
    expect(callsOf('_destructor')).toEqual([[]]);
    expect(el.childNodes).toHaveLength(0);

    // 卸载后残留的回调都是空操作
    const scale = pick(objs.get('a')).scale.x;
    g.cameraObject.position.set(0, 0, 5000);
    (onChange as () => void)();
    expect(pick(objs.get('a')).scale.x).toBe(scale);
    expect(events.select).toEqual([]);
  });

  it('卸载发生在就绪 / 首次 fit 之前：定时器与动画帧不再生效', async () => {
    const { wrapper } = mountGraph();
    wrapper.unmount();
    await settle(60);
    expect(callsOf('_destructor')).toEqual([[]]);
    expect(callsOf('zoomToFit')).toHaveLength(0);
    // 数据 watch 没机会跑：只有初始化那两次灌数
    expect(callsOf('graphData')).toHaveLength(2);
  });

  it('收敛回调在卸载后触发：不再安排 fit', async () => {
    const { wrapper } = mountGraph();
    // 就绪前取到的是初始化阶段注册的回调（带卸载守卫）
    const onStop = handler<() => void>('onEngineStop');
    wrapper.unmount();
    onStop();
    await settle(90);
    expect(callsOf('zoomToFit')).toHaveLength(0);
  });
});
