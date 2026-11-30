<script setup lang="ts">
import type { FileOpTarget } from './files-dialogs';

import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { filesErrorText, renamePath } from '@/lib/files-model';
import { Loader2 } from '@lucide/vue';

import ErrorLine from './files-dialogs-error-line.vue';
import DialogShell from './files-dialogs-shell.vue';

const props = defineProps<{
  onSubmit: (_plan: { from: string; to: string }) => Promise<void>;
  open: boolean;
  target: FileOpTarget | null;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const name = ref('');
const error = ref('');
const busy = ref(false);

watch(
  [() => props.open, () => props.target],
  ([open, target]) => {
    if (open && target) {
      name.value = target.name;
      error.value = '';
      busy.value = false;
    }
  },
  { immediate: true },
);

function issueText(issue: string): string {
  if (issue === 'same_name') return '名称未变化';
  if (issue === 'invalid_name') {
    return String.raw`名称非法（不能包含 / 或 \，不能是保留名）`;
  }
  return '路径非法';
}

async function submit() {
  const target = props.target;
  if (!target) return;
  const plan = renamePath(target.path, name.value);
  if (!plan.ok) {
    error.value = issueText(plan.issue);
    return;
  }
  busy.value = true;
  try {
    await props.onSubmit({ from: plan.plan.from, to: plan.plan.to });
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
    title="重命名"
    :description="props.target ? props.target.path : undefined"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-2">
      <Label for="hf-rename">新名称</Label>
      <Input
        id="hf-rename"
        autofocus
        :value="name"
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
        保存
      </Button>
    </template>
  </DialogShell>
</template>
