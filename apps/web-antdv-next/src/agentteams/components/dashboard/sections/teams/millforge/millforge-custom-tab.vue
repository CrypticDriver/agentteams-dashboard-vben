<script setup lang="ts">
// 千锻自定义团队——描述需求表单（成员/任务类型/运行时/最痛 3 问题/团队名）
// →「生成提示词」（POST /millforge/prompt）+ 复制；粘贴 LLM 返回 JSON →
// 「校验」（POST /millforge/parse-team-json）→ 字段级错误列表；校验通过 →
// 「编译（team_json）」（同一 build 预览，注入仍走「注入」tab）。

import type { MillforgeCore } from './use-millforge-core';

import { computed } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/core/toast';
import { CREATABLE_WORKER_RUNTIMES } from '@/lib/runtime-options';
import { AlertCircle, CheckCircle2, Copy, Loader2 } from '@lucide/vue';

const props = defineProps<{
  core: MillforgeCore;
  fallbackTeamName: string;
}>();

const RUNTIME_CANDIDATES = CREATABLE_WORKER_RUNTIMES.map(
  (option) => option.value,
);

function set(patch: Partial<MillforgeCore['custom']>) {
  props.core.setCustom((state) => ({ ...state, ...patch }));
}

const parseTeam = computed(() =>
  props.core.custom.parseResult?.ok
    ? props.core.custom.parseResult.team
    : undefined,
);
const parseErrors = computed(() =>
  props.core.custom.parseResult && !props.core.custom.parseResult.ok
    ? props.core.custom.parseResult.errors || []
    : [],
);
const roleCount = computed(() =>
  parseTeam.value && Array.isArray(parseTeam.value.roles)
    ? parseTeam.value.roles.length
    : 0,
);
const teamName = computed(
  () =>
    (props.core.custom.team_name || '').trim() ||
    props.fallbackTeamName ||
    'team',
);

function copyPrompt() {
  try {
    void navigator.clipboard?.writeText(props.core.custom.prompt).then(
      () => toast.success('已复制'),
      () => toast.info('复制失败，请手动选择'),
    );
  } catch {
    toast.info('复制失败，请手动选择');
  }
}

function compileJson() {
  if (!parseTeam.value) return;
  void props.core.compileWithTeamJson(teamName.value, parseTeam.value);
}
</script>

