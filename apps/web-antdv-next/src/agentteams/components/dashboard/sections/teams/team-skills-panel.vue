<script setup lang="ts">
import type { SelectedMcpServer } from '@/components/dashboard/sections/mcps/mcp-selector';
import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { SkillEntry } from '@/lib/skill-center-types';

// 团队技能分区（团队设置抽屉 B4）：目录搜索/上传/自定义/下载 + 成员分配
// 矩阵 + MCP 卡。全部复用 dashboard 既有资产（useSkills / SkillUploadDialog /
// SkillEditDialog / McpSelector / PUT /workers）：
//   · 分配矩阵 = worker × skill 勾选，保存写 PUT /workers {skills}（整字段
//     替换），按行独立提交；
//   · MCP 卡 = 成员行显示 mcpServers，编辑走统一 McpSelector，保存写
//     PUT /workers {mcpServers}；
//   · 两者都独立于抽屉「保存」按钮（与插件 CrdCfgModal 的团队技能节一致）。
//
// 接口（对原版）：`onChanged` → `@changed`。
import type { SkillMatrix } from './team-drawer-logic';

import { computed, ref } from 'vue';

import McpSelector from '@/components/dashboard/sections/mcps/mcp-selector.vue';
import SkillDetailDialog from '@/components/dashboard/sections/skills/skill-detail-dialog.vue';
import SkillEditDialog from '@/components/dashboard/sections/skills/skill-edit-dialog.vue';
import SkillUploadDialog from '@/components/dashboard/sections/skills/skill-upload-dialog.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { useSkills } from '@/hooks/use-skill-center';
import { agentteamsApi } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import {
  Check,
  Download,
  Info,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Wifi,
  Wrench,
} from '@lucide/vue';

import {
  diffSkillAssignments,
  skillBaseline,
  skillColumns,
  skillValuesFor,
} from './team-drawer-logic';

const props = defineProps<{
  team: TeamResponse;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  changed: [];
}>();

type SkillSource = 'all' | 'builtin' | 'custom' | 'nacos';

const PAGE_SIZE = 6;

function memberWorkers(
  team: TeamResponse,
  workers: WorkerResponse[],
): WorkerResponse[] {
  const byName = new Map(workers.map((worker) => [worker.name, worker]));
  return (team.workerNames ?? [])
    .map((name) => byName.get(name))
    .filter((worker): worker is WorkerResponse => worker !== undefined);
}

const {
  data: catalogData,
  isFetching,
  refetch,
} = useSkills(undefined, null, 1, 10_000);
const catalog = computed(() => catalogData.value ?? { skills: [], total: 0 });
const updateWorker = useUpdateWorker();

const search = ref('');
const source = ref<SkillSource>('all');
const page = ref(1);
const uploadOpen = ref(false);
const editSkill = ref<null | SkillEntry>(null);
const detailSkill = ref<null | SkillEntry>(null);
const matrix = ref<SkillMatrix>({});
const savingSkills = ref(false);
const skillError = ref<null | string>(null);
const mcpTarget = ref<null | WorkerResponse>(null);
const mcpDraft = ref<SelectedMcpServer[]>([]);
const savingMcp = ref(false);

const members = computed(() => memberWorkers(props.team, props.workers));
const baseline = computed(() => skillBaseline(members.value));
const columns = computed(() =>
  skillColumns(
    catalog.value.skills.map((skill) => skill.name),
    matrix.value,
    baseline.value,
  ),
);
const changed = computed(() =>
  diffSkillAssignments(baseline.value, matrix.value),
);

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return catalog.value.skills.filter((skill) => {
    if (source.value !== 'all' && skill.source !== source.value) return false;
    if (!q) return true;
    return (
      skill.name.toLowerCase().includes(q) ||
      (skill.description || '').toLowerCase().includes(q)
    );
  });
});
const totalPages = computed(() =>
  Math.max(1, Math.ceil(filtered.value.length / PAGE_SIZE)),
);
const safePage = computed(() => Math.min(page.value, totalPages.value));
const pageSkills = computed(() =>
  filtered.value.slice(
    (safePage.value - 1) * PAGE_SIZE,
    safePage.value * PAGE_SIZE,
  ),
);

