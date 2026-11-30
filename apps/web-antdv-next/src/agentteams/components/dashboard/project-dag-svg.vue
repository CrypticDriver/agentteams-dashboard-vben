<script setup lang="ts">
import type { ProjectDag } from '@/lib/project-dag';

import type { DagNodeColor } from './project-dag-svg';

import { computed, useId } from 'vue';

import { criticalPathOf, layoutProjectDag } from '@/lib/project-dag';

/**
 * Shared top-down DAG renderer (dependency graph as an SVG). Used by the
 * task board (MinIO data) and the projects section (workflow API data).
 *
 * Layout is computed inside via layoutProjectDag; pass `dag` plus a
 * status→color table. Ready nodes (all deps completed, from `next`) get a
 * cyan dashed border + dot.
 *
 * F5.1 编排可视化强化：
 * - 节点显示责任 Agent（assignee 副行）；
 * - 卡住节点（blocked/revision）红色警示描边，onStuckNodeClick 提供定位
 *   入口（跳对应 Agent 会话）；
 * - 条件边（conditional）虚线；
 * - 关键路径（最长链）节点/边 amber 高亮；
 * - onNodeClick 供上层做接力卡/会话跳转。
 */
const props = withDefaults(
  defineProps<{
    dag: ProjectDag;
    gapY?: number;
    nodeColors: Record<string, DagNodeColor>;
    nodeHeight?: number;
    nodeWidth?: number;
    /** 节点点击（任意节点：接力卡双向跳转入口）。 */
    onNodeClick?: (_nodeId: string) => void;
    /** 卡住节点点击（跳对应 Agent 会话）；未传时卡住节点仍只有警示样式。 */
    onStuckNodeClick?: (_nodeId: string) => void;
    /** aria-label for the rendered graph. */
    title?: string;
  }>(),
  {
    gapY: 64,
    nodeHeight: 40,
    nodeWidth: 190,
    onNodeClick: undefined,
    onStuckNodeClick: undefined,
    title: undefined,
  },
);

/** 卡住状态（F5.1）：blocked / revision → 红色警示描边 + 定位入口。 */
const STUCK_STATUSES = new Set(['blocked', 'revision']);

const CRITICAL_STROKE = '#f59e0b';

// Per-instance marker id — the task board and the projects topo view can
// render on the same page; a shared document id would make url(#...) always
// resolve to the first instance.
const markerId = useId();
const layout = computed(() =>
  layoutProjectDag(props.dag, {
    nodeWidth: props.nodeWidth,
    nodeHeight: props.nodeHeight,
    gapY: props.gapY,
  }),
);
const critical = computed(() => criticalPathOf(props.dag));

const edges = computed(() => {
  const W = props.nodeWidth;
  const H = props.nodeHeight;
  const { positions } = layout.value;
  return props.dag.edges.flatMap((e, i) => {
    const a = positions.get(e.source);
    const b = positions.get(e.target);
    if (!a || !b) return [];
    const x1 = a.x + W / 2;
    const y1 = a.y + H;
    const x2 = b.x + W / 2;
    const y2 = b.y;
    const my = (y1 + y2) / 2;
    const onCritical =
      critical.value.has(e.source) && critical.value.has(e.target);
    return [
      {
        key: `edge-${i}`,
        d: `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`,
        stroke: onCritical ? CRITICAL_STROKE : 'rgba(148,163,184,0.55)',
        strokeWidth: onCritical ? 2 : 1.2,
        strokeDasharray: e.conditional ? '4 3' : undefined,
        opacity: onCritical ? 0.95 : undefined,
      },
    ];
  });
});

