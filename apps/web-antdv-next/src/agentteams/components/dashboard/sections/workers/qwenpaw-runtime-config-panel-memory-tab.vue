<script setup lang="ts">
import type {
  EditMap,
  EditValue,
  Rc,
} from '@/lib/qwenpaw-runtime-config-model';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

import { asObject, boolOf, valueOf } from './qwenpaw-runtime-config-panel';
import FieldRow from './qwenpaw-runtime-config-panel-field-row.vue';
import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  config: Rc;
  edits: EditMap;
  extraMemoryBackend: null | string;
  memJsonOpen: boolean;
  memoryJson: string;
  noWrite: boolean;
}>();

const emit = defineEmits<{
  edit: [key: string, value: EditValue];
  toggleJson: [];
}>();

const reme = computed(() => asObject(props.config.reme_light_memory_config));
</script>

<template>
  <SectionCard>
    <FieldRow label="记忆后端" hint="memory_manager_backend">
      <Select
        :value="
          valueOf(
            props.edits,
            'memory_manager_backend',
            props.config.memory_manager_backend || 'remelight',
          )
        "
        :disabled="props.noWrite"
        @update:value="emit('edit', 'memory_manager_backend', $event)"
      >
        <SelectTrigger aria-label="长期记忆后端" class="h-9 w-52 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="remelight">remelight（轻量本地）</SelectItem>
          <SelectItem value="adbpg">adbpg（AnalyticDB PG）</SelectItem>
          <SelectItem
            v-if="props.extraMemoryBackend"
            :value="props.extraMemoryBackend"
          >
            {{ props.extraMemoryBackend }}
          </SelectItem>
        </SelectContent>
      </Select>
    </FieldRow>
    <FieldRow label="压缩时摘要" hint="summarize_when_compact">
      <Switch
        aria-label="压缩时摘要"
        :checked="
          boolOf(
            props.edits,
            'reme_summarize_when_compact',
            reme.summarize_when_compact === true,
          )
        "
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'reme_summarize_when_compact', $event)"
      />
    </FieldRow>
    <FieldRow label="收件箱推送" hint="inbox_push_enabled">
      <Switch
        aria-label="收件箱推送"
        :checked="
          boolOf(
            props.edits,
            'reme_inbox_push_enabled',
            reme.inbox_push_enabled === true,
          )
        "
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'reme_inbox_push_enabled', $event)"
      />
    </FieldRow>
    <FieldRow
      label="自动记忆间隔（分钟）"
      hint="auto_memory_interval · 1..1440"
    >
      <Input
        type="number"
        :min="1"
        :max="1440"
        aria-label="自动记忆间隔"
        class="h-9 w-32 font-mono text-sm"
        :disabled="props.noWrite"
        :value="
          valueOf(
            props.edits,
            'reme_auto_memory_interval',
            reme.auto_memory_interval,
          )
        "
        @update:value="emit('edit', 'reme_auto_memory_interval', $event)"
      />
    </FieldRow>
    <FieldRow
      label="Dream 定时任务"
      hint="dream_cron_enabled + dream_cron（cron 表达式）"
    >
      <Switch
        aria-label="启用 Dream 定时任务"
        :checked="
          boolOf(
            props.edits,
            'reme_dream_cron_enabled',
            reme.dream_cron_enabled === true,
          )
        "
        :disabled="props.noWrite"
        @update:checked="emit('edit', 'reme_dream_cron_enabled', $event)"
      />
      <Input
        aria-label="Dream cron 表达式"
        class="h-9 w-40 font-mono text-sm"
        placeholder="0 23 * * *"
        :disabled="props.noWrite"
        :value="valueOf(props.edits, 'reme_dream_cron', reme.dream_cron)"
        @update:value="emit('edit', 'reme_dream_cron', $event)"
      />
    </FieldRow>
    <div class="pt-1">
      <Button
        type="button"
        variant="link"
        size="sm"
        class="h-auto p-0 text-xs"
        @click="emit('toggleJson')"
      >
        {{ props.memJsonOpen ? '隐藏配置 JSON' : '查看配置 JSON' }}
      </Button>
      <pre
        v-if="props.memJsonOpen"
        class="mt-1.5 max-h-44 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-xs break-all whitespace-pre-wrap"
        v-text="props.memoryJson"
      ></pre>
    </div>
  </SectionCard>
</template>
