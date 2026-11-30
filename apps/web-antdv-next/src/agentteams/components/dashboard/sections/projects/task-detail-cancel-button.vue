<script setup lang="ts">
// Cancel button for one task row (POST .../tasks/{taskId}/cancel).
// Renders only for non-terminal tasks; opens a reason dialog.
import { ref } from 'vue';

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
import { useCancelProjectTask } from '@/hooks/use-projects';
import { Ban, Loader2 } from '@lucide/vue';

import { toastMutationError } from './workflow-config';

const props = defineProps<{
  projectId: string;
  taskId: string;
  teamId?: string;
}>();

const cancelMutation = useCancelProjectTask();
const isPending = cancelMutation.isPending;
const open = ref(false);
const reason = ref('');

function handleCancel() {
  // 原版把 onSuccess / onError 传给 mutate()。Vue 版不能照搬：hook 级 onSuccess
  // 里的 setQueryData 会同步改响应式数据，本行随即重渲染、任务变终态、本按钮被
  // 卸载，而 mutate() 级回调在观察者退订后不再触发，「任务已取消」提示就丢了
  // （React 适配层的通知是延后批处理的，按钮此时还在）。改用 mutateAsync 的
  // Promise 续接，卸载与否都会走到，提示与原版一致。
  cancelMutation
    .mutateAsync(
      // Button is disabled while reason is blank; the controller also
      // 400s on an empty reason as a second line of defense.
      {
        projectId: props.projectId,
        taskId: props.taskId,
        teamId: props.teamId,
        reason: reason.value.trim(),
      },
    )
    .then(() => {
      open.value = false;
      reason.value = '';
      toast.success('任务已取消', { description: '团队已收到取消通知' });
    })
    .catch((error: unknown) => toastMutationError('取消任务', error));
}
</script>

<template>
  <button
    type="button"
    :disabled="isPending"
    class="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded border border-red-500/30 bg-red-500/5 text-red-700 dark:text-red-400 hover:bg-red-500/15 transition-colors disabled:opacity-50"
    title="取消任务"
    @click="open = true"
  >
    <Ban class="h-3 w-3" aria-hidden="true" />
    取消
  </button>
  <Dialog :open="open" @update:open="(value: boolean) => (open = value)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>取消任务</DialogTitle>
        <DialogDescription>
          任务将标记为 cancelled，团队会收到取消通知。原因必填。
        </DialogDescription>
      </DialogHeader>
      <Textarea
        v-model:value="reason"
        placeholder="取消原因（必填）"
        :rows="3"
        class="text-sm"
      />
      <DialogFooter>
        <Button variant="ghost" size="sm" @click="open = false">关闭</Button>
        <Button
          size="sm"
          :disabled="isPending || !reason.trim()"
          @click="handleCancel"
        >
          <Loader2
            v-if="isPending"
            class="h-3.5 w-3.5 mr-1 animate-spin"
            aria-hidden="true"
          />
          确认取消
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