function sourceLabel(skill: SkillEntry): string {
  if (skill.source === 'custom') return '自定义';
  return skill.source === 'nacos' ? 'Nacos' : '内置';
}

function handleSearch(value: string) {
  search.value = value;
  page.value = 1;
}

function handleSource(value: string) {
  source.value = value as SkillSource;
  page.value = 1;
}

function isAssigned(workerName: string, skillName: string): boolean {
  return skillValuesFor(matrix.value, baseline.value, workerName).includes(
    skillName,
  );
}

function toggleSkill(workerName: string, skillName: string) {
  skillError.value = null;
  const current = skillValuesFor(matrix.value, baseline.value, workerName);
  const next = current.includes(skillName)
    ? current.filter((name) => name !== skillName)
    : [...current, skillName];
  matrix.value = { ...matrix.value, [workerName]: next };
}

async function handleSaveSkills() {
  if (changed.value.length === 0 || savingSkills.value) return;
  savingSkills.value = true;
  skillError.value = null;
  // 与原版闭包一致：本次保存用点击时刻的改动清单。
  const changes = changed.value;
  try {
    for (const change of changes) {
      await updateWorker.mutateAsync({
        name: change.name,
        data: { skills: change.skills },
      });
    }
    matrix.value = {};
    emit('changed');
  } catch (error) {
    skillError.value = formatErrorMessage(error);
  } finally {
    savingSkills.value = false;
  }
}

function openMcp(worker: WorkerResponse) {
  mcpTarget.value = worker;
  mcpDraft.value = [...(worker.mcpServers ?? [])];
}

async function handleSaveMcp() {
  const target = mcpTarget.value;
  if (!target || savingMcp.value) return;
  savingMcp.value = true;
  try {
    await updateWorker.mutateAsync({
      name: target.name,
      data: { mcpServers: mcpDraft.value },
    });
    mcpTarget.value = null;
    emit('changed');
  } catch (error) {
    toast.error(formatErrorMessage(error));
  } finally {
    savingMcp.value = false;
  }
}

async function handleDownload(skill: SkillEntry) {
  try {
    const file =
      skill.source === 'nacos'
        ? await agentteamsApi.downloadNacosSkill(skill.name)
        : await agentteamsApi.downloadSkill(skill.name);
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    toast.error(formatErrorMessage(error));
  }
}

function handleUploadSuccess() {
  uploadOpen.value = false;
  void refetch();
}

function handleEditSuccess() {
  editSkill.value = null;
  void refetch();
}

function handleEditOpenChange(open: boolean) {
  if (!open) editSkill.value = null;
}

function handleDetailOpenChange(open: boolean) {
  if (!open) detailSkill.value = null;
}

function handleMcpOpenChange(open: boolean) {
  if (!open) mcpTarget.value = null;
}
</script>

