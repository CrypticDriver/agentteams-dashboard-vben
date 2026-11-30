<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  LOOP_GATE_DEFS,
  LOOP_TEMPLATE_LABELS,
  LOOP_TEMPLATES,
} from '@/lib/qwenpaw-loops';
import { Loader2, Plus } from '@lucide/vue';

import SectionCard from './qwenpaw-runtime-config-panel-section-card.vue';

const props = defineProps<{
  command: string;
  createOpen: boolean;
  creating: boolean;
  description: string;
  name: string;
  template: string;
  templateGates: Record<string, boolean>;
}>();

const emit = defineEmits<{
  create: [];
  gate: [gate: string, checked: boolean];
  pick: [id: string];
  toggleCreate: [];
  'update:command': [value: string];
  'update:description': [value: string];
  'update:name': [value: string];
}>();

const templateEntries = Object.entries(LOOP_TEMPLATE_LABELS);
const gateList = computed(() => LOOP_TEMPLATES[props.template] ?? []);

function onGate(gate: string, event: Event) {
  emit('gate', gate, (event.target as HTMLInputElement).checked);
}
</script>

<template>
  <SectionCard title="Loop 模板">
    <p class="mb-2 text-xs text-muted-foreground">
      选择内置模板，或添加自己的（按模板生成自定义模式）。模板设计：QwenPaw
      上游。
    </p>
    <div class="mb-2 flex flex-wrap gap-1.5">
      <button
        v-for="[id, label] in templateEntries"
        :key="id"
        type="button"
        :aria-label="`模板 ${label}`"
        :class="`rounded-md border px-2 py-1 text-xs ${
          props.template === id
            ? 'border-amber-500 text-amber-700 dark:text-amber-400'
            : ''
        }`"
        @click="emit('pick', id)"
      >
        {{ label }} <span class="opacity-60">{{ id }}</span>
      </button>
    </div>
    <p v-if="gateList.length === 0" class="text-xs text-muted-foreground">
      空管道——创建后再逐个添加 gate（高级 JSON）。
    </p>
    <div v-else class="flex flex-wrap gap-2">
      <label
        v-for="gate in gateList"
        :key="gate"
        class="flex items-center gap-1 text-xs"
      >
        <input
          type="checkbox"
          :checked="props.templateGates[gate] !== false"
          @change="onGate(gate, $event)"
        />
        {{ LOOP_GATE_DEFS[gate].title }}
        <span class="opacity-60">{{ gate }}</span>
      </label>
    </div>
    <Button
      size="sm"
      variant="outline"
      class="mt-2 h-9 text-xs"
      @click="emit('toggleCreate')"
    >
      <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
      按模板创建自定义模式
    </Button>
    <div
      v-if="props.createOpen"
      class="mt-2 space-y-2 rounded-md border border-dashed p-2"
    >
      <Input
        aria-label="自定义 Loop 模式名"
        class="h-9 text-sm"
        placeholder="my-mode"
        :value="props.name"
        @update:value="emit('update:name', $event)"
      />
      <Input
        aria-label="自定义 Loop slash 命令"
        class="h-9 text-sm"
        :placeholder="props.name.trim() || 'custom-mode'"
        :value="props.command"
        @update:value="emit('update:command', $event)"
      />
      <Input
        aria-label="自定义 Loop 描述"
        class="h-9 text-sm"
        placeholder="自定义 gate 管道（模板创建）"
        :value="props.description"
        @update:value="emit('update:description', $event)"
      />
      <Button
        size="sm"
        class="h-9 text-xs"
        :disabled="props.creating"
        @click="emit('create')"
      >
        <Loader2
          v-if="props.creating"
          class="mr-1 h-3.5 w-3.5 animate-spin"
          aria-hidden="true"
        />
        创建
      </Button>
    </div>
  </SectionCard>
</template>
