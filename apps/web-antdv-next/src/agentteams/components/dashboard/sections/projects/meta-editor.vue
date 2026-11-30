<script setup lang="ts">
// 项目/任务 meta（meta.json）编辑弹窗 —— 项目卡片 / 工作流详情 / 任务行三处共用
// 同一套（对齐工作台插件 16.113 MetaEditorModal）。
//
// 行为：
//   - 打开即 GET 原文 + ETag（pretty 展示；空 meta 显示 {}），
//   - 保存 = PUT + If-Match；成功 → toast + saved（调用方刷新）→ 关闭；
//   - 409 conflict → 保留编辑内容，自动重读一次换新 ETag，提示「已被他人修改，
//     重读/覆盖」（重读 = 放弃改动，覆盖 = 以新 ETag 再保存一次）；
//   - 400/403 等原样展示服务端错误；
//   - 405/404（老 Controller 路由未部署 / 目标消失）→ 静默关窗 + 隐藏入口。
import type { MetaKind, Notice, Phase } from './meta-editor';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/core/toast';
import { agentteamsApi } from '@/lib/agentteams-api';
import {
  classifyMetaError,
  formatMetaText,
  isMetaEndpointUnavailable,
  validateMetaJson,
} from '@/lib/meta-api';
import { cn } from '@/lib/utils';
import { Loader2 } from '@lucide/vue';

import { NOTICE_TONE, VALIDATION_TEXT } from './meta-editor';

const props = defineProps<{
  /** 项目 id 或任务 id。 */
  id: string;
  kind: MetaKind;
  open: boolean;
  /** 任务 meta 的团队消歧键（?team=）。 */
  teamId?: string;
  /** 弹窗标题里的显示名（缺省用 id）。 */
  title?: string;
}>();

const emit = defineEmits<{
  /** 保存成功 → 调用方刷新项目/任务数据。 */
  saved: [];
  /** 端点不可用（405/404）→ 父级隐藏入口（静默）。 */
  unsupported: [];
  'update:open': [next: boolean];
}>();

const phase = ref<Phase>('loading');
const text = ref('');
const etag = ref('');
const saving = ref(false);
const conflict = ref(false);
const notice = ref<Notice | null>(null);

const kindLabel = computed(() =>
  props.kind === 'task' ? '任务 meta' : '项目 meta',
);

// keepText = 冲突自动重读（只换新 ETag，不覆盖用户编辑文本）。
async function read(opts?: { keepNotice?: boolean; keepText?: boolean }) {
  phase.value = 'loading';
  if (!opts?.keepNotice) notice.value = null;
  try {
    const res =
      props.kind === 'project'
        ? await agentteamsApi.getProjectMeta(props.id)
        : await agentteamsApi.getTaskMeta(props.id, props.teamId);
    if (!opts?.keepText) {
      text.value = formatMetaText(res.raw);
      conflict.value = false;
    }
    etag.value = res.etag;
    phase.value = 'ready';
  } catch (error) {
    if (isMetaEndpointUnavailable(error)) {
      emit('unsupported');
      emit('update:open', false);
      return;
    }
    if (classifyMetaError(error) === 'ambiguous') {
      phase.value = 'error';
      notice.value = {
        tone: 'error',
        text: '同一任务存在于多个团队（409 ambiguous_task），请从带团队归属的入口重试',
      };
      return;
    }
    phase.value = 'error';
    let message = '加载 meta 失败';
    if (classifyMetaError(error) === 'forbidden') message = '无权限读取 meta';
    else if (error instanceof Error) message = error.message;
    notice.value = { tone: 'error', text: message };
  }
}

// 打开 / 切换目标 → 重置并重新 GET（ETag 可能已变，必须是新鲜读）。
watch(
  () => [props.open, props.kind, props.id, props.teamId] as const,
  () => {
    if (!props.open) return;
    text.value = '';
    etag.value = '';
    saving.value = false;
    conflict.value = false;
    notice.value = null;
    void read();
  },
  { immediate: true },
);

