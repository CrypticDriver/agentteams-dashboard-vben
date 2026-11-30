<script setup lang="ts">
// 千锻注入面板——注入模式（更新已选 Worker / 新建 Worker 并注入）+ mapping
// 逐角色选现有 worker / create_workers 行（name/role/model）+ apply soul 开关
// + 注入按钮；结果表逐 worker 状态（souls/created 逐项 + partial），覆盖前
// 的 SOUL 冲突须显式确认。写入 Worker CR（Controller PUT/POST /workers）。

import type { WorkerResponse } from '@/lib/agentteams-api';

import type {
  MillforgeCore,
  MillforgeCreateRow,
  MillforgeInjectMode,
} from './use-millforge-core';

import { computed } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AlertTriangle, Loader2, XCircle } from '@lucide/vue';

import StatusCell from './millforge-inject-panel-status-cell.vue';

const props = withDefaults(
  defineProps<{
    core: MillforgeCore;
    /** 新建 Worker 行的模型候选（与 Worker 模型编辑同源；空 = 纯自由输入）。 */
    modelAliases?: readonly string[];
    teamName: string;
    workers: WorkerResponse[];
  }>(),
  { modelAliases: () => [] },
);

const MODES: { label: string; value: MillforgeInjectMode }[] = [
  { value: 'mapping', label: '更新已选 Worker' },
  { value: 'create', label: '新建 Worker 并注入' },
];

const MODE_LABELS: Record<string, string> = {
  overwrite: '覆盖',
  unchanged: '跳过',
  rollback: '回滚',
  apply: '写入',
};

const budgetAllOk = computed(
  () => props.core.build?.roles.every((role) => role.budget_ok) ?? true,
);
const workerOptions = computed(() =>
  props.workers.map((worker) => ({
    value: worker.name,
    label: `${worker.name}（${worker.role || 'worker'}${worker.team ? ` · ${worker.team}` : ''}）`,
  })),
);

const resultRows = computed(() => {
  const result = props.core.injectResult;
  return result
    ? [
        ...result.souls.map((entry) => ({
          kind: '更新 SOUL',
          target: entry.worker || '—',
          entry,
        })),
        ...result.created.map((entry) => ({
          kind: '新建 Worker',
          target: entry.name || '—',
          entry,
        })),
      ]
    : [];
});

// 注入结果底部「core 技能：…」一行的三段文本（原版在 JSX 里内联拼接）。
const coreSkillStatus = computed(
  () => props.core.injectResult?.core_skill.status,
);
const coreSkillAssignedText = computed(() => {
  const assigned = props.core.injectResult?.core_skill.assigned;
  return assigned?.length ? `（已挂接：${assigned.join('、')}）` : '';
});
const coreSkillDetailText = computed(() => {
  const detail = props.core.injectResult?.core_skill.detail;
  return detail ? ` — ${detail}` : '';
});

function patchRow(key: string, patch: Partial<MillforgeCreateRow>) {
  props.core.setCreateRows((previous) =>
    previous.map((item) => (item.key === key ? { ...item, ...patch } : item)),
  );
}

async function rollback(target: string) {
  const ok = await props.core.rollbackSoul(target);
  if (ok) {
    // 回滚成功即刷新历史（后端已记录 rollback）。
    void props.core.loadInjections();
  }
}

function onConflictOpenChange(open: boolean) {
  if (!open) props.core.cancelSoulOverwrite();
}
</script>