<template>
  <div class="space-y-4">
    <!-- 技能目录：搜索 / 来源过滤 / 上传 / 下载 / 自定义编辑 -->
    <div class="space-y-2">
      <div class="flex flex-wrap items-center gap-2">
        <div class="relative min-w-0 flex-1">
          <Search
            class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            class="min-h-11 pl-8 text-xs sm:min-h-9"
            placeholder="搜索技能…"
            :value="search"
            @update:value="handleSearch"
          />
        </div>
        <Select :value="source" @update:value="handleSource">
          <SelectTrigger
            class="min-h-11 w-28 text-xs sm:min-h-9"
            aria-label="技能来源"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部</SelectItem>
            <SelectItem value="custom">自定义</SelectItem>
            <SelectItem value="nacos">Nacos</SelectItem>
            <SelectItem value="builtin">内置</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          class="min-h-11 text-xs sm:min-h-9"
          :disabled="isFetching"
          aria-label="刷新技能目录"
          @click="refetch()"
        >
          <RefreshCw
            :class="`size-3.5 ${isFetching ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
        </Button>
        <Button
          size="sm"
          class="min-h-11 text-xs sm:min-h-9"
          @click="uploadOpen = true"
        >
          <Plus class="size-3.5" aria-hidden="true" />
          上传技能
        </Button>
      </div>

      <div class="divide-y rounded-md border">
        <p
          v-if="pageSkills.length === 0"
          class="p-3 text-xs text-muted-foreground"
        >
          {{
            catalog.skills.length === 0
              ? '技能目录为空——可上传技能包。'
              : '没有匹配的技能。'
          }}
        </p>
        <template v-else>
          <div
            v-for="skill in pageSkills"
            :key="skill.name"
            class="flex min-w-0 items-center gap-2 p-2"
          >
            <span
              class="min-w-0 flex-1 truncate font-mono text-xs"
              :title="skill.name"
            >
              {{ skill.name }}
            </span>
            <Badge variant="secondary" class="shrink-0 text-xs">
              {{ sourceLabel(skill) }}
            </Badge>
            <Button
              variant="ghost"
              size="icon"
              class="size-11 shrink-0 sm:size-9"
              :aria-label="`下载 ${skill.name}`"
              @click="handleDownload(skill)"
            >
              <Download class="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              v-if="skill.source === 'custom'"
              variant="ghost"
              size="icon"
              class="size-11 shrink-0 sm:size-9"
              :aria-label="`编辑 ${skill.name}`"
              @click="editSkill = skill"
            >
              <Pencil class="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              class="size-11 shrink-0 sm:size-9"
              :aria-label="`查看 ${skill.name}`"
              @click="detailSkill = skill"
            >
              <Info class="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </template>
      </div>
      <div
        v-if="filtered.length > PAGE_SIZE"
        class="flex items-center justify-between text-xs text-muted-foreground"
      >
        <span>
          共 {{ filtered.length }} 条，第 {{ safePage }}/{{ totalPages }} 页
        </span>
        <div class="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            class="min-h-11 text-xs sm:min-h-9"
            :disabled="safePage <= 1"
            @click="page = safePage - 1"
          >
            上一页
          </Button>
          <Button
            variant="outline"
            size="sm"
            class="min-h-11 text-xs sm:min-h-9"
            :disabled="safePage >= totalPages"
            @click="page = safePage + 1"
          >
            下一页
          </Button>
        </div>
      </div>
    </div>

    <!-- 分配矩阵 -->
    <div class="space-y-2">
      <p class="text-xs font-semibold text-muted-foreground">
        成员分配矩阵（勾选 = 分配给该成员；保存独立于团队保存）
      </p>
      <p v-if="members.length === 0" class="text-xs text-muted-foreground">
        团队暂无可用成员。
      </p>
      <p v-else-if="columns.length === 0" class="text-xs text-muted-foreground">
        技能目录为空，先上传技能。
      </p>
      <div
        v-else
        class="min-w-0 overflow-hidden rounded-md border"
        data-testid="skill-matrix"
      >
        <div class="max-h-64 overflow-auto">
          <table class="w-full text-xs">
            <thead>
              <tr class="bg-muted/50">
                <th
                  class="sticky left-0 z-10 bg-muted/50 p-2 text-left font-medium"
                >
                  成员
                </th>
                <th
                  v-for="skill in columns"
                  :key="skill"
                  class="p-2 text-center font-medium"
                  :title="skill"
                >
                  <span class="block max-w-[72px] truncate font-mono">
                    {{ skill }}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="worker in members" :key="worker.name" class="border-t">
                <td
                  class="sticky left-0 z-10 max-w-[96px] truncate bg-background p-2 font-mono"
                >
                  {{ worker.name }}
                </td>
                <td
                  v-for="skill in columns"
                  :key="skill"
                  class="p-0 text-center"
                >
                  <label class="flex size-11 items-center justify-center">
                    <input
                      type="checkbox"
                      class="accent-primary size-4"
                      :aria-label="`${worker.name} ${skill}`"
                      :checked="isAssigned(worker.name, skill)"
                      @change="toggleSkill(worker.name, skill)"
                    />
                  </label>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <p v-if="skillError" role="alert" class="text-xs text-destructive">
        {{ skillError }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          class="min-h-11 sm:min-h-9"
          data-testid="skills-save"
          :disabled="changed.length === 0 || savingSkills"
          @click="handleSaveSkills()"
        >
          <Loader2
            v-if="savingSkills"
            class="size-3.5 animate-spin"
            aria-hidden="true"
          />
          <Check v-else class="size-3.5" aria-hidden="true" />
          保存分配
        </Button>
        <span class="text-xs text-muted-foreground">
          {{
            changed.length > 0
              ? `${changed.length} 个成员待保存`
              : '保存 = 按勾选全集覆盖 spec.skills'
          }}
        </span>
      </div>
    </div>

    <!-- MCP 卡 -->
    <div class="space-y-2">
      <p
        class="flex items-center gap-1 text-xs font-semibold text-muted-foreground"
      >
        <Wrench class="size-3.5" aria-hidden="true" />
        成员 MCP（保存独立于团队保存）
      </p>
      <div class="space-y-1.5">
        <div
          v-for="worker in members"
          :key="worker.name"
          class="flex min-w-0 flex-wrap items-center gap-1.5 rounded-lg border p-2"
        >
          <span class="min-w-0 flex-1 truncate font-mono text-xs">
            {{ worker.name }}
          </span>
          <span
            v-if="(worker.mcpServers ?? []).length === 0"
            class="text-xs text-muted-foreground"
          >
            未分配 MCP
          </span>
          <template v-else>
            <Badge
              v-for="server in worker.mcpServers ?? []"
              :key="server.name"
              variant="secondary"
              class="shrink-0 gap-1 text-xs"
            >
              <Wifi class="size-3" aria-hidden="true" />
              {{ server.name }}
            </Badge>
          </template>
          <Button
            variant="outline"
            size="sm"
            class="min-h-11 shrink-0 text-xs sm:min-h-9"
            :aria-label="`编辑 ${worker.name} MCP`"
            @click="openMcp(worker)"
          >
            编辑 MCP
          </Button>
        </div>
      </div>
    </div>

    <SkillUploadDialog
      :open="uploadOpen"
      @update:open="uploadOpen = $event"
      @success="handleUploadSuccess"
    />
    <SkillEditDialog
      :key="editSkill?.name ?? 'none'"
      :skill="editSkill"
      :open="!!editSkill"
      @update:open="handleEditOpenChange"
      @success="handleEditSuccess"
    />
    <SkillDetailDialog
      :skill="detailSkill"
      :open="!!detailSkill"
      @update:open="handleDetailOpenChange"
    />

    <Dialog :open="!!mcpTarget" @update:open="handleMcpOpenChange">
      <DialogContent class="max-w-[95vw] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>编辑 MCP - {{ mcpTarget?.name }}</DialogTitle>
          <DialogDescription>
            仅分配已登记的 MCP 地址；保存写 Worker 的
            spec.mcpServers（全量替换）。
          </DialogDescription>
        </DialogHeader>
        <McpSelector :value="mcpDraft" @update:value="mcpDraft = $event" />
        <DialogFooter>
          <Button
            variant="outline"
            class="min-h-11 sm:min-h-9"
            @click="mcpTarget = null"
          >
            取消
          </Button>
          <Button
            class="min-h-11 sm:min-h-9"
            data-testid="mcp-save"
            :disabled="savingMcp"
            @click="handleSaveMcp()"
          >
            {{ savingMcp ? '保存中…' : '保存 MCP' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
