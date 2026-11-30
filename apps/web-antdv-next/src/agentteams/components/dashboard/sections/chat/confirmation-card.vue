<script setup lang="ts">
import type { ConfirmationCardPayload } from './confirmation-card';

import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Check, ChevronDown, ChevronRight, Shield, X } from '@lucide/vue';

const props = defineProps<{ payload: ConfirmationCardPayload }>();

const emit = defineEmits<{
  approve: [reply: string];
  reject: [reply: string];
}>();

const submitted = ref<'approve' | 'reject' | null>(null);
const expanded = ref(true);

function handleApprove() {
  submitted.value = 'approve';
  emit('approve', props.payload.approveReply);
}

function handleReject() {
  submitted.value = 'reject';
  emit('reject', props.payload.rejectReply);
}
</script>

<template>
  <div
    v-if="submitted"
    :class="`my-2 rounded-lg border border-l-4 px-3 py-2 text-xs ${
      submitted === 'approve'
        ? 'border-l-emerald-500 bg-emerald-500/5 border-emerald-500/30'
        : 'border-l-red-500 bg-red-500/5 border-red-500/30'
    }`"
  >
    <span
      :class="submitted === 'approve' ? 'text-emerald-600' : 'text-red-600'"
    >
      {{ submitted === 'approve' ? '已批准' : '已拒绝' }} -
      {{ props.payload.toolName }}
    </span>
  </div>
  <div
    v-else
    class="my-2 rounded-lg border border-amber-500/30 border-l-4 border-l-amber-500 bg-amber-500/5 overflow-hidden"
  >
    <button
      type="button"
      class="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-amber-600 hover:bg-amber-500/10 transition-colors"
      @click="expanded = !expanded"
    >
      <span class="flex items-center gap-2">
        <Shield class="w-3.5 h-3.5" aria-hidden="true" />
        工具审批 - {{ props.payload.toolName }}
      </span>
      <ChevronDown v-if="expanded" class="w-3 h-3" aria-hidden="true" />
      <ChevronRight v-else class="w-3 h-3" aria-hidden="true" />
    </button>

    <div v-if="expanded" class="px-3 pb-3 space-y-2">
      <div
        v-if="props.payload.triggeredBy"
        class="text-xs text-muted-foreground"
      >
        <span class="font-medium text-foreground/70">触发来源：</span>
        {{ props.payload.triggeredBy }}
      </div>
      <pre
        v-if="props.payload.parameters"
        class="text-xs bg-muted/50 rounded p-2 overflow-x-auto text-muted-foreground max-h-32 overflow-y-auto whitespace-pre-wrap"
        v-text="props.payload.parameters"
      ></pre>
      <div class="flex items-center gap-2 pt-1">
        <Button size="sm" class="h-7 px-3 text-xs" @click="handleApprove">
          <Check class="w-3 h-3 mr-1" aria-hidden="true" />
          批准
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="h-7 px-3 text-xs border-red-300 text-red-600 hover:bg-red-50"
          @click="handleReject"
        >
          <X class="w-3 h-3 mr-1" aria-hidden="true" />
          拒绝
        </Button>
      </div>
    </div>
  </div>
</template>
