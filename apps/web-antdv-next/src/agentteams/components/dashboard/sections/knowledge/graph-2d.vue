<script setup lang="ts">
// ── 2D 图谱子组件（v4：簇矩形块 + 缩放/平移 + 聚焦）──────────────────────
// 第 12 轮（装验反馈 9/18 晚「2D 很乱、不够直观、看不清楚」）：
//   ① 布局=簇矩形块（clusterGridLayout）：hub 横幅置顶 + 成员网格，
//      块间大留白，标签水平直排永不重叠（网格保证）——直观=「文件夹」；
//   ② 跨簇边收敛为块-块单线（hub 中心连线、簇对去重）——毛球消失；
//   ③ 簇轮廓虚线框 = 簇分离视觉锚；
//   ④ 缩放/平移/聚焦/悬停高亮/Esc 交互与 v3 一致（wheel 锚点缩放 0.25×–8×）。
// （自 knowledge-section.tsx 拆分，A5 纯重构。）
import type { GEdge, GNode } from './types';
import type { ClusterBlock, FocusTarget, RadialView } from './view2d';

import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';

import { nd_virtual } from './shared';
import { clampZoomView, focusView, textWidthUnits } from './view2d';

const props = defineProps<{
  /** 聚合模式：按 Worker 着色（插件 agentLegend 同款）。 */
  agentPalette?: { color: string; name: string }[];
  /** 簇块包围盒（v4 虚线框）。 */
  blocks: ClusterBlock[];
  edges: GEdge[];
  /** 簇 hub id 列表（聚焦目标 + 虚线框顺序）。 */
  hubs?: string[];
  nodes: GNode[];
  pos: Map<string, { x: number; y: number }>;
  /** 节点 id → 所属簇 hub id（clusterGridLayout 产出，聚焦归属）。 */
  sectorOf?: Map<string, string>;
  /** 节点 id → chip 尺寸（v4 矩形 chip 渲染）。 */
  size: Map<string, { h: number; w: number }>;
  view: RadialView;
}>();

const emit = defineEmits<{
  /** 原版 `onSelect(path, agent?)`。 */
  select: [path: string, agent?: string];
}>();

const hover = ref<null | number>(null);
// v3：当前视野（初始=自适应 view）、聚焦目标、拖拽态。
const vb = shallowRef<RadialView>(props.view);
const focus = shallowRef<FocusTarget | null>(null);
const panning = ref(false);
const svgRef = ref<null | SVGSVGElement>(null);
let animRaf = 0;
let drag: null | {
  moved: boolean;
  startX: number;
  startY: number;
  vb0: RadialView;
} = null;

// 布局换图（切 Worker/聚合）→ 重置缩放与聚焦。
const layoutSig = computed(
  () =>
    `${props.view.minX},${props.view.minY},${props.view.width},${props.view.height}#${props.pos.size}`,
);
watch(layoutSig, () => {
  vb.value = props.view;
  focus.value = null;
});

function cancelAnim() {
  if (animRaf) cancelAnimationFrame(animRaf);
  animRaf = 0;
}
function animateTo(target: RadialView, ms = 320) {
  cancelAnim();
  const from = { ...vb.value };
  const t0 = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    const e = 1 - (1 - k) ** 3; // easeOutCubic
    vb.value = {
      minX: from.minX + (target.minX - from.minX) * e,
      minY: from.minY + (target.minY - from.minY) * e,
      width: from.width + (target.width - from.width) * e,
      height: from.height + (target.height - from.height) * e,
    };
    if (k < 1) animRaf = requestAnimationFrame(step);
  };
  animRaf = requestAnimationFrame(step);
}
onUnmounted(cancelAnim);

