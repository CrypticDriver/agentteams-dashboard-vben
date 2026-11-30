<script setup lang="ts">
import type { AuditEvent, AuditQuery } from '@/hooks/use-audit-events';

import type { Component } from 'vue';

import { computed, onMounted, onUnmounted, ref } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { currentHashParams, getHash, onHashChange } from '@/core/router-bridge';
import { useAuditEvents } from '@/hooks/use-audit-events';
import { parseAuditRef } from '@/lib/replay/audit-ref';
import {
  AlertTriangle,
  Filter,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from '@lucide/vue';

import AuditReplayLink from './audit-section-replay-link.vue';

type EntityFilter = 'all' | AuditEvent['entity_type'];

const ENTITY_OPTIONS: { id: EntityFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'worker', label: 'Worker' },
  { id: 'team', label: '团队' },
  { id: 'manager', label: 'Manager' },
  { id: 'human', label: 'Human' },
  { id: 'system', label: '系统' },
];

const SEVERITY_META: Record<
  AuditEvent['severity'],
  { className: string; icon: Component; label: string }
> = {
  info: {
    label: '信息',
    icon: ShieldCheck,
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  warning: {
    label: '警告',
    icon: AlertTriangle,
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  error: {
    label: '错误',
    icon: ShieldAlert,
    className: 'bg-red-500/10 text-red-700 dark:text-red-300',
  },
};

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString('zh-CN')} ${d.toLocaleTimeString('zh-CN')}`;
}

function actionLabel(action: string): string {
  if (action.startsWith('rbac.deny.'))
    return `拒绝：${action.slice('rbac.deny.'.length)}`;
  if (action.endsWith('-failed'))
    return `${action.replace(/-failed$/, '')} 失败`;
  return action;
}

const entityType = ref<EntityFilter>('all');
const query = computed<AuditQuery>(() => {
  const out: AuditQuery = { limit: 200 };
  if (entityType.value !== 'all') out.entityType = entityType.value;
  return out;
});

const { data, isLoading, isFetching, refetch } = useAuditEvents(query);

// 深链消费（方案 v3 C-2）：命令面板命中审计事件后写的是
// `#console/governance/audit?entity=<type>`，本视图把它读回筛选维度。
// 只接受 ENTITY_OPTIONS 里已有的值：hash 是用户能手改的输入，乱值会把筛选
// 卡成一个既不匹配选项又查不出东西的状态。
function applyEntityParam() {
  const path = getHash().replace(/^#/, '').split('?')[0];
  if (path !== 'console/governance/audit') return;
  const raw = currentHashParams()?.get('entity');
  if (!raw) return;
  if (ENTITY_OPTIONS.some((option) => option.id === raw))
    entityType.value = raw as EntityFilter;
}
let offHashChange: (() => void) | null = null;
onMounted(() => {
  applyEntityParam();
  offHashChange = onHashChange(applyEntityParam);
});
onUnmounted(() => offHashChange?.());

const description = computed(() => {
  const d = data.value;
  if (d?.source === 'controller') {
    return d.scope === 'team'
      ? `Controller 记录的治理事件（MinIO 持久存储，覆盖全部入口）。你的视图限定在团队「${d.team ?? '?'}」。`
      : 'Controller 记录的治理事件（MinIO 持久存储，覆盖全部入口：dashboard、CLI、API）。';
  }
  return d?.scope === 'self'
    ? '服务端记录的治理事件。L2 操作员视图仅显示你本人执行的操作；L3+ 平台管理员可查看全部。'
    : '服务端记录的治理事件（mutation、RBAC 拒绝、登录等）。10 MB 自动 rotate，保留 30 份归档。';
});

const rows = computed(() =>
  (data.value?.events ?? []).map((event) => ({
    event,
    meta: SEVERITY_META[event.severity],
    auditRef: parseAuditRef(event),
  })),
);
</script>

<template>
  <div class="space-y-4">
    <SectionHeader title="审计日志" :description="description" />

    <Card>
      <CardHeader
        class="flex flex-row items-center justify-between gap-2 space-y-0 pb-3"
      >
        <div class="flex items-center gap-2">
          <CardTitle class="text-base">最近事件</CardTitle>
          <Badge
            v-if="data?.source === 'controller'"
            class="bg-blue-500/10 text-blue-700 dark:text-blue-300"
          >
            数据源：Controller
          </Badge>
          <Badge
            v-else-if="data?.source === 'local'"
            class="bg-amber-500/10 text-amber-700 dark:text-amber-300"
          >
            数据源：本地日志
          </Badge>
        </div>
        <div class="flex items-center gap-2">
          <Filter class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <div class="flex flex-wrap gap-1">
            <Button
              v-for="opt in ENTITY_OPTIONS"
              :key="opt.id"
              type="button"
              size="sm"
              :variant="entityType === opt.id ? 'default' : 'outline'"
              :aria-pressed="entityType === opt.id"
              @click="entityType = opt.id"
            >
              {{ opt.label }}
            </Button>
          </div>
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label="刷新"
            :disabled="isFetching"
            @click="refetch()"
          >
            <RefreshCw
              :class="`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`"
              aria-hidden="true"
            />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div
          v-if="data?.source === 'local' && data.note"
          class="mb-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
        >
          {{ data.note }}
        </div>
        <div
          v-if="data && data.success === false"
          class="flex items-start gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm"
        >
          <AlertTriangle
            class="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <div class="space-y-1">
            <p class="font-medium text-amber-700 dark:text-amber-300">
              {{ data.error }}
            </p>
            <p class="text-xs text-muted-foreground">
              {{
                data.observedLevel == null
                  ? '服务端未收到身份头 — 当前可能处于 AGENTTEAMS_AUTH_DISABLED 本地模式或 Higress session 未透传'
                  : `服务端识别到权限等级 L${data.observedLevel}，审计视图要求 ≥ L${data.requiredLevel ?? 2}。L3+ 平台管理员可在 Higress Console 提权；L2 操作员只能看到自己执行的事件`
              }}
            </p>
          </div>
        </div>
        <div
          v-else-if="isLoading"
          class="space-y-2 py-1"
          role="status"
          aria-label="加载中"
        >
          <Skeleton v-for="i in 6" :key="i" class="h-9 w-full" />
        </div>
        <SectionEmptyState
          v-else-if="!data?.events?.length"
          title="暂无审计事件"
          :description="
            data?.scope === 'self'
              ? '视图已限定为你本人执行的治理操作'
              : undefined
          "
        />
        <Table v-else>
          <TableHeader>
            <TableRow class="hover:bg-transparent">
              <TableHead class="h-9 px-2 text-xs uppercase tracking-wide">
                时间
              </TableHead>
              <TableHead class="h-9 px-2 text-xs uppercase tracking-wide">
                操作者
              </TableHead>
              <TableHead class="h-9 px-2 text-xs uppercase tracking-wide">
                实体
              </TableHead>
              <TableHead class="h-9 px-2 text-xs uppercase tracking-wide">
                动作
              </TableHead>
              <TableHead class="h-9 px-2 text-xs uppercase tracking-wide">
                严重度
              </TableHead>
              <TableHead class="h-9 px-2 text-xs uppercase tracking-wide">
                详情
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow
              v-for="{ event, meta, auditRef } in rows"
              :key="event.id"
              class="align-top"
            >
              <TableCell class="px-2 py-2 font-mono text-xs whitespace-nowrap">
                {{ formatTimestamp(event.timestamp) }}
              </TableCell>
              <TableCell class="px-2 py-2">
                <span class="font-medium">{{ event.actor ?? '系统' }}</span>
                <span
                  v-if="event.actor_level !== undefined"
                  class="ml-1 text-xs text-muted-foreground"
                >
                  {{ `L${event.actor_level}` }}
                </span>
                <div
                  v-if="event.source_ip"
                  class="text-xs text-muted-foreground"
                >
                  {{ event.source_ip }}
                </div>
              </TableCell>
              <TableCell class="px-2 py-2">
                <Badge variant="outline" class="font-mono text-xs">
                  {{ event.kind ?? event.entity_type }}
                </Badge>
                <div class="text-xs text-muted-foreground">
                  {{ event.entity_name }}
                </div>
                <div v-if="event.team" class="text-xs text-muted-foreground">
                  {{ `团队：${event.team}` }}
                </div>
              </TableCell>
              <TableCell class="px-2 py-2 font-mono text-xs">
                {{ actionLabel(event.action) }}
              </TableCell>
              <TableCell class="px-2 py-2">
                <span
                  :class="`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${meta.className}`"
                >
                  <component
                    :is="meta.icon"
                    class="h-3 w-3"
                    aria-hidden="true"
                  />
                  {{ meta.label }}
                </span>
              </TableCell>
              <TableCell
                class="px-2 py-2 max-w-md break-words text-xs text-muted-foreground"
              >
                <div>{{ event.details ?? '—' }}</div>
                <AuditReplayLink :audit-ref="auditRef" />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  </div>
</template>