<template>
  <div v-if="props.core.build" class="space-y-2">
    <div
      class="inline-flex overflow-hidden rounded-md border"
      role="group"
      aria-label="注入模式"
    >
      <button
        v-for="mode in MODES"
        :key="mode.value"
        type="button"
        :aria-pressed="props.core.injectMode === mode.value"
        class="min-h-9 px-2.5 text-xs"
        :class="
          props.core.injectMode === mode.value
            ? 'bg-primary text-primary-foreground'
            : 'hover:bg-muted'
        "
        @click="props.core.setInjectMode(mode.value)"
      >
        {{ mode.label }}
      </button>
    </div>

    <div v-if="props.core.injectMode === 'mapping'" class="space-y-1">
      <p class="text-xs font-semibold text-muted-foreground">
        逐角色选现有 Worker（mapping）
      </p>
      <div
        v-for="role in props.core.build.roles"
        :key="role.role"
        class="flex items-center gap-2"
        :data-testid="`millforge-mapping-${role.role}`"
      >
        <span class="w-28 shrink-0 truncate font-mono text-xs">
          {{ role.role
          }}<span class="text-muted-foreground">（{{ role.kind }}）</span>
        </span>
        <Select
          :value="props.core.mapping[role.role] || undefined"
          @update:value="
            (value: string) =>
              props.core.setMapping({
                ...props.core.mapping,
                [role.role]: value,
              })
          "
        >
          <SelectTrigger
            class="h-8 min-w-0 flex-1 text-xs"
            :aria-label="`角色 ${role.role} 的 Worker`"
          >
            <SelectValue placeholder="选择现有 Worker（不选 = 该角色不注入）" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="option in workerOptions"
              :key="option.value"
              :value="option.value"
              class="text-xs"
            >
              {{ option.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
    <div v-else class="space-y-1">
      <p class="text-xs font-semibold text-muted-foreground">
        新建 Worker 行（create_workers：name/role/model）
      </p>
      <div
        v-for="row in props.core.createRows"
        :key="row.key"
        class="space-y-1 rounded-md border border-dashed p-1.5"
      >
        <p class="text-xs text-muted-foreground">
          角色：<span class="font-mono">{{ row.role_id }}</span>
        </p>
        <div class="flex flex-wrap items-center gap-1.5">
          <Input
            :aria-label="`Worker 名（${row.role_id}）`"
            class="h-8 min-w-0 flex-[1_1_140px] text-xs"
            :placeholder="`Worker 名（${props.teamName || 'team'}-${row.role_id}）`"
            :value="row.name"
            @update:value="
              (value: string) => patchRow(row.key, { name: value })
            "
          />
          <Select
            :value="row.role"
            @update:value="
              (value: string) =>
                patchRow(row.key, { role: value as 'team_leader' | 'worker' })
            "
          >
            <SelectTrigger
              class="h-8 w-32 text-xs"
              :aria-label="`角色类型（${row.role_id}）`"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="team_leader" class="text-xs">
                team_leader
              </SelectItem>
              <SelectItem value="worker" class="text-xs">worker</SelectItem>
            </SelectContent>
          </Select>
          <Combobox
            :aria-label="`模型（${row.role_id}）`"
            class="min-w-0 flex-[1_1_140px]"
            input-class="text-xs"
            placeholder="模型（可选，留空跟随集群默认）"
            :value="row.model"
            :options="props.modelAliases"
            @update:value="(model: string) => patchRow(row.key, { model })"
          />
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <label class="flex min-h-9 items-center gap-1.5 text-xs">
        <input
          type="checkbox"
          class="size-3.5"
          :checked="props.core.applySoul"
          @change="
            props.core.setApplySoul(($event.target as HTMLInputElement).checked)
          "
        />
        写入 SOUL（mapping/新建行）
      </label>
      <span class="text-xs text-muted-foreground">
        core 技能已由 TeamHarness 提供（AgentTeams 1.2.6+），注入只写 SOUL
      </span>
    </div>

    <Alert v-if="!budgetAllOk" class="py-2">
      <AlertTriangle class="size-4" aria-hidden="true" />
      <AlertDescription class="text-xs">
        预算未全绿——后端将拒绝注入（回模板层减片段或提预算走人审）。
      </AlertDescription>
    </Alert>

    <Button
      size="sm"
      class="h-10 min-h-10"
      data-testid="millforge-inject"
      :disabled="!budgetAllOk || !props.teamName || props.core.injecting"
      @click="void props.core.doInject(props.teamName)"
    >
      <Loader2
        v-if="props.core.injecting"
        class="size-3.5 animate-spin"
        aria-hidden="true"
      />
      注入到「{{ props.teamName || '—' }}」
    </Button>

    <Alert v-if="props.core.injectError" variant="destructive">
      <XCircle class="size-4" aria-hidden="true" />
      <AlertTitle>注入失败</AlertTitle>
      <AlertDescription class="break-all font-mono text-xs">
        {{ props.core.injectError }}
      </AlertDescription>
    </Alert>

    <div v-if="props.core.injectResult" class="space-y-1">
      <p
        class="flex items-center gap-1 text-xs font-semibold text-muted-foreground"
      >
        <template v-if="props.core.injectResult.partial">
          <AlertTriangle class="size-3 text-amber-500" aria-hidden="true" />
          注入结果（部分失败）
        </template>
        <template v-else>注入结果（全部成功）</template>
        <Badge
          v-if="props.core.injectResult.partial"
          variant="outline"
          class="text-xs"
        >
          partial
        </Badge>
      </p>
      <div class="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead class="h-8 text-xs">Worker</TableHead>
              <TableHead class="h-8 text-xs">角色</TableHead>
              <TableHead class="h-8 text-xs">动作</TableHead>
              <TableHead class="h-8 text-xs">状态</TableHead>
              <TableHead class="h-8 text-xs">方式</TableHead>
              <TableHead class="h-8 text-xs">错误</TableHead>
              <TableHead class="h-8 text-xs">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-if="resultRows.length === 0">
              <TableCell colspan="7" class="text-xs text-muted-foreground">
                —
              </TableCell>
            </TableRow>
            <template v-else>
              <TableRow
                v-for="row in resultRows"
                :key="`${row.entry.role_id}:${row.target}`"
              >
                <TableCell class="max-w-40 truncate py-1 text-xs">
                  {{ row.target }}
                </TableCell>
                <TableCell class="py-1 font-mono text-xs">
                  {{ row.entry.role_id }}
                </TableCell>
                <TableCell class="py-1 text-xs">{{ row.kind }}</TableCell>
                <TableCell class="py-1 text-xs">
                  <StatusCell :entry="row.entry" />
                </TableCell>
                <TableCell class="py-1 text-xs">
                  {{ MODE_LABELS[row.entry.mode || ''] || '—' }}
                </TableCell>
                <TableCell class="max-w-56 py-1 text-xs break-all">
                  <span
                    v-if="row.entry.error"
                    class="font-mono text-destructive"
                  >
                    {{ row.entry.error }}
                  </span>
                  <template v-else>—</template>
                </TableCell>
                <TableCell class="py-1">
                  <Button
                    v-if="
                      row.entry.prev_sha256 && row.entry.mode === 'overwrite'
                    "
                    variant="link"
                    size="sm"
                    class="h-6 p-0 text-xs"
                    @click="void rollback(row.target)"
                  >
                    回滚
                  </Button>
                  <span v-else class="text-xs text-muted-foreground">—</span>
                </TableCell>
              </TableRow>
            </template>
          </TableBody>
        </Table>
      </div>
      <!-- 这一段不交给格式化：行内 span 与紧随其后的文本之间不能有空白（与原版文本逐字一致），自动折行会拆开闭合标签并与 vue/html-closing-bracket-newline 互相改写。 -->
      <!-- prettier-ignore -->
      <p class="text-xs text-muted-foreground">core 技能：<span v-if="coreSkillStatus === 'ok'" class="text-emerald-600 dark:text-emerald-400">成功{{ coreSkillAssignedText }}</span><span v-else-if="coreSkillStatus === 'skipped'">跳过</span><span v-else class="text-amber-600 dark:text-amber-400">部分失败</span>{{ coreSkillDetailText }}</p>
    </div>

    <AlertDialog
      :open="!!props.core.soulConflicts"
      @update:open="onConflictOpenChange"
    >
      <AlertDialogContent
        class="max-h-[80vh] max-w-[95vw] overflow-y-auto sm:max-w-2xl"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>现有 SOUL 将被覆盖</AlertDialogTitle>
          <AlertDialogDescription>
            以下 Worker 已有内容不同的
            SOUL。确认后将整体覆盖（覆盖前会留底，可在结果里回滚）。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div class="space-y-1 text-xs">
          <div
            v-for="target in props.core.soulConflicts || []"
            :key="target.worker"
            class="rounded-md border p-2"
          >
            <p class="flex flex-wrap items-center gap-2">
              <span class="font-mono">{{ target.worker }}</span>
              <Badge variant="outline" class="text-xs">
                {{ target.role_id }}
              </Badge>
              <span class="text-muted-foreground">
                现有来源：{{
                  target.prev_provenance?.millforge
                    ? `千锻 ${String(target.prev_provenance.build || target.prev_provenance.instance_fp || '').slice(0, 10)}`
                    : '手工/未知'
                }}
              </span>
              <span class="text-muted-foreground">
                长度 {{ target.prev_len ?? '—' }}
              </span>
            </p>
            <p class="truncate font-mono text-xs text-muted-foreground">
              {{ target.prev_head || '—' }}
            </p>
          </div>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel @click="props.core.cancelSoulOverwrite()">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            class="bg-destructive text-white hover:bg-destructive/90"
            @click="void props.core.confirmSoulOverwrite()"
          >
            覆盖并注入
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
