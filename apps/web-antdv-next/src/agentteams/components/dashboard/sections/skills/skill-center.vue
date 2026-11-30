<script setup lang="ts">
import type { SkillEntry } from '@/lib/skill-center-types';

import { computed, ref } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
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
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useDeleteSkill, useSkills } from '@/hooks/use-skill-center';
import {
  AlertCircle,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from '@lucide/vue';

import NacosConfigDialog from './nacos-config-dialog.vue';
import SkillDetailDialog from './skill-detail-dialog.vue';
import SkillDistributeToWorkerDialog from './skill-distribute-to-worker-dialog.vue';
import SkillEditDialog from './skill-edit-dialog.vue';
import SkillUploadDialog from './skill-upload-dialog.vue';

const props = withDefaults(
  defineProps<{
    mcpServers?: { name: string; transport: string; url: string }[];
  }>(),
  { mcpServers: () => [] },
);

const emit = defineEmits<{ refresh: [] }>();

const search = ref('');
const sourceFilter = ref<'all' | 'builtin' | 'custom' | 'nacos'>('all');
const uploadOpen = ref(false);
const nacosConfigOpen = ref(false);
const editingSkill = ref<null | SkillEntry>(null);
const deleteTarget = ref<null | SkillEntry>(null);
const detailSkill = ref<null | SkillEntry>(null);
const distributeSkill = ref<null | SkillEntry>(null);
const page = ref(1);
const PAGE_SIZE = 20;

const {
  data: result,
  refetch,
  error,
  isError,
  isRefetching,
} = useSkills(
  () => search.value || undefined,
  () => (sourceFilter.value === 'all' ? null : sourceFilter.value),
  page,
  PAGE_SIZE,
);
const skills = computed(() => result.value?.skills ?? []);
const total = computed(() => result.value?.total ?? 0);
const totalPages = computed(() =>
  Math.max(1, Math.ceil(total.value / PAGE_SIZE)),
);
const { mutateAsync: deleteSkill } = useDeleteSkill();

function handleRefresh() {
  refetch();
  emit('refresh');
}

async function handleDelete() {
  if (!deleteTarget.value) return;
  await deleteSkill(deleteTarget.value.name);
  deleteTarget.value = null;
}

function handleUploadSuccess(skill: SkillEntry) {
  if (skill.source === 'custom') {
    refetch();
  }
  uploadOpen.value = false;
}

const filteredSkills = computed(() => {
  if (sourceFilter.value === 'all') return skills.value;
  return skills.value.filter((s) => s.source === sourceFilter.value);
});

const filteredMcp = computed(() => {
  const q = search.value.toLowerCase();
  if (!q) return props.mcpServers;
  return props.mcpServers.filter(
    (s) => s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q),
  );
});

