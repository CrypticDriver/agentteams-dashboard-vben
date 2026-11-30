<script setup lang="ts">
import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { filesErrorText, validateFileName } from '@/lib/files-model';
import { Loader2 } from '@lucide/vue';

import ErrorLine from './files-dialogs-error-line.vue';
import DialogShell from './files-dialogs-shell.vue';

const props = defineProps<{
  onCreate: (_name: string) => Promise<void>;
  open: boolean;
  targetDir: string;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const name = ref('');
const error = ref('');
const busy = ref(false);

watch(
  () => props.open,
  (open) => {
    if (open) {
      name.value = '';
      error.value = '';
      busy.value = false;
    }
  },
  { immediate: true },
);

async function submit() {
  const valid = validateFileName(name.value);
  if (!valid.ok) {
    error.value =
      valid.issue === 'reserved'
        ? '该名称为系统保留名'
        : '名称不能包含 / 或 \\';
    return;
  }
  busy.value = true;
  try {
    await props.onCreate(valid.path);
    emit('update:open', false);
  } catch (error_) {
    error.value = filesErrorText(error_);
  } finally {
    busy.value = false;
  }
}

function onInput(value: string) {
  name.value = value;
  error.value = '';
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') void submit();
}
</script>

<template>
  <DialogShell
    :open="props.open"
    title="新建文件夹"
    :description="
      props.targetDir
        ? `目标位置：${props.targetDir}/`
        : '目标位置：我的文件（根目录）'
    "
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-2">
      <Label for="hf-new-folder">文件夹名称</Label>
      <Input
        id="hf-new-folder"
        autofocus
        :value="name"
        placeholder="例如 docs"
        @update:value="onInput"
        @keydown="onKeydown"
      />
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
      <Button :disabled="busy || !name.trim()" @click="submit()">
        <Loader2 v-if="busy" class="size-4 animate-spin" aria-hidden="true" />
        创建
      </Button>
    </template>
  </DialogShell>
</template>
