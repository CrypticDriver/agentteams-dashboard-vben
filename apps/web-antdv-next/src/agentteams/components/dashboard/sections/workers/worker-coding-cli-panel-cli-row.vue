<script setup lang="ts">
import type { CodingCliProbeItem } from '@/lib/coding-cli-presets';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { CLI_LABEL } from './worker-coding-cli-panel';

const props = defineProps<{
  busy: boolean;
  cli: CodingCliProbeItem;
  readOnly: boolean;
  selected: boolean;
}>();

const emit = defineEmits<{
  edit: [];
  install: [];
  select: [];
  uninstall: [];
}>();
</script>

<template>
  <div
    :class="`rounded-md border px-2 py-1.5 ${
      props.selected ? 'border-primary/60' : 'border-border/60'
    }`"
  >
    <div class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        class="font-mono text-xs"
        :aria-label="`选择 ${CLI_LABEL[props.cli.id]}`"
        :aria-pressed="props.selected"
        @click="emit('select')"
      >
        {{ CLI_LABEL[props.cli.id] }}
      </button>
      <Badge variant="secondary" class="h-4 px-1 text-xs">
        {{ props.cli.installed ? props.cli.version || '已安装' : '未安装' }}
      </Badge>
      <Badge
        v-if="props.cli.auth_configured"
        variant="secondary"
        class="h-4 px-1 text-xs"
      >
        鉴权已配置
      </Badge>
      <span
        v-if="props.cli.auth_configured && !props.cli.installed"
        class="text-xs text-amber-700 dark:text-amber-300"
      >
        容器重建后需重新安装；已保存的鉴权可保留
      </span>
      <span class="ml-auto flex items-center gap-1">
        <template v-if="props.cli.installed">
          <Button
            variant="ghost"
            size="sm"
            class="h-6 px-2 text-xs"
            :disabled="props.busy || props.readOnly"
            :aria-label="`编辑 ${CLI_LABEL[props.cli.id]} 配置`"
            @click="emit('edit')"
          >
            编辑配置
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-6 px-2 text-xs"
            :disabled="props.busy || props.readOnly"
            :aria-label="`卸载 ${CLI_LABEL[props.cli.id]}`"
            @click="emit('uninstall')"
          >
            卸载
          </Button>
        </template>
        <Button
          v-else
          variant="ghost"
          size="sm"
          class="h-6 px-2 text-xs"
          :disabled="props.busy || props.readOnly"
          :aria-label="`安装 ${CLI_LABEL[props.cli.id]}`"
          @click="emit('install')"
        >
          安装
        </Button>
      </span>
    </div>
  </div>
</template>
