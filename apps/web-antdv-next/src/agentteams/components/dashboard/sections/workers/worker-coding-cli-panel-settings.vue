<script setup lang="ts">
import type { CodingCliId, SettingsObject } from '@/lib/coding-cli-presets';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

import {
  CLI_LABEL,
  collectRedacted,
  previewJson,
} from './worker-coding-cli-panel';

const props = defineProps<{
  busy: boolean;
  cli: CodingCliId;
  jsonPatch: string;
  modelAliases: readonly string[];
  modelName: string;
  readOnly: boolean;
  secrets: Record<string, string>;
  settings: SettingsObject;
  voiceModel: string;
}>();

const emit = defineEmits<{
  save: [];
  secret: [key: string, value: string];
  'update:jsonPatch': [value: string];
  'update:modelName': [value: string];
  'update:voiceModel': [value: string];
}>();

const PATCH_PLACEHOLDER = '{"mcp":{"enabled":true}}';

const redacted = computed(() =>
  collectRedacted(props.settings).map((field) => ({
    hasValue: field.has_value,
    key: field.path.join('.'),
  })),
);
</script>

<template>
  <div class="space-y-1.5 rounded-md border border-border/60 p-2">
    <p class="text-xs text-muted-foreground">
      {{ CLI_LABEL[props.cli] }} settings
    </p>
    <label class="block text-xs text-muted-foreground">
      模型名
      <Combobox
        :value="props.modelName"
        :options="props.modelAliases"
        placeholder="选择或输入模型别名"
        aria-label="模型名"
        class="mt-0.5"
        :disabled="props.readOnly"
        @update:value="emit('update:modelName', $event)"
      />
    </label>
    <div
      v-if="props.cli === 'qwen-code'"
      class="min-w-0 space-y-1 rounded-md border border-border/60 bg-muted/20 p-2"
    >
      <p class="text-xs font-medium">语音（Voice）</p>
      <p class="text-xs text-muted-foreground">
        QwenCode 语音/转写模型（写入顶层 voiceModel）；留空=使用 CLI
        默认，从未设置过则不写盘。
      </p>
      <label class="block min-w-0 text-xs text-muted-foreground">
        语音模型 / Voice model
        <Input
          :value="props.voiceModel"
          class="mt-0.5 h-11 w-full min-w-0 text-sm"
          placeholder="留空使用 CLI 默认"
          aria-label="语音模型"
          :disabled="props.readOnly"
          @update:value="emit('update:voiceModel', $event)"
        />
      </label>
    </div>
    <label
      v-for="field in redacted"
      :key="field.key"
      class="block text-xs text-muted-foreground"
    >
      {{ field.key }}{{ field.hasValue ? '（已保存，留空保留）' : '' }}
      <Input
        type="password"
        :value="props.secrets[field.key] ?? ''"
        class="mt-0.5 h-7 text-xs"
        :placeholder="field.hasValue ? '已保存' : ''"
        :disabled="props.readOnly"
        @update:value="emit('secret', field.key, $event)"
      />
    </label>
    <p class="text-xs text-muted-foreground">当前配置（只读）</p>
    <pre
      class="max-h-40 overflow-auto rounded bg-muted/40 p-2 font-mono text-xs"
      aria-label="当前配置只读预览"
      v-text="previewJson(props.settings)"
    ></pre>
    <label class="block text-xs text-muted-foreground">
      可选 JSON 补丁（同键以补丁为准）
      <Textarea
        :value="props.jsonPatch"
        class="mt-0.5 min-h-16 font-mono text-xs"
        :placeholder="PATCH_PLACEHOLDER"
        :disabled="props.readOnly"
        @update:value="emit('update:jsonPatch', $event)"
      />
    </label>
    <Button
      size="sm"
      class="h-7 text-xs"
      :disabled="props.busy || props.readOnly"
      @click="emit('save')"
    >
      保存配置
    </Button>
  </div>
</template>
