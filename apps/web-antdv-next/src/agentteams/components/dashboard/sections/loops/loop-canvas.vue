<script lang="ts">
import type {
  LoopDefinition,
  LoopEdge,
  LoopNode,
  LoopNodeType,
} from '@/lib/loop-definition';
import type {
  Connection,
  Edge as FlowEdge,
  Node as FlowNode,
  GraphEdge,
  GraphNode,
} from '@vue-flow/core';

import type { FunctionalComponent } from 'vue';

import { h } from 'vue';

const NODE_TYPE_STYLES: Record<
  LoopNodeType,
  { badge: string; bg: string; border: string }
> = {
  start: { bg: '#f0fdf4', border: '#22c55e', badge: '起' },
  agent: { bg: '#eff6ff', border: '#3b82f6', badge: 'A' },
  human: { bg: '#fefce8', border: '#eab308', badge: '人' },
  review: { bg: '#faf5ff', border: '#a855f7', badge: '审' },
  condition: { bg: '#fff7ed', border: '#f97316', badge: '条' },
  end: { bg: '#fef2f2', border: '#ef4444', badge: '终' },
};

const NODE_TYPE_LABELS: Record<LoopNodeType, string> = {
  start: '起点',
  agent: 'Agent',
  human: '人工',
  review: '审查',
  condition: '条件',
  end: '终点',
};

/**
 * 节点标签：原版是塞进 `data.label` 的一段 JSX；vue-flow 的默认节点对非字符串
 * label 走 `h(label)`，所以这里给一个函数式组件，结构与类名同原版。
 */
function nodeLabel(
  n: LoopNode,
  style: { badge: string; border: string },
): FunctionalComponent {
  return () =>
    h('div', { class: 'text-left' }, [
      h(
        'div',
        { class: 'flex items-center gap-1 text-xs text-muted-foreground' },
        [
          h(
            'span',
            {
              class:
                'inline-flex h-4 w-4 items-center justify-center rounded-sm text-xs font-bold text-white',
              style: { backgroundColor: style.border },
            },
            style.badge,
          ),
          (NODE_TYPE_LABELS[n.type] as string | undefined) ?? n.type,
        ],
      ),
      h('div', { class: 'text-xs font-medium' }, n.label),
      n.assignee
        ? h('div', { class: 'text-xs text-muted-foreground' }, `@${n.assignee}`)
        : null,
    ]);
}

function definitionToFlow(def: LoopDefinition): {
  edges: FlowEdge[];
  nodes: FlowNode[];
} {
  // 分层初排（layer 同 project-dag 思路）：start=0 列，其余按最长上游链。
  const layerOf = new Map<string, number>();
  const incoming = new Map<string, number>();
  for (const e of def.edges)
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
  const queue = def.nodes
    .filter((n) => (incoming.get(n.id) ?? 0) === 0)
    .map((n) => n.id);
  for (const id of queue) layerOf.set(id, 0);
  let guard = def.nodes.length + 1;
  while (queue.length > 0 && guard-- > 0) {
    const cur = queue.shift() as string;
    const layer = layerOf.get(cur) ?? 0;
    for (const e of def.edges.filter((x) => x.source === cur)) {
      const nextLayer = layer + 1;
      if ((layerOf.get(e.target) ?? -1) < nextLayer) {
        layerOf.set(e.target, nextLayer);
      }
      incoming.set(e.target, (incoming.get(e.target) ?? 1) - 1);
      if ((incoming.get(e.target) ?? 0) <= 0 && !queue.includes(e.target))
        queue.push(e.target);
    }
  }
  const perLayer = new Map<number, number>();
  const saved = def.layout;

  const nodes: FlowNode[] = def.nodes.map((n) => {
    const layer = layerOf.get(n.id) ?? 0;
    const index = perLayer.get(layer) ?? 0;
    perLayer.set(layer, index + 1);
    // 历史坏草稿可能带未知 type（旧版校验放过）：降级用 agent 样式渲染，
    // 而不是取 style 时 TypeError 使整个循环分区崩溃（f5-2）。
    const style =
      (NODE_TYPE_STYLES[n.type] as
        | (typeof NODE_TYPE_STYLES)[LoopNodeType]
        | undefined) ?? NODE_TYPE_STYLES.agent;
    return {
      id: n.id,
      position: saved?.[n.id] ?? { x: layer * 230 + 40, y: index * 110 + 40 },
      data: { label: nodeLabel(n, style) },
      // React 的 style 对象会给数字补 px，Vue 不会：这里显式写单位。
      style: {
        background: style.bg,
        border: `2px solid ${style.border}`,
        borderRadius: '8px',
        width: '180px',
        padding: '6px',
      },
    };
  });

  const edges: FlowEdge[] = def.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    animated: e.conditional === true,
    label: e.label,
    style: e.conditional
      ? { stroke: '#f97316', strokeDasharray: '5 3' }
      : undefined,
    labelStyle: { fontSize: '10px', fill: '#71717a' },
  }));

  return { nodes, edges };
}