const validation = computed(() => validateMetaJson(text.value));

async function save() {
  if (
    phase.value !== 'ready' ||
    !validation.value.ok ||
    !etag.value ||
    saving.value
  )
    return;
  saving.value = true;
  notice.value = null;
  try {
    const res =
      props.kind === 'project'
        ? await agentteamsApi.saveProjectMeta(props.id, text.value, etag.value)
        : await agentteamsApi.saveTaskMeta(
            props.id,
            text.value,
            etag.value,
            props.teamId,
          );
    etag.value = res.etag || etag.value;
    toast.success('meta 已保存');
    emit('saved');
    emit('update:open', false);
  } catch (error) {
    if (isMetaEndpointUnavailable(error)) {
      emit('unsupported');
      emit('update:open', false);
      return;
    }
    const why = classifyMetaError(error);
    if (why === 'conflict') {
      conflict.value = true;
      notice.value = {
        tone: 'warn',
        text: '已被他人修改（409），编辑内容已保留：点「重读」放弃自己的修改，或点「覆盖」以最新版本为基线保存。',
      };
      // 自动重读一次：只刷新 ETag，用户文本原样保留。
      void read({ keepText: true, keepNotice: true });
      return;
    }
    if (why === 'ambiguous') {
      notice.value = {
        tone: 'error',
        text: '同一任务存在于多个团队（409 ambiguous_task），请从带团队归属的入口重试',
      };
      return;
    }
    // 400 / 403 / 428 / 5xx：原样展示服务端错误。
    notice.value = {
      tone: 'error',
      text: error instanceof Error ? error.message : '保存 meta 失败',
    };
  } finally {
    saving.value = false;
  }
}

const canSave = computed(
  () =>
    phase.value === 'ready' &&
    validation.value.ok &&
    !!etag.value &&
    !saving.value,
);
</script>

<template>
  <Dialog
    :open="open"
    @update:open="(next: boolean) => emit('update:open', next)"
  >
    <DialogContent class="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{{ kindLabel }} — {{ title || id }}</DialogTitle>
        <DialogDescription>
          meta.json 原文（pretty）。保存走 ETag / If-Match
          并发保护：版本已被修改会返回 409，此时可重读或覆盖。
        </DialogDescription>
      </DialogHeader>

      <div
        v-if="phase === 'loading'"
        class="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"
      >
        <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
        加载 meta…
      </div>

      <div v-if="phase === 'error'" class="space-y-2">
        <p :class="cn('text-xs', NOTICE_TONE.error)">
          {{ notice?.text ?? '加载 meta 失败' }}
        </p>
        <Button variant="outline" size="sm" class="h-11 sm:h-8" @click="read()">
          重试
        </Button>
      </div>

      <div v-if="phase === 'ready'" class="space-y-2">
        <Textarea
          v-model:value="text"
          :aria-label="`${kindLabel} JSON`"
          :rows="14"
          spellcheck="false"
          class="font-mono text-xs"
        />
        <p v-if="!validation.ok" :class="cn('text-xs', NOTICE_TONE.error)">
          {{ VALIDATION_TEXT[validation.error] }}
        </p>
        <p v-if="notice" :class="cn('text-xs', NOTICE_TONE[notice.tone])">
          {{ notice.text }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            class="h-11 sm:h-8"
            :disabled="saving"
            @click="read()"
          >
            重读
          </Button>
          <span class="text-xs text-muted-foreground font-mono break-all">
            ETag: {{ etag || '（无）' }}
          </span>
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="ghost"
          size="sm"
          class="h-11 sm:h-8"
          :disabled="saving"
          @click="emit('update:open', false)"
        >
          关闭
        </Button>
        <Button
          size="sm"
          class="h-11 sm:h-8"
          :disabled="!canSave"
          @click="save()"
        >
          <Loader2
            v-if="saving"
            class="h-3.5 w-3.5 mr-1 animate-spin"
            aria-hidden="true"
          />
          {{ conflict ? '覆盖' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
