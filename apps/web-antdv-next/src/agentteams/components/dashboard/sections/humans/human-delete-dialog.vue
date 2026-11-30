<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertTriangle } from '@lucide/vue';

const props = defineProps<{
  humanName: string;
  isPending: boolean;
  open: boolean;
}>();

const emit = defineEmits<{
  confirm: [];
  'update:open': [open: boolean];
}>();

const typed = ref('');
const matched = computed(() => typed.value.trim() === props.humanName);
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="
      (next: boolean) => !props.isPending && emit('update:open', next)
    "
  >
    <DialogContent class="max-w-[95vw] sm:max-w-md">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2 text-destructive">
          <AlertTriangle class="h-4 w-4" aria-hidden="true" />
          删除人员 {{ props.humanName }}
        </DialogTitle>
        <DialogDescription class="break-words">
          删除 Human CR：Matrix
          账号停用并离开全部房间；文件区对象保留。此操作不可撤销。
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-2 py-1">
        <Label for="human-delete-confirm">
          输入 {{ props.humanName }} 以确认删除
        </Label>
        <Input
          id="human-delete-confirm"
          v-model:value="typed"
          :placeholder="props.humanName"
          autocomplete="off"
          :disabled="props.isPending"
        />
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          class="min-h-11"
          :disabled="props.isPending"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button
          variant="destructive"
          class="min-h-11"
          :disabled="!matched || props.isPending"
          @click="emit('confirm')"
        >
          {{ props.isPending ? '删除中…' : '删除' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
