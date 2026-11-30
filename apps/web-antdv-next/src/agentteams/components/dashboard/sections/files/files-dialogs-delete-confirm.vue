<script setup lang="ts">
import type { FileOpTarget } from './files-dialogs';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { filesErrorText } from '@/lib/files-model';
import { AlertTriangle, Loader2 } from '@lucide/vue';

import ErrorLine from './files-dialogs-error-line.vue';
import DialogShell from './files-dialogs-shell.vue';

const props = withDefaults(
  defineProps<{
    count?: number;
    onConfirm: (_purge: boolean) => Promise<void>;
    open: boolean;
    target: FileOpTarget | null;
  }>(),
  { count: 1 },
);

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const soft = ref(true);
const busy = ref(false);
const error = ref('');

watch(
  () => props.open,
  (open) => {
    if (open) {
      soft.value = true;
      busy.value = false;
      error.value = '';
    }
  },
  { immediate: true },
);

const title = computed(() =>
  props.count > 1 ? `删除 ${props.count} 项` : '删除文件',
);

async function submit() {
  busy.value = true;
  try {
    await props.onConfirm(props.count > 1 ? true : soft.value);
    emit('update:open', false);
  } catch (error_) {
    error.value = filesErrorText(error_);
  } finally {
    busy.value = false;
  }
}

function onSoftChange(event: Event) {
  soft.value = (event.target as HTMLInputElement).checked;
}
</script>

<template>
  <DialogShell
    :open="props.open"
    :title="title"
    :description="props.target ? props.target.path : undefined"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-3">
      <label class="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          class="size-4 accent-primary"
          :checked="soft"
          :disabled="props.count > 1"
          @change="onSoftChange"
        />
        移入回收站（可恢复）
      </label>
      <p
        v-if="!soft && props.count === 1"
        class="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
      >
        <AlertTriangle class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        将立即彻底删除，不可恢复。
      </p>
      <p v-if="props.count > 1" class="text-xs text-muted-foreground">
        批量删除统一移入回收站；目录会被跳过并提示。
      </p>
      <ErrorLine :text="error" />
    </div>
    <template #footer>
      <Button
        variant="ghost"
        :disabled="busy"
        @click="emit('update:open', false)"
      >
        取消
      </Button>
      <Button variant="destructive" :disabled="busy" @click="submit()">
        <Loader2 v-if="busy" class="size-4 animate-spin" aria-hidden="true" />
        删除
      </Button>
    </template>
  </DialogShell>
</template>
