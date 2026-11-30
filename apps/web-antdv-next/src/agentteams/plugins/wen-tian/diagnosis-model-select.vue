<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useModelSelection } from '@/hooks/use-model-selection';

// ────────────────────────────────────────────
// Diagnosis model selector
// ────────────────────────────────────────────

const props = defineProps<{
  disabled?: boolean;
  value: string;
}>();

const emit = defineEmits<{
  'update:value': [value: string];
}>();

const DEFAULT_MODEL_VALUE = '__server_default__';
const CUSTOM_MODEL_VALUE = '__custom__';

const { options, sessionIssue } = useModelSelection();
// F9②/F10：sessionIssue = Higress 模型数据加载失败（Console 会话失效/不可达）
const configured = computed(() =>
  options.value.filter((o) => o.kind === 'configured'),
);
const builtin = computed(() =>
  options.value.filter((o) => o.kind === 'builtin'),
);
const customMode = ref(false);

const known = computed(() =>
  options.value.some((o) => o.alias === props.value),
);

// Leave custom mode once the external value resolves to a selectable alias.
watchEffect(() => {
  if (customMode.value && props.value && known.value) {
    customMode.value = false;
  }
});

const customActive = computed(
  () => customMode.value || (props.value !== '' && !known.value),
);
const selectedOption = computed(() =>
  options.value.find((o) => o.alias === props.value),
);

function backToList(): void {
  customMode.value = false;
  emit('update:value', '');
}

function handleSelect(next: string): void {
  if (next === CUSTOM_MODEL_VALUE) {
    customMode.value = true;
    emit('update:value', '');
  } else if (next === DEFAULT_MODEL_VALUE) {
    emit('update:value', '');
  } else {
    emit('update:value', next);
  }
}
</script>

<template>
  <div v-if="customActive" class="space-y-1.5">
    <div class="flex gap-2">
      <Input
        class="flex-1"
        :value="props.value"
        placeholder="自定义模型别名，经 AI 网关路由"
        :disabled="props.disabled"
        aria-label="诊断模型别名"
        @update:value="(next: string) => emit('update:value', next)"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="shrink-0"
        :disabled="props.disabled"
        @click="backToList"
      >
        从列表选择
      </Button>
    </div>
    <p
      v-if="sessionIssue"
      class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
    >
      模型别名组暂不可用：{{
        sessionIssue
      }}。默认模型与自定义输入仍可使用；以管理员凭据重新登录（Higress Console
      轨）后重试即可恢复。
    </p>
  </div>
  <div v-else class="space-y-1.5">
    <Select
      :value="props.value === '' ? DEFAULT_MODEL_VALUE : props.value"
      :disabled="props.disabled"
      @update:value="handleSelect"
    >
      <SelectTrigger class="w-full" aria-label="诊断模型">
        <SelectValue />
      </SelectTrigger>
      <SelectContent class="max-w-[min(100vw-2rem,28rem)]">
        <SelectItem :value="DEFAULT_MODEL_VALUE">
          <span class="flex flex-col">
            <span class="font-medium">默认模型</span>
            <span class="text-xs text-muted-foreground">
              服务器配置（AGENTTEAMS_DEFAULT_MODEL），经 AI 网关调用
            </span>
          </span>
        </SelectItem>
        <SelectGroup v-if="configured.length > 0">
          <SelectLabel>已配置的服务商模型</SelectLabel>
          <SelectItem
            v-for="option in configured"
            :key="option.alias"
            :value="option.alias"
          >
            <span class="flex flex-col">
              <span class="font-mono">{{ option.alias }}</span>
              <span class="text-xs text-muted-foreground">
                {{
                  option.binding
                    ? `${option.binding.routeName} → ${option.binding.providerName} / ${option.binding.targetModel}`
                    : ''
                }}
              </span>
            </span>
          </SelectItem>
        </SelectGroup>
        <SelectGroup v-if="builtin.length > 0">
          <SelectLabel>内置别名（需配置路由）</SelectLabel>
          <SelectItem
            v-for="option in builtin"
            :key="option.alias"
            :value="option.alias"
          >
            <span class="flex items-center gap-1.5">
              <span class="font-mono">{{ option.alias }}</span>
              <Badge variant="secondary" class="text-xs">内置</Badge>
            </span>
          </SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectItem :value="CUSTOM_MODEL_VALUE">
          <span class="flex items-center gap-1.5 text-muted-foreground">
            自定义别名…
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
    <p v-if="props.value === ''" class="text-xs text-muted-foreground">
      使用服务器端默认模型执行诊断；可在「模型管理」添加服务商模型后在此选择。
    </p>
    <p
      v-else-if="
        selectedOption?.kind === 'configured' && selectedOption.binding
      "
      class="text-xs text-muted-foreground"
    >
      经路由 {{ selectedOption.binding.routeName }} 转发至
      {{ selectedOption.binding.providerName }} /
      {{ selectedOption.binding.targetModel }}
    </p>
    <p
      v-else-if="selectedOption?.kind === 'builtin'"
      class="text-xs text-amber-600/80"
    >
      内置模型别名，需先在「模型管理」为其配置路由映射，否则调用可能失败。
    </p>
    <p
      v-if="sessionIssue"
      class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
    >
      模型别名组暂不可用：{{
        sessionIssue
      }}。默认模型与自定义输入仍可使用；以管理员凭据重新登录（Higress Console
      轨）后重试即可恢复。
    </p>
  </div>
</template>
