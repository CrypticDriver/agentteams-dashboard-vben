<script setup lang="ts">
import type { BulkAction } from './worker-bulk-bar';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const props = defineProps<{
  action: BulkAction | null;
  count: number;
}>();

const emit = defineEmits<{
  close: [];
  confirm: [];
}>();

const ACTION_LABEL: Record<BulkAction, string> = {
  sleep: '休眠',
  wake: '唤醒',
  delete: '删除',
};
</script>

<template>
  <AlertDialog
    :open="!!props.action"
    @update:open="(open: boolean) => !open && emit('close')"
  >
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>确认批量操作</AlertDialogTitle>
        <AlertDialogDescription>
          确定要{{ props.action ? ACTION_LABEL[props.action] : '' }}
          {{ props.count }} 个 Worker 吗？{{
            props.action === 'delete' ? '此操作不可撤销。' : ''
          }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>取消</AlertDialogCancel>
        <AlertDialogAction
          :class="
            props.action === 'delete'
              ? 'bg-destructive text-destructive-foreground'
              : ''
          "
          @click="emit('confirm')"
        >
          确认
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