// 簇根集合：优先 radialLayout hubs；缺省回退 virtual 根。
const hubSet = computed(
  () =>
    new Set(
      props.hubs && props.hubs.length > 0
        ? props.hubs
        : props.nodes.filter((nd) => nd_virtual(nd)).map((nd) => nd.id),
    ),
);
// 聚焦根=virtual 簇根（分类根/Worker 根，非文件）→ 单击=聚焦簇。
// 伪根（无 virtual 根时取度数 top 文件当 hub）仍是文件 → 单击保持预览，
// 双击=聚焦其扇区（hubSet 分支）——否则无根图谱全节点都点不开预览。
const focusHubSet = computed(
  () =>
    new Set(
      [...hubSet.value].filter((id) => {
        const nd = props.nodes.find((x) => x.id === id);
        return nd ? nd_virtual(nd) : false;
      }),
    ),
);

function sectorIdOf(id: string): string {
  return props.sectorOf?.get(id) ?? id;
}

function memberIds(target: FocusTarget): Set<string> {
  const s = new Set<string>();
  if (target.kind === 'sector') {
    props.nodes.forEach((nd) => {
      if (sectorIdOf(nd.id) === target.hubId) s.add(nd.id);
    });
  } else {
    s.add(target.id);
    props.edges.forEach((e) => {
      if (props.nodes[e.s]!.id === target.id) s.add(props.nodes[e.t]!.id);
      if (props.nodes[e.t]!.id === target.id) s.add(props.nodes[e.s]!.id);
    });
  }
  return s;
}

// 聚焦集：扇区=全成员；节点=节点+一度邻接。
const focusSet = computed<null | Set<string>>(() => {
  const target = focus.value;
  if (!target) return null;
  const s = memberIds(target);
  if (target.kind === 'sector' && s.size === 0) s.add(target.hubId);
  return s;
});

function applyFocus(target: FocusTarget | null) {
  cancelAnim();
  focus.value = target;
  if (!target) {
    animateTo(props.view, 320);
    return;
  }
  const pts = [...memberIds(target)]
    .map((id) => props.pos.get(id))
    .filter((p): p is { x: number; y: number } => p !== undefined);
  animateTo(focusView(pts) ?? props.view, 320);
}

// Esc 退出聚焦。
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && focus.value) applyFocus(null);
}
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

// wheel 缩放：原生 non-passive 监听（preventDefault 才生效，否则页面会跟着滚）。
function onWheel(e: WheelEvent) {
  const svg = svgRef.value;
  if (!svg) return;
  e.preventDefault();
  cancelAnim();
  const vb0 = vb.value;
  const factor = e.deltaY < 0 ? 1 / 1.18 : 1.18;
  let ax = vb0.minX + vb0.width / 2;
  let ay = vb0.minY + vb0.height / 2;
  try {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        ctm.inverse(),
      );
      ax = pt.x;
      ay = pt.y;
    } else {
      const rect = svg.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        ax = vb0.minX + ((e.clientX - rect.left) / rect.width) * vb0.width;
        ay = vb0.minY + ((e.clientY - rect.top) / rect.height) * vb0.height;
      }
    }
  } catch {
    /* jsdom：锚点回退视野中心 */
  }
  const w1 = vb0.width * factor;
  const h1 = vb0.height * factor;
  const fx = (ax - vb0.minX) / vb0.width;
  const fy = (ay - vb0.minY) / vb0.height;
  vb.value = clampZoomView(
    { minX: ax - fx * w1, minY: ay - fy * h1, width: w1, height: h1 },
    props.view,
  );
}
watch(
  svgRef,
  (svg, _prev, onCleanup) => {
    if (!svg) return;
    svg.addEventListener('wheel', onWheel, { passive: false });
    onCleanup(() => svg.removeEventListener('wheel', onWheel));
  },
  { flush: 'sync' },
);

function zoomBy(factor: number) {
  const vb0 = vb.value;
  const w1 = vb0.width * factor;
  const h1 = vb0.height * factor;
  const cx = vb0.minX + vb0.width / 2;
  const cy = vb0.minY + vb0.height / 2;
  animateTo(
    clampZoomView(
      { minX: cx - w1 / 2, minY: cy - h1 / 2, width: w1, height: h1 },
      props.view,
    ),
    160,
  );
}

function resetView() {
  focus.value = null;
  animateTo(props.view, 320);
}

