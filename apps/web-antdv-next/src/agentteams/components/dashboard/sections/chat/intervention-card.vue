<script setup lang="ts">
import type { RuntimeConfirmationBlock } from '@/lib/a2ui/protocol';

import type {
  AnswerSendResult,
  ConfirmationAnswerField,
} from './confirmation-reply';
import type { AnswerState } from './intervention-card';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { recordHitlAudit } from '@/lib/hitl-audit';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import {
  formatInterventionTimeout,
  useInterventionTimeoutMs,
} from '@/lib/intervention-timeout';
import { useMatrixStore } from '@/lib/matrix-store';
import { useNotificationStore } from '@/lib/notification-store';
import { statusBadgeClass } from '@/lib/status-tokens';
import { AlertTriangle, Check, Clock, Info } from '@lucide/vue';

import {
  composeAnswerText,
  effectiveExpiry,
  initialAnswers,
  orderedOptions,
  questionsFromPayload,
} from './intervention-card';

/**
 * 选项式干预卡（PRD F2.1，M2 降级路径）。
 *
 * 上游 `org.agentteams.run` v2 answer 契约就绪前，提交动作把答案转成一条
 * 自然语言消息发回房间（复用工具确认的发送通道），并在卡上以能力徽标
 * 常显「未回写运行时状态」（PRD §7.4 降级可见）。
 *
 * 交互规格：推荐项置顶 + 默认选中；序号快捷键 1-9（展示序）；自由输入
 * 与选项互斥；多问题分页逐题作答、末页提交；提交后卡片只读并显示提交人
 * 与时间；超时（expires_at 或可配置等待窗口，默认 30 分钟）置灰禁答并升级通知。
 */
const props = defineProps<{
  /**
   * 回写通道（方案 v3 C-3）：正文仍是一条房间消息，同时带上
   * `com.agentteams.answer`（confirmation_id + answer + actor），不再只留自然语言。
   * 启发式卡的 id 是本机造出来的，不传字段。
   * 返回值 = 这条答复是否真的进了房间；未进房间不得显示成已答复。
   */
  onAnswer: (
    _text: string,
    _answer?: ConfirmationAnswerField,
  ) => AnswerSendResult;
  payload: RuntimeConfirmationBlock['payload'];
}>();

const currentUserId = useMatrixStore((s) => s.userId);
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const requestTimestamp = useHitlInboxStore(
  (s) => s.confirmations[props.payload.confirmation_id]?.timestamp,
);
const resolution = useHitlInboxStore(
  (s) => s.resolutions[props.payload.confirmation_id],
);

const questions = computed(() => questionsFromPayload(props.payload));

const answers = ref<AnswerState>(
  props.payload.tool_name === 'select_team_admin'
    ? { selections: {}, freeText: {} }
    : initialAnswers(questions.value),
);
const page = ref(0);
// 发送中 / 未写入房间：两者一起撑起 C-3 的诚实反馈，避免「点了就算已答复」。
const submitting = ref(false);
const sendFailed = ref(false);
const submitted = computed(() =>
  resolution.value?.status === 'answered'
    ? { by: resolution.value.actor ?? '', at: resolution.value.timestamp }
    : null,
);
const now = ref(Date.now());
const mountedAt = Date.now();
let expiredNotified = false;
// 等待窗口是用户可调的偏好（C-4）：与收件箱折叠、倒计时读同一个值。
const timeoutMs = useInterventionTimeoutMs();

// 超时判定（F2.2）：块级 expires_at 优先；缺省从共享请求时间起算，
// 仅在无收件箱条目时回退到卡片挂载时刻。
const expiresAt = computed(
  () =>
    effectiveExpiry(props.payload.expires_at) ??
    (requestTimestamp.value ?? mountedAt) + timeoutMs.value,
);
const expired = computed(
  () =>
    resolution.value?.status === 'expired' ||
    (submitted.value === null && now.value >= expiresAt.value),
);

// 权限门（PRD F2.1）：带 requested_of 时仅被请求人 / 管理员可提交；
// 缺省保持现状语义（房间成员均可答复）。
const privileged = computed(() => userLevel.value >= 3);
const forbidden = computed(
  () =>
    Boolean(props.payload.requested_of) &&
    props.payload.requested_of !== currentUserId.value &&
    !privileged.value,
);

function toggleOption(questionIndex: number, optionId: string) {
  if (submitted.value || expired.value || forbidden.value) return;
  const prev = answers.value;
  const multi = questions.value[questionIndex]!.multi_select === true;
  const current = prev.selections[questionIndex] ?? [];
  let next: string[];
  if (multi) {
    next = current.includes(optionId)
      ? current.filter((id) => id !== optionId)
      : [...current, optionId];
  } else {
    next = current.includes(optionId) ? [] : [optionId];
  }
  // 自由输入与选项互斥（PRD F2.1）：选选项即清空该题自由输入。
  answers.value = {
    ...prev,
    selections: { ...prev.selections, [questionIndex]: next },
    freeText:
      next.length > 0
        ? { ...prev.freeText, [questionIndex]: '' }
        : prev.freeText,
  };
}

