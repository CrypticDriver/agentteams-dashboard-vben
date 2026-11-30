<script setup lang="ts">
import type {
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

interface TopologyNode {
  id: string;
  type: 'manager' | 'team' | 'worker';
  label: string;
  phase: string;
  x: number;
  y: number;
}

interface TopologyEdge {
  source: string;
  target: string;
}

const props = defineProps<{
  managers: ManagerResponse[];
  teams: TeamResponse[];
  workers: WorkerResponse[];
}>();

const NODE_COLORS: Record<string, string> = {
  manager: '#8b5cf6',
  team: '#10b981',
  worker: '#14b8a6',
};

const PHASE_FILLS: Record<string, string> = {
  Running: '#10b981',
  Ready: '#22c55e',
  Active: '#10b981',
  Sleeping: '#3b82f6',
  Pending: '#f59e0b',
  Failed: '#ef4444',
  Degraded: '#f97316',
  Stopped: '#6b7280',
  Updating: '#8b5cf6',
};

function buildGraph(
  workers: WorkerResponse[],
  teams: TeamResponse[],
  managers: ManagerResponse[],
  width: number,
  height: number,
): { edges: TopologyEdge[]; nodes: TopologyNode[] } {
  const nodes: TopologyNode[] = [];
  const edges: TopologyEdge[] = [];
  const managerCount = managers.length;
  const teamCount = teams.length;

  // Layout: managers at top, teams in middle, workers at bottom
  const managerY = 40;
  const teamY = height * 0.4;
  const workerY = height * 0.75;

  // Managers
  managers.forEach((m, i) => {
    const x =
      managerCount === 1 ? width / 2 : (width / (managerCount + 1)) * (i + 1);
    nodes.push({
      id: m.name,
      type: 'manager',
      label: m.name,
      phase: m.phase,
      x,
      y: managerY,
    });
  });

  // Teams
  teams.forEach((t, i) => {
    const x = teamCount === 1 ? width / 2 : (width / (teamCount + 1)) * (i + 1);
    nodes.push({
      id: `team-${t.name}`,
      type: 'team',
      label: t.teamName || t.name,
      phase: t.phase,
      x,
      y: teamY,
    });

    // Edge: manager → team
    if (t.leaderName) {
      edges.push({ source: t.leaderName, target: `team-${t.name}` });
    }
  });

  // Workers
  const unassigned: WorkerResponse[] = [];
  const byTeam = new Map<string, WorkerResponse[]>();
  for (const w of workers) {
    if (w.team) {
      const list = byTeam.get(w.team) || [];
      list.push(w);
      byTeam.set(w.team, list);
    } else {
      unassigned.push(w);
    }
  }

  let workerIdx = 0;
  const totalWorkers = workers.length;
  for (const w of workers) {
    const x =
      totalWorkers === 1
        ? width / 2
        : (width / (totalWorkers + 1)) * (workerIdx + 1);
    nodes.push({
      id: `worker-${w.name}`,
      type: 'worker',
      label: w.name,
      phase: w.phase,
      x,
      y: workerY,
    });

    if (w.team) {
      const teamNode = teams.find(
        (t) => t.teamName === w.team || t.name === w.team,
      );
      if (teamNode) {
        edges.push({
          source: `team-${teamNode.name}`,
          target: `worker-${w.name}`,
        });
      }
    }
    workerIdx++;
  }

  return { nodes, edges };
}

const containerRef = ref<HTMLDivElement | null>(null);
const size = ref({ width: 800, height: 400 });
const hoveredNode = ref<null | string>(null);

let observer: null | ResizeObserver = null;

onMounted(() => {
  const el = containerRef.value;
  if (!el) return;
  observer = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (entry) {
      size.value = {
        width: entry.contentRect.width,
        height: Math.max(300, entry.contentRect.height),
      };
    }
  });
  observer.observe(el);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

const graph = computed(() =>
  buildGraph(
    props.workers,
    props.teams,
    props.managers,
    size.value.width,
    size.value.height,
  ),
);

const nodeMap = computed(
  () => new Map(graph.value.nodes.map((n) => [n.id, n])),
);

const edgeLines = computed(() =>
  graph.value.edges.flatMap((edge, i) => {
    const src = nodeMap.value.get(edge.source);
    const tgt = nodeMap.value.get(edge.target);
    if (!src || !tgt) return [];
    const isHighlighted =
      hoveredNode.value === edge.source || hoveredNode.value === edge.target;
    return [
      {
        key: i,
        x1: src.x,
        y1: src.y + 12,
        x2: tgt.x,
        y2: tgt.y - 12,
        strokeWidth: isHighlighted ? 2 : 1.5,
        strokeDasharray: isHighlighted ? undefined : '4 2',
        class: isHighlighted ? 'stroke-primary' : 'stroke-muted-foreground/60',
      },
    ];
  }),
);

const nodeViews = computed(() =>
  graph.value.nodes.map((node) => {
    const isHovered = hoveredNode.value === node.id;
    return {
      node,
      color: NODE_COLORS[node.type],
      phaseFill: PHASE_FILLS[node.phase] || '#6b7280',
      isHovered,
      radius: node.type === 'manager' ? 14 : node.type === 'team' ? 12 : 8,
    };
  }),
);
</script>

<template>
  <div
    ref="containerRef"
    class="w-full h-[400px] border border-border rounded-lg bg-card/30 overflow-hidden"
  >
    <svg
      :width="size.width"
      :height="size.height"
      role="img"
      aria-label="集群拓扑图：Manager → Team → Worker 三层节点与连线"
    >
      <!-- Layer labels -->
      <text x="12" y="30" class="fill-muted-foreground text-xs font-medium">
        Managers
      </text>
      <text
        x="12"
        :y="size.height * 0.4 - 10"
        class="fill-muted-foreground text-xs font-medium"
      >
        Teams
      </text>
      <text
        x="12"
        :y="size.height * 0.75 - 10"
        class="fill-muted-foreground text-xs font-medium"
      >
        Workers
      </text>

      <!-- Edges -->
      <line
        v-for="edge in edgeLines"
        :key="edge.key"
        :x1="edge.x1"
        :y1="edge.y1"
        :x2="edge.x2"
        :y2="edge.y2"
        :stroke-width="edge.strokeWidth"
        :stroke-dasharray="edge.strokeDasharray"
        :class="edge.class"
      />

      <!-- Nodes -->
      <g
        v-for="view in nodeViews"
        :key="view.node.id"
        @mouseenter="hoveredNode = view.node.id"
        @mouseleave="hoveredNode = null"
      >
        <title>
          {{ `${view.node.label}（${view.node.type} / ${view.node.phase}）` }}
        </title>
        <!-- Outer ring (phase color) -->
        <circle
          :cx="view.node.x"
          :cy="view.node.y"
          :r="view.radius + 3"
          :fill="view.phaseFill"
          opacity="0.3"
        />
        <!-- Main circle -->
        <circle
          :cx="view.node.x"
          :cy="view.node.y"
          :r="view.radius"
          :fill="view.color"
          :stroke="view.isHovered ? 'currentColor' : 'transparent'"
          stroke-width="2"
          class="text-foreground"
        />
        <!-- Label -->
        <text
          :x="view.node.x"
          :y="view.node.y + view.radius + 14"
          text-anchor="middle"
          class="fill-foreground"
          :style="{
            fontSize: view.node.type === 'worker' ? '8px' : '10px',
            fontWeight: view.isHovered ? 'bold' : 'normal',
          }"
        >
          {{
            view.node.label.length > 12
              ? `${view.node.label.slice(0, 10)}…`
              : view.node.label
          }}
        </text>
      </g>
    </svg>
  </div>
</template>
