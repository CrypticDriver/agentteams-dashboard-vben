<script setup lang="ts">
import type {
  WorkerLoopCustomMode,
  WorkerLoopModeInfo,
} from '@/lib/qwenpaw-loops';

import type { Banner } from './qwenpaw-runtime-config-panel';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Plus, Trash2 } from '@lucide/vue';

import BannerLine from './qwenpaw-runtime-config-panel-banner.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  busyId: string;
  creating: boolean;
  customs: null | WorkerLoopCustomMode[];
  loopMessage: Banner | null;
  loops: null | WorkerLoopModeInfo[];
  loopsError: string;
  loopsLoading: boolean;
  newJson: string;
  rawCreateOpen: boolean;
}>();

const emit = defineEmits<{
  createJson: [];
  refresh: [];
  remove: [mode: WorkerLoopCustomMode];
  toggle: [mode: WorkerLoopCustomMode, enabled: boolean];
  toggleRaw: [];
  'update:newJson': [value: string];
}>();

function gateCount(mode: WorkerLoopCustomMode): number {
  return Array.isArray(mode.gates) ? mode.gates.length : 0;
}

function enabledGateCount(mode: WorkerLoopCustomMode): number {
  return Array.isArray(mode.gates)
    ? mode.gates.filter((gate) => gate.enabled).length
    : 0;
}
</script>

<template>
  <SectionCard title="Loop 模式">
    <div class="mb-1.5 flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant="link"
        class="h-auto p-0 text-xs"
        :disabled="props.loopsLoading"
        @click="emit('refresh')"
      >
        {{ props.loopsLoading ? '刷新中…' : '刷新' }}
      </Button>
      <div class="flex-1"></div>
      <Button
        size="sm"
        variant="outline"
        class="h-9 text-xs"
        @click="emit('toggleRaw')"
      >
        <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        粘贴 JSON 新建
      </Button>
    </div>
    <BannerLine v-if="props.loopMessage" :entry="props.loopMessage" />
    <BannerLine
      v-if="props.loopsError"
      :entry="{ kind: 'info', text: `loop 模式不可用：${props.loopsError}` }"
    />
    <template v-else>
      <div v-if="props.loops" class="mb-2">
        <p class="mb-1 text-xs text-muted-foreground">模式目录</p>
        <div class="flex flex-wrap gap-1">
          <Badge
            v-for="mode in props.loops"
            :key="mode.id"
            variant="secondary"
            class="text-xs"
          >
            {{ mode.name
            }}{{ mode.slash_command ? ` /${mode.slash_command}` : '' }}
          </Badge>
        </div>
      </div>
      <p class="mb-1 text-xs text-muted-foreground">自定义 Loop</p>
      <p
        v-if="props.customs && props.customs.length === 0"
        class="text-xs text-muted-foreground"
      >
        该 Worker 暂无自定义 loop
      </p>
      <div
        v-for="mode in props.customs ?? []"
        :key="mode.id"
        class="flex flex-wrap items-center gap-2 border-b border-border/40 py-1.5 text-xs last:border-0"
      >
        <Switch
          :aria-label="`启用自定义 Loop ${mode.id}`"
          :checked="mode.enabled === true"
          :disabled="props.busyId === mode.id"
          @update:checked="emit('toggle', mode, $event)"
        />
        <span class="font-mono font-medium">{{ mode.id }}</span>
        <span class="text-muted-foreground">{{ mode.name }}</span>
        <Badge variant="outline" class="text-xs">
          /{{ mode.slash_command }}
        </Badge>
        <span class="text-xs text-muted-foreground">
          门禁 {{ gateCount(mode) }} 个（启用 {{ enabledGateCount(mode) }}）
        </span>
        <div class="flex-1"></div>
        <Button
          size="sm"
          variant="ghost"
          class="h-8 px-2 text-xs text-red-600"
          :aria-label="`删除自定义 Loop ${mode.id}`"
          :disabled="props.busyId === mode.id"
          @click="emit('remove', mode)"
        >
          <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      <div v-if="props.rawCreateOpen" class="mt-2">
        <Textarea
          aria-label="自定义 Loop JSON"
          :rows="8"
          class="min-h-32 w-full font-mono text-xs"
          placeholder="新自定义 loop 完整 JSON（字段：id / name / slash_command / enabled / gates）"
          :value="props.newJson"
          @update:value="emit('update:newJson', $event)"
        />
        <p class="mt-1 text-xs text-muted-foreground">
          id 与 slash_command 须小写字母/数字/_/-；重名或 slash 冲突
          409，管道校验失败 422。
        </p>
        <Button
          size="sm"
          class="mt-1 h-9 text-xs"
          :disabled="props.creating"
          @click="emit('createJson')"
        >
          创建
        </Button>
      </div>
    </template>
  </SectionCard>
</template>