function setFreeText(questionIndex: number, text: string) {
  const prev = answers.value;
  answers.value = {
    ...prev,
    freeText: { ...prev.freeText, [questionIndex]: text },
    // 输入即清空该题选项（互斥）。
    selections: text.trim()
      ? { ...prev.selections, [questionIndex]: [] }
      : prev.selections,
  };
}

// 15s 节拍：与全局轮询节奏一致，驱动超时置灰，不引入高频 tick。
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 15_000);
});
onBeforeUnmount(() => clearInterval(timer));

// 超时升级：只发一次通知（管理员视角事件；管理员身份由用户侧判定，
// 观察者/协作者也会收到可见通知 —— 通知中心按现有优先级展示）。
// 同时落 hitl.expire 审计（F2.4：actor/任务/耗时）。
watch(
  expired,
  (isExpired) => {
    if (!isExpired || expiredNotified) return;
    expiredNotified = true;
    if (resolution.value?.status === 'expired') return;
    const payload = props.payload;
    const actor = currentUserId.value ?? undefined;
    const requestedAt = requestTimestamp.value;
    useHitlInboxStore
      .getState()
      .expireConfirmation(payload.confirmation_id, actor);
    // 房间定位：本卡只在当前打开的房间的消息流里挂载（切房间时卸载），所以
    // activeRoomId 就是发出这条干预的房间；通知点击后能直接回到它。
    const timeoutRoomId = useRoomMetaStore.getState().activeRoomId;
    useNotificationStore.getState().addNotification({
      type: 'warning',
      title: '干预请求已超时',
      message: `「${questions.value[page.value]?.question ?? payload.tool_name}」在 ${formatInterventionTimeout(timeoutMs.value)}内未获答复，任务保持阻塞，请管理员关注。`,
      origin: 'system',
      ...(timeoutRoomId ? { roomId: timeoutRoomId } : {}),
    });
    recordHitlAudit({
      action: 'expire',
      confirmationId: payload.confirmation_id,
      toolName: payload.tool_name,
      question: questions.value[0]?.question,
      ...(typeof requestedAt === 'number'
        ? { elapsedMs: Date.now() - requestedAt }
        : {}),
      actor,
    });
  },
  { immediate: true },
);

const question = computed(() => questions.value[page.value]!);
const list = computed(() => orderedOptions(question.value));
const selected = computed(() => answers.value.selections[page.value] ?? []);
const freeText = computed(() =>
  (answers.value.freeText[page.value] ?? '').trim(),
);
const canSubmitPage = computed(
  () => selected.value.length > 0 || freeText.value.length > 0,
);
const isLastPage = computed(() => page.value === questions.value.length - 1);
const selectedDescription = computed(
  () =>
    list.value.find((option) => option.id === selected.value[0])?.description,
);

// 序号快捷键 1-9（自由输入聚焦时让位给文本录入）。
// 绑定在卡片根节点而非 window：多个干预卡同时可见时，按键只作用于
// 获得焦点的卡片，避免一次按键改动所有卡片。
function handleKeyDown(e: KeyboardEvent) {
  if (submitted.value || expired.value) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'))
    return;
  const index = Number(e.key) - 1;
  const options = list.value;
  if (Number.isNaN(index) || index < 0 || index >= options.length) return;
  e.preventDefault();
  toggleOption(page.value, options[index]!.id);
}

