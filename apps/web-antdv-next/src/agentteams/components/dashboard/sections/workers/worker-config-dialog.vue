<script setup lang="ts">
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const props = defineProps<{
  error: null | string;
  isPending: boolean;
  open: boolean;
  value: string;
}>();

const emit = defineEmits<{
  apply: [];
  'update:open': [open: boolean];
  'update:value': [next: string];
}>();

const PLACEHOLDER =
  '{"name": "worker-x", "runtime": "openclaw", "model": "gpt-4"}';

function cancel() {
  emit('update:open', false);
  emit('update:value', '');
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-2xl max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>JSON 应用</DialogTitle>
      </DialogHeader>
      <div class="space-y-3 py-4">
        <Label>粘贴 Worker JSON 配置</Label>
        <Textarea
          :value="props.value"
          :placeholder="PLACEHOLDER"
          :rows="12"
          class="font-mono text-xs"
          @update:value="emit('update:value', $event)"
        />
        <p v-if="props.error" class="text-xs text-red-500">{{ props.error }}</p>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="cancel">取消</Button>
        <Button
          :disabled="props.isPending || !props.value.trim()"
          @click="emit('apply')"
        >
          {{ props.isPending ? '创建中...' : '应用' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
