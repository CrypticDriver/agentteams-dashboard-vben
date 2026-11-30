<script setup lang="ts">
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { computed, ref, watchEffect } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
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
import { describeRouteAuthorization } from '@/lib/model-catalog';
import { Cpu, Pencil, Sparkles } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    options?: ModelSelectionOption[];
    placeholder?: string;
    // F9②/F10：Higress 模型数据加载失败（Console 会话失效/不可达/未配置）时的
    // 显式原因 + 出路——不静默平铺（只显内置组而不说明 = 用户以为 alias 丢了）。
    sessionIssue?: null | string;
    value?: string;
  }>(),
  {
    options: undefined,
    placeholder: '选择模型',
    sessionIssue: undefined,
    value: undefined,
  },
);

const emit = defineEmits<{ 'update:value': [value: string] }>();

const CUSTOM_ALIAS = '__custom_alias__';

const uniqueOptions = computed(() => [
  ...new Map(
    (props.options ?? []).map((option) => [option.alias, option]),
  ).values(),
]);
// 分组对齐插件（可辨认性）：路由可解析的 alias 与需配路由的内置模板分开两组，
// 组内按名称排序（buildModelSelectionOptions 已整体排序，filter 保序）。
const configuredOptions = computed(() =>
  uniqueOptions.value.filter((option) => option.kind === 'configured'),
);
const builtinOptions = computed(() =>
  uniqueOptions.value.filter((option) => option.kind === 'builtin'),
);
const sglangOptions = computed(() =>
  uniqueOptions.value.filter((option) => option.kind === 'sglang'),
);
const known = computed(() =>
  uniqueOptions.value.some((option) => option.alias === props.value),
);
const customMode = ref(false);

// Leave custom mode once the external value resolves to a selectable alias.
watchEffect(() => {
  if (customMode.value && props.value && known.value) {
    customMode.value = false;
  }
});

const selectedOption = computed(() =>
  uniqueOptions.value.find((option) => option.alias === props.value),
);
const selectedRouteAuth = computed(() =>
  describeRouteAuthorization(
    selectedOption.value?.kind === 'configured'
      ? selectedOption.value.routeAuth
      : undefined,
  ),
);
// 只有用户显式点「自定义别名」才进入输入框；未知当前值保持 Select 可见，
// 并在候选顶部补一个“当前值”项（否则 trigger 只显示占位符、候选也看不到）。
const unknownValue = computed(() => Boolean(props.value && !known.value));

function onSelectChange(next: string) {
  if (next === CUSTOM_ALIAS) {
    customMode.value = true;
    emit('update:value', '');
  } else {
    emit('update:value', next);
  }
}

function backToList() {
  customMode.value = false;
  emit('update:value', '');
}
</script>