const nodes = computed(() => {
  const H = props.nodeHeight;
  const { positions } = layout.value;
  return props.dag.nodes.flatMap((n) => {
    const p = positions.get(n.id);
    if (!p) return [];
    const colors = (props.nodeColors[n.status] ?? props.nodeColors.unknown)!;
    const stuck = STUCK_STATUSES.has(n.status);
    const onCritical = critical.value.has(n.id);
    const clickable = Boolean(
      props.onNodeClick || (stuck && props.onStuckNodeClick),
    );
    // ~14 CJK glyphs at 11px fit inside the default 190px node width.
    const label = n.title.length > 14 ? `${n.title.slice(0, 14)}…` : n.title;
    const assignee =
      n.assignee && n.assignee.length > 18
        ? `${n.assignee.slice(0, 18)}…`
        : n.assignee;
    const handleClick = () => {
      if (stuck && props.onStuckNodeClick) props.onStuckNodeClick(n.id);
      else props.onNodeClick?.(n.id);
    };
    return [
      {
        id: n.id,
        ready: n.ready,
        stuck,
        clickable,
        handleClick,
        label,
        assignee,
        tooltip: stuck ? `${n.title}（卡住 — 点击定位责任 Agent）` : n.title,
        fill: colors.fill,
        textFill: colors.text,
        x: p.x,
        y: p.y,
        height: H + (assignee ? 12 : 0),
        stroke: stuck
          ? '#ef4444'
          : onCritical
            ? CRITICAL_STROKE
            : n.ready
              ? '#22d3ee'
              : colors.stroke,
        strokeWidth: stuck
          ? 2.2
          : onCritical && !n.ready
            ? 1.8
            : n.ready
              ? 1.8
              : 1,
        readyCy: p.y + H / 2 - (assignee ? 6 : 0),
        labelY: p.y + (assignee ? H / 2 - 2 : H / 2 + 4),
        assigneeY: p.y + H - 2,
      },
    ];
  });
});
</script>

<template>
  <svg
    v-if="props.dag.nodes.length > 0"
    :width="layout.width"
    :height="layout.height"
    :viewBox="`0 0 ${layout.width} ${layout.height}`"
    role="img"
    :aria-label="props.title ?? '项目任务依赖图'"
  >
    <path
      v-for="edge in edges"
      :key="edge.key"
      :d="edge.d"
      fill="none"
      :stroke="edge.stroke"
      :stroke-width="edge.strokeWidth"
      :stroke-dasharray="edge.strokeDasharray"
      :marker-end="`url(#${markerId})`"
      :opacity="edge.opacity"
    />
    <defs>
      <marker
        :id="markerId"
        markerWidth="7"
        markerHeight="7"
        refX="6"
        refY="3"
        orient="auto"
      >
        <path d="M0,0 L7,3 L0,6 Z" fill="rgba(148,163,184,0.7)" />
      </marker>
    </defs>
    <g
      v-for="node in nodes"
      :key="node.id"
      :class="node.clickable ? 'cursor-pointer' : undefined"
      @click="node.clickable ? node.handleClick() : undefined"
    >
      <title>{{ node.tooltip }}</title>
      <rect
        :x="node.x"
        :y="node.y"
        :width="props.nodeWidth"
        :height="node.height"
        rx="7"
        :fill="node.fill"
        :stroke="node.stroke"
        :stroke-width="node.strokeWidth"
        :stroke-dasharray="node.ready ? '5 3' : undefined"
      />
      <circle
        v-if="node.ready"
        :cx="node.x + 10"
        :cy="node.readyCy"
        r="3"
        fill="#22d3ee"
      />
      <circle
        v-if="node.stuck"
        :cx="node.x + props.nodeWidth - 9"
        :cy="node.y + 9"
        r="3.5"
        fill="#ef4444"
      >
        <animate
          attributeName="opacity"
          values="1;0.3;1"
          dur="1.6s"
          repeatCount="indefinite"
        />
      </circle>
      <text
        :x="node.x + 18"
        :y="node.labelY"
        font-size="11"
        :fill="node.textFill"
        font-family="inherit"
      >
        {{ node.label }}
      </text>
      <text
        v-if="node.assignee"
        :x="node.x + 18"
        :y="node.assigneeY"
        font-size="9"
        fill="rgba(113,113,122,0.9)"
        font-family="inherit"
      >
        @{{ node.assignee }}
      </text>
    </g>
  </svg>
</template>
