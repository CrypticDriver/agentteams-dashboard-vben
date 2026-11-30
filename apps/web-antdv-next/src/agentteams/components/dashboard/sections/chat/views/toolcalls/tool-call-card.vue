<script setup lang="ts">
import type { ToolCallCardProps } from './tool-call-card';

import { computed, ref } from 'vue';

import EventDebugInfo from '@/components/dashboard/event-debug-info.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ChevronDown, ChevronRight, HelpCircle } from '@lucide/vue';

import {
  errorSummaryOf,
  isErrorStatus,
  isRunningStatus,
  parseArguments,
  statusLabel,
} from './tool-call-card';
import ToolCallCardValue from './tool-call-card-value.vue';

const props = defineProps<ToolCallCardProps>();

const userOpen = ref<boolean | null>(null);
const open = computed(
  () =>
    userOpen.value ??
    (isRunningStatus(props.payload.status) || props.payload.isStreaming),
);
const args = computed(() => parseArguments(props.payload));
const hasArguments = computed(() => Object.keys(args.value).length > 0);
const hasResult = computed(() => props.payload.result !== undefined);
const hasDetail = computed(() => props.detail !== undefined);
const lowConfidence = computed(() => props.payload.confidence === 'low');
const isError = computed(() => isErrorStatus(props.payload.status));
const isRunning = computed(
  () => isRunningStatus(props.payload.status) || !!props.payload.isStreaming,
);
const errorSummary = computed(() =>
  isError.value ? errorSummaryOf(props.payload) : null,
);

function toggle() {
  userOpen.value = !(userOpen.value ?? open.value);
}
</script>

<template>
  <section
    :class="
      props.embedded
        ? `w-full overflow-hidden rounded-sm border-l-2 ${props.accent}`
        : `my-2 w-full overflow-hidden rounded-lg border border-l-4 ${props.accent}`
    "
  >
    <Button
      variant="ghost"
      size="sm"
      :class="`h-auto w-full justify-between hover:bg-muted/50 ${props.embedded ? 'px-2.5 py-1.5' : 'px-3 py-2'}`"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="flex min-w-0 items-center gap-2 text-xs font-medium">
        <span class="relative shrink-0">
          <component
            :is="props.icon"
            :class="`h-3.5 w-3.5 ${isRunning ? 'animate-pulse' : ''}`"
            aria-hidden="true"
          />
          <span
            v-if="isError"
            class="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-red-500"
            aria-hidden="true"
          ></span>
        </span>
        <span class="truncate">{{ props.title }}</span>
        <Badge
          :variant="
            isError ? 'destructive' : isRunning ? 'default' : 'secondary'
          "
        >
          {{ statusLabel(props.payload.status) }}
        </Badge>
        <Tooltip v-if="lowConfidence">
          <TooltipTrigger>
            <span class="inline-flex" aria-label="识别置信度低">
              <HelpCircle
                class="h-3 w-3 text-muted-foreground/70"
                aria-hidden="true"
              />
            </span>
          </TooltipTrigger>
          <TooltipContent>
            <p class="text-xs">运行时未提供结构化协议，按通用模式识别</p>
          </TooltipContent>
        </Tooltip>
      </span>
      <ChevronDown v-if="open" class="h-4 w-4" aria-hidden="true" />
      <ChevronRight v-else class="h-4 w-4" aria-hidden="true" />
    </Button>
    <p
      v-if="isError && errorSummary && !open"
      :class="`max-w-full overflow-hidden text-ellipsis whitespace-nowrap border-t border-red-500/10 bg-red-500/5 text-xs text-red-600 ${props.embedded ? 'px-2.5 py-1.5' : 'px-3 py-1.5'}`"
      data-testid="tool-error-summary"
    >
      {{ errorSummary }}
    </p>
    <div
      v-if="open"
      :class="`space-y-2 text-xs ${props.embedded ? 'px-2.5 pb-2.5' : 'px-3 pb-3'}`"
    >
      <ToolCallCardValue
        v-if="hasDetail"
        :label="props.detailLabel || '详情'"
        :value="props.detail"
        kind="detail"
      />
      <ToolCallCardValue
        v-if="hasArguments"
        label="参数"
        :value="args"
        kind="in"
      />
      <ToolCallCardValue
        v-if="hasResult"
        label="结果"
        :value="props.payload.result"
        :kind="isError ? 'out-error' : 'out'"
      />
      <p
        v-if="typeof props.payload.note === 'string' && props.payload.note"
        class="text-xs text-muted-foreground whitespace-pre-wrap"
      >
        {{ props.payload.note }}
      </p>
      <EventDebugInfo
        v-if="props.eventId"
        :event-id="props.eventId"
        :revision-count="props.revisionCount"
      />
    </div>
  </section>
</template>