const nothingAtAll = computed(
  () => skills.value.length === 0 && props.mcpServers.length === 0,
);
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          :disabled="isRefetching"
          @click="handleRefresh"
        >
          <RefreshCw
            :class="`h-4 w-4 mr-1 ${isRefetching ? 'animate-spin' : ''}`"
            aria-hidden="true"
          />
          刷新
        </Button>
        <Button variant="outline" size="sm" @click="nacosConfigOpen = true">
          配置 Nacos
        </Button>
      </div>
      <Button @click="uploadOpen = true">
        <Plus class="h-4 w-4 mr-1" aria-hidden="true" />
        上传技能
      </Button>
    </div>

    <div class="flex items-center gap-2">
      <div class="relative flex-1">
        <Search
          class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          placeholder="搜索技能..."
          :value="search"
          class="pl-9"
          @update:value="
            (value: string) => {
              search = value;
              page = 1;
            }
          "
        />
      </div>
      <select
        :value="sourceFilter"
        class="rounded-md border border-input bg-background px-3 py-2 text-sm"
        @change="
          (event: Event) => {
            sourceFilter = (event.target as HTMLSelectElement).value as
              | 'all'
              | 'builtin'
              | 'custom'
              | 'nacos';
            page = 1;
          }
        "
      >
        <option value="all">全部</option>
        <option value="builtin">内置</option>
        <option value="custom">自定义</option>
        <option value="nacos">Nacos</option>
      </select>
    </div>

    <div
      v-if="isError"
      class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
    >
      <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <p class="font-medium">获取技能列表失败</p>
        <p class="mt-1">
          {{ error?.message ?? '无法连接后端服务，请检查 API 状态' }}
        </p>
      </div>
    </div>

    <Card
      v-if="!isError && filteredSkills.length === 0 && filteredMcp.length === 0"
    >
      <CardContent class="p-0">
        <SectionEmptyState
          :title="nothingAtAll ? '暂无技能' : '没有匹配的技能'"
          :description="
            nothingAtAll
              ? '技能可以从本地包上传，也可以下发给 Worker'
              : undefined
          "
          :action="
            nothingAtAll
              ? { label: '上传技能', onClick: () => (uploadOpen = true) }
              : undefined
          "
        />
      </CardContent>
    </Card>

    <div
      v-if="!isError && (filteredSkills.length > 0 || filteredMcp.length > 0)"
      class="border rounded-md"
    >
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b bg-muted/50">
            <th class="text-left p-3 font-medium">技能名称</th>
            <th class="text-left p-3 font-medium">描述</th>
            <th class="text-left p-3 font-medium">来源</th>
            <th class="text-left p-3 font-medium">文件数</th>
            <th class="text-right p-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="skill in filteredSkills"
            :key="skill.name"
            class="border-b last:border-0 hover:bg-muted/30"
          >
            <td class="p-3 font-mono font-medium">{{ skill.name }}</td>
            <td class="p-3 max-w-xs truncate">{{ skill.description }}</td>
            <td class="p-3">
              <Badge
                v-if="skill.source === 'nacos'"
                variant="outline"
                class="text-xs max-w-[120px] truncate"
                :title="skill.sourceAlias"
              >
                {{ skill.sourceAlias || 'Nacos' }}
              </Badge>
              <Badge
                v-else-if="skill.source === 'builtin'"
                variant="outline"
                class="text-xs"
              >
                内置
              </Badge>
              <Badge v-else variant="secondary" class="text-xs">自定义</Badge>
            </td>
            <td class="p-3">{{ skill.fileCount }}</td>
            <td class="p-3 text-right">
              <div class="flex items-center justify-end gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  class="h-7 w-7 p-0"
                  title="分发到 Worker"
                  @click="distributeSkill = skill"
                >
                  <Send class="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  class="h-7 w-7 p-0"
                  @click="detailSkill = skill"
                >
                  <Info class="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <template v-if="skill.source === 'custom'">
                  <Button
                    variant="ghost"
                    size="sm"
                    class="h-7 w-7 p-0"
                    @click="editingSkill = skill"
                  >
                    <Pencil class="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="h-7 w-7 p-0 text-destructive hover:text-destructive"
                    @click="deleteTarget = skill"
                  >
                    <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </template>
              </div>
            </td>
          </tr>
          <tr
            v-for="mcp in filteredMcp"
            :key="`mcp-${mcp.name}`"
            class="border-b last:border-0 hover:bg-muted/30"
          >
            <td class="p-3 font-mono font-medium">{{ mcp.name }}</td>
            <td
              class="p-3 max-w-xs truncate font-mono text-muted-foreground"
              :title="mcp.url"
            >
              {{ mcp.url }}
            </td>
            <td class="p-3">
              <Badge variant="outline" class="text-xs">MCP</Badge>
            </td>
            <td class="p-3 text-muted-foreground">—</td>
            <td class="p-3 text-right">
              <span class="text-xs text-muted-foreground">
                {{ mcp.transport }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="!isError && total > PAGE_SIZE"
      class="flex items-center justify-between text-sm text-muted-foreground"
    >
      <span>共 {{ total }} 项，第 {{ page }}/{{ totalPages }} 页</span>
      <div class="flex gap-1">
        <Button
          variant="outline"
          size="sm"
          :disabled="page <= 1"
          @click="page = Math.max(1, page - 1)"
        >
          上一页
        </Button>
        <Button
          variant="outline"
          size="sm"
          :disabled="page >= totalPages"
          @click="page = page + 1"
        >
          下一页
        </Button>
      </div>
    </div>

    <SkillUploadDialog
      v-model:open="uploadOpen"
      @success="handleUploadSuccess"
    />

    <NacosConfigDialog v-model:open="nacosConfigOpen" />

    <SkillEditDialog
      :key="editingSkill?.name ?? 'closed'"
      :skill="editingSkill"
      :open="!!editingSkill"
      @update:open="(open: boolean) => !open && (editingSkill = null)"
      @success="handleRefresh"
    />

    <SkillDetailDialog
      :skill="detailSkill"
      :open="!!detailSkill"
      @update:open="(open: boolean) => !open && (detailSkill = null)"
    />

    <SkillDistributeToWorkerDialog
      :skill-name="distributeSkill?.name ?? ''"
      :open="!!distributeSkill"
      @update:open="(open: boolean) => !open && (distributeSkill = null)"
    />

    <AlertDialog
      :open="!!deleteTarget"
      @update:open="(open: boolean) => !open && (deleteTarget = null)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认删除</AlertDialogTitle>
          <AlertDialogDescription>
            确定要删除技能"{{ deleteTarget?.name }}"吗？此操作不可撤销。
            <p v-if="deleteTarget" class="mt-2 text-xs text-muted-foreground">
              注意：已使用此技能的 Worker 可能受影响。
            </p>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            @click="handleDelete"
          >
            删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