// 拖拽平移（位移 <4px 视为背景单击 → 退出聚焦）。
function onSvgMouseDown(e: MouseEvent) {
  if (e.button !== 0) return;
  cancelAnim();
  drag = {
    startX: e.clientX,
    startY: e.clientY,
    vb0: { ...vb.value },
    moved: false,
  };
}
function onSvgMouseMove(e: MouseEvent) {
  const d = drag;
  if (!d) return;
  const dx = e.clientX - d.startX;
  const dy = e.clientY - d.startY;
  if (!d.moved && Math.hypot(dx, dy) < 4) return;
  d.moved = true;
  const svg = svgRef.value;
  if (!svg) return;
  let scale = d.vb0.width / Math.max(1, svg.getBoundingClientRect().width);
  try {
    const ctm = svg.getScreenCTM();
    if (ctm && ctm.a) scale = 1 / ctm.a;
  } catch {
    /* 回退 bounding rect 换算 */
  }
  if (!panning.value) panning.value = true;
  vb.value = {
    ...d.vb0,
    minX: d.vb0.minX - dx * scale,
    minY: d.vb0.minY - dy * scale,
  };
}
function onSvgMouseUp() {
  const d = drag;
  drag = null;
  panning.value = false;
  if (d && !d.moved && focus.value) applyFocus(null);
}
function onSvgMouseLeave() {
  drag = null;
  panning.value = false;
}

const adjacent = computed(() => {
  const set = new Set<number>();
  const h = hover.value;
  if (h !== null) {
    set.add(h);
    props.edges.forEach((e, i) => {
      if (e.s === h || e.t === h) set.add(i);
    });
  }
  return set;
});

// ②a 簇内边：节点级（chip 之下，悬停邻边高亮）；跨簇边走 hub 线层。
const innerEdges = computed(() => {
  const out: Array<{
    a: { x: number; y: number };
    b: { x: number; y: number };
    i: number;
    inFocus: number;
  }> = [];
  const fs = focusSet.value;
  props.edges.forEach((e, i) => {
    const sId = props.nodes[e.s]!.id;
    const tId = props.nodes[e.t]!.id;
    if (sectorIdOf(sId) !== sectorIdOf(tId)) return;
    const a = props.pos.get(sId);
    const b = props.pos.get(tId);
    if (!a || !b) return;
    out.push({
      i,
      a,
      b,
      inFocus: fs ? (fs.has(sId) && fs.has(tId) ? 1 : 0.1) : 1,
    });
  });
  return out;
});

// 跨簇边收敛：同簇对只画一条 hub→hub 线（块-块语义），簇内边=节点级。
const crossHubEdges = computed(() => {
  const seen = new Set<string>();
  const out: Array<{
    a: string;
    b: string;
    inFocus: number;
    pa: { x: number; y: number };
    pb: { x: number; y: number };
  }> = [];
  const fs = focusSet.value;
  props.edges.forEach((e) => {
    const sa = sectorIdOf(props.nodes[e.s]!.id);
    const sb = sectorIdOf(props.nodes[e.t]!.id);
    if (sa === sb) return;
    const key = sa < sb ? `${sa}|${sb}` : `${sb}|${sa}`;
    if (seen.has(key)) return;
    seen.add(key);
    const pa = props.pos.get(sa);
    const pb = props.pos.get(sb);
    if (!pa || !pb) return;
    out.push({
      a: sa,
      b: sb,
      pa,
      pb,
      inFocus: fs ? (fs.has(sa) && fs.has(sb) ? 1 : 0.15) : 1,
    });
  });
  return out;
});

function colorOf(i: number): string {
  const node = props.nodes[i]!;
  if (props.agentPalette && node.agent) {
    return (
      props.agentPalette.find((l) => l.name === node.agent)?.color ?? '#8c8c8c'
    );
  }
  return node.isMemory ? '#f59e0b' : '#6366f1';
}
function strokeOf(i: number): string {
  if (props.agentPalette && props.nodes[i]!.agent) return 'rgba(0,0,0,0.35)';
  return props.nodes[i]!.isMemory ? '#b45309' : '#4338ca';
}
function hubColorOf(hubId: string): string {
  const i = props.nodes.findIndex((nd) => nd.id === hubId);
  return i === -1 ? '#8c8c8c' : colorOf(i);
}

