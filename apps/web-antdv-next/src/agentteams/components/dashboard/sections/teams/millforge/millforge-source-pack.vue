<script setup lang="ts">
// 千锻源切换 + pack 选择——Segmented（GitHub/GitCode/自定义，自定义才显
// URL 输入）+ 派生 resolved_url + 「导入 / 更新」（POST /millforge/import，
// ref 默认 main）；切换即 PUT /millforge/source 持久化；无 pack → 就地引导导入。

import type { MillforgeCore, MillforgeSourceSeg } from './use-millforge-core';

import { computed, ref, watch } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from '@lucide/vue';

const props = defineProps<{
  core: MillforgeCore;
}>();

const SEGMENTS: { label: string; value: MillforgeSourceSeg }[] = [
  { value: 'github', label: 'GitHub' },
  { value: 'gitcode', label: 'GitCode' },
  { value: 'custom', label: '自定义' },
];

// 文本输入本地草稿（失焦/回车才 PUT——避免逐键持久化）。
const repoDraft = ref('');
const urlDraft = ref('');
watch(
  () => props.core.source?.repo,
  (repo) => {
    repoDraft.value = repo || '';
  },
  { immediate: true },
);
watch(
  () => props.core.source?.custom_url,
  (customUrl) => {
    urlDraft.value = customUrl || '';
  },
  { immediate: true },
);

const hasPack = computed(() => props.core.packs.length > 0);

function onUrlBlur() {
  if (urlDraft.value.trim() !== (props.core.source?.custom_url || ''))
    props.core.persistCustomUrl(urlDraft.value.trim());
}

function onRepoBlur() {
  if (repoDraft.value.trim() !== (props.core.source?.repo || ''))
    props.core.persistRepo(repoDraft.value.trim());
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <div
        class="inline-flex overflow-hidden rounded-md border"
        role="group"
        aria-label="千锻源"
      >
        <button
          v-for="segment in SEGMENTS"
          :key="segment.value"
          type="button"
          :aria-pressed="props.core.seg === segment.value"
          class="min-h-9 px-2.5 text-xs transition-colors"
          :class="
            props.core.seg === segment.value
              ? 'bg-primary text-primary-foreground'
              : 'bg-transparent hover:bg-muted'
          "
          @click="props.core.changeSeg(segment.value)"
        >
          {{ segment.label }}
        </button>
      </div>
      <Input
        v-if="props.core.seg === 'custom'"
        v-model:value="urlDraft"
        aria-label="自定义仓库 URL"
        class="h-9 min-w-0 flex-[2_1_240px] text-xs"
        placeholder="自定义仓库 URL（https）"
        @blur="onUrlBlur"
      />
      <Input
        v-else
        v-model:value="repoDraft"
        aria-label="仓库（org/repo）"
        class="h-9 min-w-0 flex-[2_1_240px] text-xs"
        placeholder="repo（org/repo）"
        @blur="onRepoBlur"
      />
      <Input
        aria-label="分支 / Tag（ref）"
        class="h-9 w-28 text-xs"
        placeholder="ref"
        :value="props.core.ref"
        @update:value="props.core.setRef"
      />
      <Button
        size="sm"
        class="h-9"
        data-testid="millforge-import"
        :disabled="props.core.importing"
        @click="void props.core.doImport()"
      >
        <Loader2
          v-if="props.core.importing"
          class="size-3.5 animate-spin"
          aria-hidden="true"
        />
        <RefreshCw v-else class="size-3.5" aria-hidden="true" />
        {{ hasPack ? '更新' : '导入' }}
      </Button>
    </div>

    <p
      v-if="props.core.source?.resolved_url"
      class="truncate font-mono text-xs text-muted-foreground"
    >
      派生 URL：{{ props.core.source.resolved_url }}
    </p>

    <Alert v-if="props.core.sourceError" variant="destructive">
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertTitle>源配置失败</AlertTitle>
      <AlertDescription class="break-all font-mono text-xs">
        {{ props.core.sourceError }}
      </AlertDescription>
    </Alert>

    <Alert
      v-if="props.core.importMsg"
      :variant="props.core.importMsg.ok ? 'default' : 'destructive'"
    >
      <CheckCircle2
        v-if="props.core.importMsg.ok"
        class="size-4"
        aria-hidden="true"
      />
      <AlertCircle v-else class="size-4" aria-hidden="true" />
      <AlertDescription class="break-all text-xs">
        {{ props.core.importMsg.text }}
      </AlertDescription>
    </Alert>

    <Alert v-if="props.core.packsError" variant="destructive">
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertTitle>模板包列表加载失败</AlertTitle>
      <AlertDescription class="break-all font-mono text-xs">
        {{ props.core.packsError }}
      </AlertDescription>
    </Alert>

    <div v-if="hasPack" class="space-y-1">
      <Label
        for="millforge-pack"
        class="text-xs font-semibold text-muted-foreground"
      >
        模板包（pack）
      </Label>
      <Select
        :value="props.core.pack || undefined"
        @update:value="props.core.setPack"
      >
        <SelectTrigger id="millforge-pack" class="h-9 w-full text-xs">
          <SelectValue placeholder="选择已导入的模板包" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="candidate in props.core.packs"
            :key="candidate.pack"
            :value="candidate.pack"
            class="text-xs"
          >
            {{ candidate.pack
            }}{{
              candidate.meta?.commit
                ? ` · ${String(candidate.meta.commit).slice(0, 7)}`
                : ''
            }}{{ candidate.parse_error ? '（INDEX 解析失败）' : '' }}
          </SelectItem>
        </SelectContent>
      </Select>
      <p
        v-if="props.core.activePack"
        class="truncate text-xs text-muted-foreground"
      >
        {{
          props.core.activePack.meta?.url
            ? `${props.core.activePack.meta.url}${props.core.activePack.meta.ref ? ` · ref ${props.core.activePack.meta.ref}` : ''}`
            : ''
        }}{{
          props.core.activePack.meta?.imported_at
            ? ` · 导入时间 ${props.core.activePack.meta.imported_at}`
            : ''
        }}{{
          props.core.activePack.parse_error
            ? ` · INDEX 解析失败：${props.core.activePack.parse_error}`
            : ''
        }}
      </p>
    </div>
    <Alert v-else-if="!props.core.packsLoading">
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertDescription class="text-xs">
        尚未导入模板包——选择源（GitHub / GitCode / 自定义）后点「导入」。{{
          props.core.packsError ? '' : '若提示控制器不支持，请升级 Controller。'
        }}
      </AlertDescription>
    </Alert>
  </div>
</template>