async function submit() {
  if (
    !canSubmitPage.value ||
    expired.value ||
    forbidden.value ||
    submitting.value
  )
    return;
  const payload = props.payload;
  const actor = currentUserId.value;
  const firstQuestion = questions.value[0]?.question;
  const text = composeAnswerText(questions.value, answers.value);
  // 启发式卡的 confirmation_id 是本机拼的（heuristic:<eventId>:<idx>），运行时并
  // 没有这张卡；写进房间只会造一个对不上号的关联 id，所以不附结构化字段。
  const answer: ConfirmationAnswerField | undefined =
    payload.confirmation_id.startsWith('heuristic:')
      ? undefined
      : {
          confirmation_id: payload.confirmation_id,
          answer: text,
          tool_name: payload.tool_name,
          ...(actor ? { actor } : {}),
        };
  // 与原版闭包取值时机一致：答复进房间后收件箱条目可能先被房间回声清掉，
  // 审计里的耗时仍按点击提交那一刻的请求时间算。
  const requestedAt = requestTimestamp.value;
  submitting.value = true;
  sendFailed.value = false;
  // `=== true` 而不是只看“没报错”：未登录 / 发送失败 / 调用方不回报结果
  // 都算未写入房间，卡片得留在可重交的状态。
  let delivered: boolean;
  try {
    delivered = (await Promise.resolve(props.onAnswer(text, answer))) === true;
  } catch {
    delivered = false;
  }
  submitting.value = false;
  // hitl.answer 审计（F2.4）：actor/问题/所选答案/耗时。发送失败也记一笔：
  // 用户确实做了这个决定，只是它没能送到房间。
  recordHitlAudit({
    action: 'answer',
    confirmationId: payload.confirmation_id,
    toolName: payload.tool_name,
    question: firstQuestion,
    answer: text,
    ...(typeof requestedAt === 'number'
      ? { elapsedMs: Date.now() - requestedAt }
      : {}),
    actor: actor ?? undefined,
  });
  if (!delivered) {
    sendFailed.value = true;
    return;
  }
  // 收件箱互通（F2.3）：任一处处理，另一处同步消失并保留已答复状态。
  useHitlInboxStore
    .getState()
    .resolveConfirmation(payload.confirmation_id, actor ?? undefined, text);
}
</script>