const focusLabel = computed(() => {
  const target = focus.value;
  if (!target) return null;
  return props.nodes.find((nd) =>
    target.kind === 'sector' ? nd.id === target.hubId : nd.id === target.id,
  )?.label;
});

// ① 节点=矩形 chip（标签恒显，网格保证不重叠；悬停=描边加粗+邻接保留）。
// v4：网格布局标签永不重叠 → 全节点恒挂标签（不再薄化/白名单）。
const chips = computed(() => {
  const out: Array<{
    active: boolean;
    dim: boolean;
    hovered: boolean;
    i: number;
    isHub: boolean;
    node: GNode;
    p: { x: number; y: number };
    s: { h: number; w: number };
    shown: string;
  }> = [];
  const fs = focusSet.value;
  props.nodes.forEach((node, i) => {
    const p = props.pos.get(node.id);
    const s = props.size.get(node.id);
    if (!p || !s) return;
    // 12.12：截断按 CJK 加权宽逐字累加（与 chipWidth 同口径），不再一律 / FONT_W。
    let usedW = 0;
    let maxChars = 0;
    for (let ci = 0; ci < node.label.length; ci += 1) {
      const cw = textWidthUnits(node.label[ci]!);
      if (usedW + cw > s.w - 14) break;
      usedW += cw;
      maxChars = ci + 1;
    }
    maxChars = Math.max(3, maxChars);
    out.push({
      node,
      i,
      p,
      s,
      isHub: hubSet.value.has(node.id),
      dim: fs !== null && !fs.has(node.id),
      hovered: hover.value === i,
      active: hover.value === null || adjacent.value.has(i),
      shown:
        node.label.length > maxChars
          ? `${node.label.slice(0, maxChars - 1)}…`
          : node.label,
    });
  });
  return out;
});

function onNodeClick(node: GNode) {
  if (focusHubSet.value.has(node.id)) {
    applyFocus({ kind: 'sector', hubId: node.id });
    return;
  }
  emit('select', node.path, node.agent);
}
function onNodeDblClick(node: GNode, isHub: boolean) {
  if (isHub) applyFocus({ kind: 'sector', hubId: node.id });
  else applyFocus({ kind: 'node', id: node.id });
}
</script>