function flowToDefinition(
  base: LoopDefinition,
  nodes: ReadonlyArray<Pick<GraphNode, 'data' | 'id' | 'position'>>,
  edges: ReadonlyArray<
    Pick<GraphEdge, 'animated' | 'id' | 'label' | 'source' | 'target'>
  >,
): LoopDefinition {
  const loopNodes: LoopNode[] = nodes.map((n) => {
    const existing = base.nodes.find((x) => x.id === n.id);
    const nodeType: LoopNodeType = existing?.type ?? 'agent';
    const label: unknown = (n.data as undefined | { label?: unknown })?.label;
    return {
      id: n.id,
      type: nodeType,
      label: typeof label === 'string' ? label : (existing?.label ?? n.id),
      ...(existing?.assignee ? { assignee: existing.assignee } : {}),
      ...(existing?.description ? { description: existing.description } : {}),
    };
  });
  const loopEdges: LoopEdge[] = edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    ...(e.animated === true ? { conditional: true } : {}),
    ...(typeof e.label === 'string' && e.label ? { label: e.label } : {}),
  }));
  const layout: Record<string, { x: number; y: number }> = {};
  // 拷成普通对象：vue-flow 的 position 是响应式代理，不能原样漏进 definition。
  for (const n of nodes) layout[n.id] = { x: n.position.x, y: n.position.y };
  return {
    ...base,
    nodes: loopNodes,
    edges: loopEdges,
    layout,
    updatedAt: Date.now(),
  };
}
</script>

<script setup lang="ts">
/**
 * 循环作者画布（PRD F5.2）：节点类型 Agent/人工/审查/条件/起终点；连线
 * 表达交接（animated 虚线 = 条件退回路由）；自动初排 + 手动拖拽微调
 * （位置存 definition.layout）。本组件由 loops-section 经
 * `defineAsyncComponent` 按需分包（原版 next/dynamic），主 bundle 零画布字节
 * （PRD §8.4 性能预算）。
 *
 * 画布库：原版 `@xyflow/react`，按 PORTING-GUIDE §2 换成 `@vue-flow/core`
 * （+ background / controls）。
 *
 * 【照留的原版缺陷】原版 `useNodesState(initial.nodes)` / `useEdgesState(...)`
 * 只在挂载时取一次初值（实现就是 `useState(initial)`），之后 `definition`
 * 再变，画布里的节点 / 边并不跟着重置；而 loops-section 切换循环时本组件不会
 * 卸载。所以原版切换循环后画布仍显示挂载时那一个循环的图，此时拖动还会把旧图
 * 的节点写回新循环。这里保持同样的行为：节点 / 边只在挂载时由 `definition`
 * 生成一次，不 watch `definition`。
 */
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import { connectionExists, useVueFlow, VueFlow } from '@vue-flow/core';

import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';

const props = defineProps<{
  definition: LoopDefinition;
  readOnly?: boolean;
}>();

const emit = defineEmits<{
  /** 原版 `onChange(next)`：拖动 / 连线 / 删边后把画布回写成新的 definition。 */
  change: [next: LoopDefinition];
}>();

// 只取一次初值（见上方「照留的原版缺陷」）。
const initial = definitionToFlow(props.definition);

// 先于 <VueFlow> 建好本实例的 store：默认的"应用变更"监听在这里注册，
// 下面的监听排在它后面，所以回调里读到的已经是应用变更之后的节点 / 边。
const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addEdges } =
  useVueFlow();

onNodesChange((changes) => {
  // 拖动的位置变更即时回写（微调持久化到 definition.layout）。
  const moved = changes.filter((c) => c.type === 'position' && c.position);
  if (moved.length > 0 && !props.readOnly) {
    emit(
      'change',
      flowToDefinition(props.definition, nodes.value, edges.value),
    );
  }
});

onConnect((connection: Connection) => {
  if (props.readOnly) return;
  // 原版 addEdge：同一对端点（含 handle）已有连线时不重复添加。
  if (!connectionExists(connection, edges.value)) {
    addEdges([
      {
        ...connection,
        id: `e-${connection.source}-${connection.target}-${Date.now().toString(36)}`,
      },
    ]);
  }
  // 与原版一致：不论是否真的加了边，都在微任务里回写一次。
  const snapshot = [...nodes.value];
  queueMicrotask(() => {
    emit('change', flowToDefinition(props.definition, snapshot, edges.value));
  });
});

// 原版 onEdgesDelete：vue-flow 没有对应事件，等价物是 edges-change 里的 remove。
onEdgesChange((changes) => {
  if (props.readOnly || !changes.some((c) => c.type === 'remove')) return;
  // 原版回写用的是回调闭包里的 nodes（删除发生前那次渲染的节点）：删节点连带
  // 删边时，写回去的 definition 仍保留该节点、只少了边。这里同步取快照来保持
  // 同样的结果（vue-flow 先发边的 remove、后发节点的 remove）。
  const snapshot = [...nodes.value];
  queueMicrotask(() => {
    emit('change', flowToDefinition(props.definition, snapshot, edges.value));
  });
});
</script>

<template>
  <div
    class="h-[480px] rounded-lg border bg-background/40 overflow-hidden"
    data-testid="loop-canvas"
  >
    <VueFlow
      :nodes="initial.nodes"
      :edges="initial.edges"
      :nodes-draggable="!props.readOnly"
      :nodes-connectable="!props.readOnly"
      :elements-selectable="!props.readOnly"
      fit-view-on-init
    >
      <Background :gap="16" />
      <Controls :show-interactive="!props.readOnly" />
    </VueFlow>
  </div>
</template>