<template>
  <div
    v-if="submitted"
    :class="`my-2 rounded-lg border px-3 py-2 text-xs ${statusBadgeClass('done')}`"
  >
    <div class="flex items-center gap-2">
      <Check class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      已答复 — {{ payload.tool_name }}
    </div>
    <p class="mt-1 text-xs text-muted-foreground">
      提交人 {{ submitted.by || '我' }} ·
      {{ new Date(submitted.at).toLocaleString('zh-CN', { hour12: false }) }}
    </p>
    <!-- 降级可见（方案 v3 C-3）：答复进的是房间，而运行时至今没有确认通道，
         所以「已答复」不等于「任务已按所选继续跑」——这一条得写在卡上。 -->
    <Badge
      variant="outline"
      :class="`mt-2 ${statusBadgeClass('waiting')}`"
      title="答案已写入房间，但没有运行时确认收到；任务是否按此继续请看 Agent 侧状态"
    >
      本次选择未回写运行时
    </Badge>
  </div>
  <!-- Codex 风格（交互选项卡 · 2026-10 反馈）：白底圆角大卡 + 充足留白 +
       序号键提示 + 底部自由输入与深色提交按钮；交互逻辑（推荐默认选中/
       快捷键/互斥/分页/权限/超时/审计）不变。 -->
  <div
    v-else
    role="group"
    aria-label="干预请求"
    tabindex="0"
    :class="`my-2 w-[min(100%,42rem)] max-w-full rounded-xl border bg-card shadow-sm overflow-hidden focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 ${
      expired ? 'opacity-60' : ''
    }`"
    @keydown="handleKeyDown"
  >
    <div class="px-5 pt-4 pb-1 flex items-start justify-between gap-3">
      <h3 class="text-sm font-semibold leading-snug">
        {{ question.question }}
      </h3>
      <div class="flex items-center gap-1.5 shrink-0 pt-0.5">
        <Badge
          v-if="expired"
          variant="outline"
          class="text-xs gap-1 border-red-500/40 text-red-600 dark:text-red-400"
        >
          <AlertTriangle class="h-2.5 w-2.5" aria-hidden="true" />
          已超时
        </Badge>
      </div>
    </div>

    <div class="px-5 pb-4 space-y-2">
      <label
        v-if="payload.tool_name === 'select_team_admin'"
        class="block space-y-2 text-sm"
      >
        <span>{{ question.question }}</span>
        <select
          aria-label="Team Admin"
          class="w-full rounded-md border bg-background px-3 py-2"
          :value="selected[0] ?? ''"
          :disabled="expired || forbidden"
          @change="
            toggleOption(page, ($event.target as HTMLSelectElement).value)
          "
        >
          <option value="" disabled>请选择团队管理员</option>
          <option v-for="option in list" :key="option.id" :value="option.id">
            {{ option.label }}
          </option>
        </select>
        <span
          v-if="selectedDescription"
          class="block text-xs text-muted-foreground"
        >
          {{ selectedDescription }}
        </span>
      </label>
      <div
        v-else
        class="space-y-2"
        role="radiogroup"
        :aria-label="question.question"
      >
        <button
          v-for="(option, index) in list"
          :key="option.id"
          type="button"
          :role="question.multi_select ? 'checkbox' : 'radio'"
          :aria-checked="selected.includes(option.id)"
          :disabled="expired || forbidden"
          :class="`w-full flex items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
            selected.includes(option.id)
              ? 'border-sky-500 bg-sky-500/[0.06]'
              : 'border-border hover:border-sky-500/40 hover:bg-accent/40'
          } ${expired || forbidden ? 'cursor-not-allowed opacity-60' : ''}`"
          @click="toggleOption(page, option.id)"
        >
          <!-- 单选圆钮 / 多选方钮 -->
          <span
            :class="`flex h-4 w-4 shrink-0 items-center justify-center rounded-${
              question.multi_select ? '[4px]' : 'full'
            } border-2 transition-colors ${
              selected.includes(option.id)
                ? 'border-sky-500'
                : 'border-zinc-300 dark:border-zinc-600'
            }`"
            aria-hidden="true"
          >
            <span
              v-if="selected.includes(option.id)"
              class="h-2 w-2 rounded-full bg-sky-500"
            ></span>
          </span>
          <span class="min-w-0 flex-1">
            <!-- v-text：文字紧贴标签（不能多出空白），写成插值会让 oxfmt 与 vue/html-closing-bracket-newline 互相改写。 -->
            <span class="block text-sm font-medium">
              {{ option.label
              }}<span
                v-if="option.recommended"
                class="ml-1.5 text-xs font-normal text-sky-600 dark:text-sky-400"
                v-text="'（推荐）'"
              ></span>
            </span>
            <span
              v-if="option.description"
              class="block text-xs text-muted-foreground mt-0.5"
            >
              {{ option.description }}
            </span>
          </span>
          <!-- 序号快捷键提示（Codex 同款右侧方块） -->
          <span
            class="hidden sm:flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border text-xs text-muted-foreground"
            aria-hidden="true"
          >
            {{ index + 1 }}
          </span>
        </button>
      </div>

      <div
        v-if="payload.tool_name !== 'select_team_admin'"
        class="pt-2 border-t border-border/60"
      >
        <textarea
          :id="`intervention-free-${payload.confirmation_id}`"
          aria-label="自由输入"
          :value="answers.freeText[page] ?? ''"
          :disabled="expired || forbidden"
          rows="2"
          class="mt-3 w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-60 resize-none"
          placeholder="也可以直接输入你的想法…"
          @input="
            setFreeText(page, ($event.target as HTMLTextAreaElement).value)
          "
        ></textarea>
      </div>

      <p v-if="forbidden" class="text-xs text-muted-foreground">
        该提问指定由 {{ payload.requested_of }} 答复（管理员可代答）。
      </p>

      <p
        v-if="expired"
        class="flex items-center gap-1 text-xs text-red-600 dark:text-red-400"
        role="alert"
      >
        <Clock class="h-3 w-3" aria-hidden="true" />
        超过
        {{ formatInterventionTimeout(timeoutMs) }}未答复：卡片已置灰，任务保持
        blocked，已升级通知。
      </p>

      <div class="flex items-center gap-2 pt-1">
        <!-- 左下：分页指示（Codex 同款「1 / 1」） -->
        <span class="text-xs text-muted-foreground tabular-nums">
          {{ page + 1 }} / {{ questions.length }}
        </span>
        <span class="flex-1" aria-hidden="true"></span>
        <Button
          v-if="questions.length > 1 && page > 0"
          variant="ghost"
          size="sm"
          class="h-8 px-3 text-xs"
          :disabled="expired"
          @click="page -= 1"
        >
          上一题
        </Button>
        <Button
          v-if="!isLastPage"
          size="sm"
          class="h-8 px-4 text-xs"
          :disabled="expired"
          @click="page += 1"
        >
          下一题
        </Button>
        <Button
          v-else
          size="sm"
          class="h-8 px-4 text-xs bg-zinc-900 text-zinc-50 hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
          :disabled="expired || forbidden || !canSubmitPage || submitting"
          :title="
            canSubmitPage
              ? '答案将以一条消息发回房间'
              : '请先选择选项或输入答复'
          "
          @click="submit"
        >
          {{ submitting ? '提交中…' : '提交选择 ⏎' }}
        </Button>
      </div>

      <!-- 能力徽标（§7.4 降级可见）：降级说明收进页脚小字，保持卡面干净 -->
      <p
        v-if="sendFailed"
        class="flex items-center gap-1 text-xs text-status-failed"
        role="alert"
      >
        <AlertTriangle class="h-3 w-3 shrink-0" aria-hidden="true" />
        答复未写入房间，请重试（发送失败详见房间底部提示）
      </p>
      <p class="flex items-center gap-1 text-xs text-muted-foreground/70">
        <Info class="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
        答复将以一条消息发回房间（{{ payload.tool_name }}）·
        本次选择未回写运行时状态
      </p>
    </div>
  </div>
</template>