<template>
  <p v-if="props.nodes.length === 0" class="p-4 text-xs text-muted-foreground">
    该 Worker 暂无知识库文件（MEMORY.md/memory/digest）。
  </p>
  <div v-else class="relative h-full w-full overflow-hidden">
    <svg
      ref="svgRef"
      :viewBox="`${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`"
      class="h-full w-full"
      :style="{ cursor: panning ? 'grabbing' : 'grab', touchAction: 'none' }"
      role="img"
      aria-label="知识库 wikilink 图谱（滚轮缩放、拖拽平移）"
      @mousedown="onSvgMouseDown"
      @mousemove="onSvgMouseMove"
      @mouseup="onSvgMouseUp"
      @mouseleave="onSvgMouseLeave"
    >
      <!-- ③ 簇块虚线框（簇分离视觉锚，替代 v3 扇区边界弧）。 -->
      <rect
        v-for="b in props.blocks"
        :key="`blk-${b.hubId}`"
        :x="b.minX"
        :y="b.minY"
        :width="b.w"
        :height="b.h"
        :rx="16"
        :fill="hubColorOf(b.hubId)"
        :fill-opacity="0.045"
        :stroke="hubColorOf(b.hubId)"
        :stroke-opacity="0.3"
        :stroke-width="1"
        stroke-dasharray="4 5"
      />
      <!-- ②a 簇内边：节点级（chip 之下，悬停邻边高亮）。 -->
      <line
        v-for="e in innerEdges"
        :key="e.i"
        :x1="e.a.x"
        :y1="e.a.y"
        :x2="e.b.x"
        :y2="e.b.y"
        :stroke="hover != null && adjacent.has(e.i) ? '#f59e0b' : '#94a3b8'"
        :stroke-opacity="
          (hover == null ? 0.35 : adjacent.has(e.i) ? 0.9 : 0.1) * e.inFocus
        "
        :stroke-width="hover != null && adjacent.has(e.i) ? 1.8 : 1.2"
      />
      <!-- ②b 跨簇边：簇对去重后的 hub→hub 块级单线（v4 毛球治理）。 -->
      <line
        v-for="e in crossHubEdges"
        :key="`x-${e.a}-${e.b}`"
        :x1="e.pa.x"
        :y1="e.pa.y"
        :x2="e.pb.x"
        :y2="e.pb.y"
        :stroke="hubColorOf(e.a)"
        :stroke-opacity="0.22 * e.inFocus"
        :stroke-width="1.4"
      />
      <g
        v-for="chip in chips"
        :key="chip.node.id"
        :transform="`translate(${chip.p.x}, ${chip.p.y})`"
        class="cursor-pointer"
        @mouseenter="hover = chip.i"
        @mouseleave="hover = null"
        @click.stop="onNodeClick(chip.node)"
        @dblclick.stop="onNodeDblClick(chip.node, chip.isHub)"
      >
        <rect
          :x="-chip.s.w / 2"
          :y="-chip.s.h / 2"
          :width="chip.s.w"
          :height="chip.s.h"
          :rx="chip.s.h / 2"
          :fill="colorOf(chip.i)"
          :fill-opacity="
            chip.dim ? 0.06 : chip.hovered ? 0.32 : chip.isHub ? 0.22 : 0.13
          "
          :stroke="strokeOf(chip.i)"
          :stroke-opacity="chip.dim ? 0.15 : chip.hovered ? 1 : 0.75"
          :stroke-width="chip.hovered ? 2 : chip.isHub ? 1.6 : 1.2"
        />
        <text
          :y="4"
          text-anchor="middle"
          class="select-none"
          :font-size="chip.isHub ? 11.5 : 11"
          :font-weight="chip.isHub ? 600 : 400"
          fill="currentColor"
          :opacity="chip.dim ? 0.2 : chip.active ? 0.92 : 0.3"
          style="paint-order: stroke"
          stroke="var(--card)"
          stroke-width="3"
          stroke-linejoin="round"
        >
          {{ chip.shown }}
        </text>
        <title v-if="!chip.dim">{{ chip.node.label }}</title>
      </g>
    </svg>
    <!-- ② 聚焦 chip（点按退出）。 -->
    <button
      v-if="focus"
      type="button"
      class="absolute left-2 top-2 rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-xs text-violet-700 hover:bg-violet-500/20 dark:text-violet-300"
      @click="applyFocus(null)"
    >
      🎯 {{ focusLabel ?? '簇' }} · 退出
    </button>
    <!-- ① 缩放控制。 -->
    <div class="absolute right-2 top-2 flex flex-col gap-1">
      <button
        type="button"
        title="放大"
        aria-label="放大"
        class="h-6 w-6 rounded-md border border-border bg-background/85 text-sm leading-none hover:bg-accent"
        @click="zoomBy(1 / 1.5)"
      >
        ＋
      </button>
      <button
        type="button"
        title="缩小"
        aria-label="缩小"
        class="h-6 w-6 rounded-md border border-border bg-background/85 text-sm leading-none hover:bg-accent"
        @click="zoomBy(1.5)"
      >
        －
      </button>
      <button
        type="button"
        title="复位视野"
        aria-label="复位视野"
        class="h-6 w-6 rounded-md border border-border bg-background/85 text-sm leading-none hover:bg-accent"
        @click="resetView"
      >
        ⟳
      </button>
    </div>
    <div
      class="pointer-events-none absolute bottom-1 left-2 text-xs text-muted-foreground"
    >
      滚轮缩放 · 拖拽平移 · 点簇根聚焦 · 双击节点邻域 · Esc 退出
    </div>
  </div>
</template>
