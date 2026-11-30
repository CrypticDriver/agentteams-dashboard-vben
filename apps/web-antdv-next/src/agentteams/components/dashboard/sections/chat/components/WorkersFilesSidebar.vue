<script setup lang="ts">
import type { FilesPanelProps } from './WorkersFilesSidebar';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import FilesBrowserPanel from '../views/worker-files-panel.vue';

/**
 * 房间文件 body：数据 = Controller 团队共享空间 / Worker 私有空间。
 * （原版具名导出 `FilesPanel`；`onSelectWorker` 是 `selectWorker(worker | null)` 事件。）
 */
defineProps<FilesPanelProps>();

const emit = defineEmits<{ selectWorker: [worker: null | string] }>();
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <p
      class="shrink-0 px-3 pt-2 text-xs font-semibold tracking-wide text-muted-foreground"
    >
      工作目录
    </p>
    <div v-if="team" class="shrink-0 border-b border-border px-3 pb-2 pt-1">
      <p class="text-xs leading-relaxed text-muted-foreground">
        当前任务文件存放在「{{ team.teamName }} 的团队共享空间」(teams/{{
          team.name
        }}/shared/)
      </p>
    </div>
    <div class="shrink-0 border-b border-border p-2">
      <Select
        :value="effectiveSelectedWorker || ''"
        @update:value="(v) => emit('selectWorker', v || null)"
      >
        <SelectTrigger class="h-7 w-full text-xs" aria-label="选择 Worker">
          <SelectValue
            :placeholder="
              workerOptions.length === 0 ? '暂无可用的 Worker' : '选择 Worker'
            "
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="w in workerOptions"
            :key="w.userId"
            :value="w.workerName"
          >
            {{ w.label }}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
    <div v-if="effectiveSelectedWorker" class="min-h-0 flex-1 overflow-hidden">
      <!-- key resets prefix/selection when the target changes -->
      <FilesBrowserPanel
        :key="effectiveSelectedWorker"
        :kind="selectedIsTeamShared ? 'team' : 'worker'"
        :owner-name="
          selectedIsTeamShared ? (team?.name ?? '') : effectiveSelectedWorker
        "
      />
    </div>
    <div v-else class="flex flex-1 items-center justify-center p-4">
      <p class="text-center text-xs text-muted-foreground">
        {{
          workerOptions.length === 0
            ? team
              ? '团队暂无已注册的 Worker'
              : '当前房间没有 AgentTeams Worker 成员'
            : '选择一个目标查看文件'
        }}
      </p>
    </div>
  </div>
</template>