<template>
  <div class="space-y-3">
    <div class="grid gap-2 sm:grid-cols-2">
      <div class="space-y-1">
        <Label
          for="millforge-custom-members"
          class="text-xs font-semibold text-muted-foreground"
        >
          成员（成员/任务类型/运行时 之一）
        </Label>
        <Textarea
          id="millforge-custom-members"
          class="min-h-14 text-xs"
          :rows="2"
          placeholder="例：3 个前端工程师 + 1 个测试 + 1 个架构评审"
          :value="props.core.custom.members"
          @update:value="(value: string) => set({ members: value })"
        />
      </div>
      <div class="space-y-1">
        <Label
          for="millforge-custom-tasks"
          class="text-xs font-semibold text-muted-foreground"
        >
          任务类型（members 缺省时必填）
        </Label>
        <Textarea
          id="millforge-custom-tasks"
          class="min-h-14 text-xs"
          :rows="2"
          placeholder="例：React 组件开发、接口联调、回归测试"
          :value="props.core.custom.task_types"
          @update:value="(value: string) => set({ task_types: value })"
        />
      </div>
      <div class="space-y-1">
        <Label
          for="millforge-custom-runtime"
          class="text-xs font-semibold text-muted-foreground"
        >
          运行时（选填）
        </Label>
        <Combobox
          id="millforge-custom-runtime"
          :value="props.core.custom.runtime"
          :options="RUNTIME_CANDIDATES"
          placeholder="qwenpaw"
          input-class="text-xs"
          aria-label="运行时（选填）"
          @update:value="(runtime: string) => set({ runtime })"
        />
      </div>
      <div class="space-y-1">
        <Label
          for="millforge-custom-team"
          class="text-xs font-semibold text-muted-foreground"
        >
          团队名（选填）
        </Label>
        <Input
          id="millforge-custom-team"
          class="h-9 text-xs"
          placeholder="留空用当前团队名"
          :value="props.core.custom.team_name"
          @update:value="(value: string) => set({ team_name: value })"
        />
      </div>
    </div>
    <div class="space-y-1">
      <Label
        for="millforge-custom-pains"
        class="text-xs font-semibold text-muted-foreground"
      >
        最痛的 3 个问题（必填）
      </Label>
      <Textarea
        id="millforge-custom-pains"
        class="min-h-16 text-xs"
        :rows="3"
        placeholder="例：1) 联调环境不稳 2) 回归全靠人 3) 架构决策没记录"
        :value="props.core.custom.pains"
        @update:value="(value: string) => set({ pains: value })"
      />
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        class="h-9"
        data-testid="millforge-prompt"
        :disabled="!props.core.pack || props.core.custom.promptBusy"
        @click="void props.core.genPrompt()"
      >
        <Loader2
          v-if="props.core.custom.promptBusy"
          class="size-3.5 animate-spin"
          aria-hidden="true"
        />
        生成提示词
      </Button>
      <span class="text-xs text-muted-foreground">
        把提示词发给 LLM，将其返回的 JSON 粘回下方「校验」。
      </span>
    </div>

    <Alert v-if="props.core.custom.promptError" variant="destructive">
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertTitle>生成提示词失败</AlertTitle>
      <AlertDescription class="break-all font-mono text-xs">
        {{ props.core.custom.promptError }}
      </AlertDescription>
    </Alert>

    <div v-if="props.core.custom.prompt" class="space-y-1">
      <div class="flex items-center gap-2">
        <span class="text-xs font-semibold text-muted-foreground">
          提示词（发给 LLM）
        </span>
        <Button
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          @click="copyPrompt"
        >
          <Copy class="size-3" aria-hidden="true" />
          复制
        </Button>
      </div>
      <!-- 这一行不交给格式化：自动折行会把 pre 的闭合标签拆开，与 vue/html-closing-bracket-newline 互相改写。 -->
      <!-- prettier-ignore -->
      <pre class="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{{ props.core.custom.prompt }}</pre>
    </div>

    <div class="space-y-1">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-xs font-semibold text-muted-foreground">
          LLM 返回的 JSON（粘贴）
        </span>
        <Button
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          data-testid="millforge-parse"
          :disabled="!props.core.pack || props.core.custom.parseBusy"
          @click="void props.core.parseJson()"
        >
          <Loader2
            v-if="props.core.custom.parseBusy"
            class="size-3 animate-spin"
            aria-hidden="true"
          />
          校验
        </Button>
        <Button
          v-if="parseTeam"
          size="sm"
          class="h-7 text-xs"
          data-testid="millforge-compile-json"
          :disabled="!props.core.pack || props.core.compiling"
          @click="compileJson"
        >
          <Loader2
            v-if="props.core.compiling"
            class="size-3 animate-spin"
            aria-hidden="true"
          />
          编译（team_json）
        </Button>
      </div>
      <Textarea
        aria-label="LLM 返回的 JSON"
        class="min-h-24 font-mono text-xs"
        :rows="5"
        placeholder="粘贴 LLM 返回的 JSON 全文"
        :value="props.core.custom.jsonText"
        @update:value="
          (value: string) =>
            set({ jsonText: value, parseError: '', parseResult: null })
        "
      />
      <Alert
        v-if="props.core.custom.parseError"
        variant="destructive"
        class="py-2"
      >
        <AlertCircle class="size-4" aria-hidden="true" />
        <AlertTitle>校验失败</AlertTitle>
        <AlertDescription class="break-all font-mono text-xs">
          {{ props.core.custom.parseError }}
        </AlertDescription>
      </Alert>
      <Alert v-if="parseErrors.length > 0" variant="destructive" class="py-2">
        <AlertCircle class="size-4" aria-hidden="true" />
        <AlertTitle>校验未通过（{{ parseErrors.length }} 处）</AlertTitle>
        <AlertDescription>
          <ul class="list-disc pl-4 font-mono text-xs">
            <li
              v-for="(error, index) in parseErrors"
              :key="`${error.path}-${index}`"
            >
              {{ error.path }} — {{ error.message }}
            </li>
          </ul>
        </AlertDescription>
      </Alert>
      <p
        v-if="parseTeam"
        class="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"
      >
        <CheckCircle2 class="size-3" aria-hidden="true" />
        校验通过（{{ roleCount }}
        个角色）——点「编译（team_json）」进入预览，再到「注入」tab 注入。
      </p>
    </div>
  </div>
</template>
