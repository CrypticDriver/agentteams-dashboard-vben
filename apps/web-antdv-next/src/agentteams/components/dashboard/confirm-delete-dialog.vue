<script setup lang="ts">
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

const props = withDefaults(
  defineProps<{
    isLoading?: boolean;
    itemName: string;
    open: boolean;
    resourceType: string;
  }>(),
  { isLoading: false },
);

const emit = defineEmits<{
  confirm: [];
  'update:open': [open: boolean];
}>();
</script>

<template>
  <AlertDialog :open="props.open" @update:open="emit('update:open', $event)">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>确认删除</AlertDialogTitle>
        <AlertDialogDescription>
          确定要删除{{ props.resourceType }} "{{ props.itemName }}"
          吗？此操作不可撤销。
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="props.isLoading">取消</AlertDialogCancel>
        <AlertDialogAction
          :disabled="props.isLoading"
          class="bg-destructive text-destructive-foreground"
          @click="emit('confirm')"
        >
          {{ props.isLoading ? '删除中...' : '删除' }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