<template>
  <div v-if="customMode" class="space-y-1.5 min-w-0 w-full">
    <div class="flex gap-2 min-w-0">
      <Input
        class="min-w-0 flex-1"
        :value="props.value ?? ''"
        :placeholder="props.placeholder"
        :disabled="props.disabled"
        aria-label="请求模型别名"
        @update:value="emit('update:value', $event)"
      />
      <InfoTip label="自定义请求模型别名说明">
        自定义请求模型别名，将由通配符路由或服务端绑定校验处理。
      </InfoTip>
      <Button
        v-if="uniqueOptions.length > 0"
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
      v-if="props.sessionIssue"
      class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
    >
      模型别名组暂不可用：{{
        props.sessionIssue
      }}。内置模型与自定义输入仍可使用；以管理员 凭据重新登录（Higress Console
      轨）后重试即可恢复别名组。
    </p>
  </div>

  <div v-else class="space-y-1.5 min-w-0 w-full">
    <Select
      :value="props.value ?? ''"
      :disabled="props.disabled"
      @update:value="onSelectChange"
    >
      <SelectTrigger
        class="w-full min-w-0 overflow-hidden"
        aria-label="请求模型别名"
      >
        <SelectValue :placeholder="props.placeholder" />
      </SelectTrigger>
      <SelectContent
        class="max-h-[min(60vh,320px,var(--radix-select-content-available-height))] max-w-[min(100vw-2rem,28rem)]"
      >
        <SelectGroup v-if="unknownValue && props.value">
          <SelectLabel>当前值（不在候选列表）</SelectLabel>
          <SelectItem :value="props.value" class="min-w-0">
            <span class="block min-w-0 truncate font-mono">{{
              props.value
            }}</span>
            <span class="block min-w-0 truncate text-xs text-muted-foreground">
              仍会按该别名提交；可从下方改选已有模型
            </span>
          </SelectItem>
        </SelectGroup>
        <SelectGroup v-if="configuredOptions.length > 0">
          <SelectLabel>Higress alias（路由可解析）</SelectLabel>
          <SelectItem
            v-for="option in configuredOptions"
            :key="option.alias"
            :value="option.alias"
            class="min-w-0"
          >
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="font-mono truncate">{{ option.alias }}</span>
            </span>
            <span
              v-if="option.kind === 'configured' && option.binding"
              class="block min-w-0 truncate text-xs text-muted-foreground"
            >
              {{ option.binding.routeName }} /
              {{ option.binding.providerName }} /
              {{ option.binding.targetModel }}
            </span>
            <span
              v-else
              class="block min-w-0 truncate text-xs text-muted-foreground"
            >
              网关路由可解析
            </span>
            <span
              v-if="option.kind === 'configured' && option.routeAuth"
              class="block min-w-0 truncate text-xs text-muted-foreground"
            >
              {{ describeRouteAuthorization(option.routeAuth) }}
            </span>
          </SelectItem>
        </SelectGroup>
        <SelectGroup v-if="builtinOptions.length > 0">
          <SelectLabel>Higress 内置 alias（需配路由映射）</SelectLabel>
          <SelectItem
            v-for="option in builtinOptions"
            :key="option.alias"
            :value="option.alias"
            class="min-w-0"
          >
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="font-mono truncate">{{ option.alias }}</span>
              <Badge variant="secondary" class="text-xs shrink-0">
                <Sparkles class="mr-0.5 size-2.5" aria-hidden="true" />
                内置
              </Badge>
            </span>
            <span class="block min-w-0 truncate text-xs text-muted-foreground">
              内置模型，需在「模型管理」配置路由映射
            </span>
          </SelectItem>
        </SelectGroup>
        <SelectGroup v-if="sglangOptions.length > 0">
          <SelectLabel>SGLang 在线模型</SelectLabel>
          <SelectItem
            v-for="option in sglangOptions"
            :key="option.alias"
            :value="option.alias"
            class="min-w-0"
          >
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="font-mono truncate">{{ option.alias }}</span>
              <Badge variant="secondary" class="text-xs shrink-0">
                <Cpu class="mr-0.5 size-2.5" aria-hidden="true" />
                SGLang
              </Badge>
            </span>
            <span class="block min-w-0 truncate text-xs text-muted-foreground">
              SGLang 推理服务在线模型，经 AI 网关路由转发
            </span>
          </SelectItem>
        </SelectGroup>

        <p
          v-if="uniqueOptions.length === 0"
          class="px-2 py-1.5 text-xs text-muted-foreground"
        >
          暂无可选模型别名；可选择「自定义别名」手动输入。
        </p>
        <SelectSeparator v-if="uniqueOptions.length > 0" />
        <SelectItem :value="CUSTOM_ALIAS">
          <span class="flex items-center gap-1.5 text-muted-foreground">
            <Pencil class="size-3.5" aria-hidden="true" />
            自定义别名
          </span>
        </SelectItem>
      </SelectContent>
    </Select>
    <p
      v-if="selectedOption?.kind === 'configured' && selectedOption.binding"
      class="text-xs text-muted-foreground break-words"
    >
      通过路由 {{ selectedOption.binding.routeName }} 转发至
      {{ selectedOption.binding.providerName }} /
      {{ selectedOption.binding.targetModel
      }}{{ selectedRouteAuth ? `；${selectedRouteAuth}` : '' }}
    </p>
    <p
      v-else-if="selectedOption?.kind === 'sglang'"
      class="text-xs text-muted-foreground break-words"
    >
      SGLang 推理服务在线模型；请求按模型名经 AI 网关路由至本地推理服务。
    </p>
    <p
      v-else-if="selectedOption?.kind === 'builtin'"
      class="text-xs text-amber-600/80 break-words"
    >
      内置模型别名，请求经 AI 网关 Consumer
      凭证转发；需先在「模型管理」为其配置路由映射。
    </p>
    <p
      v-else-if="unknownValue"
      class="text-xs text-muted-foreground break-words"
    >
      当前值「{{
        props.value
      }}」不在候选列表中，仍会按该别名提交；可从下方列表改选已有模型，
      或选择「自定义别名」手动编辑。
    </p>
    <p v-else class="text-xs text-muted-foreground break-words">
      {{
        uniqueOptions.length === 0
          ? '在「模型管理」创建提供商并配置模型映射，保存后此处即可选择。或手动输入模型别名。'
          : '在「模型管理」配置模型别名后，此处会提供可选项。'
      }}
    </p>
    <p
      v-if="props.sessionIssue"
      class="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-600 break-words"
    >
      模型别名组暂不可用：{{
        props.sessionIssue
      }}。内置模型与自定义输入仍可使用；以管理员 凭据重新登录（Higress Console
      轨）后重试即可恢复别名组。
    </p>
  </div>
</template>
