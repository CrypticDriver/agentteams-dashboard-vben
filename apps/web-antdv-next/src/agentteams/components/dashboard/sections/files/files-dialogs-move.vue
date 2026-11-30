<script setup lang="ts">
import type { FileOpTarget } from './files-dialogs';

import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { filesErrorText, movePath } from '@/lib/files-model';
import { Loader2 } from '@lucide/vue';

import ErrorLine from './files-dialogs-error-line.vue';
import DialogShell from './files-dialogs-shell.vue';

const props = defineProps<{
  currentDir: string;
  knownDirs: readonly string[];
  onSubmit: (_plan: { from: string; to: string }) => Promise<void>;
  open: boolean;
  target: FileOpTarget | null;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const dir = ref('');
const error = ref('');
const busy = ref(false);

watch(
  [() => props.open, () => props.target, () => props.currentDir],
  ([open, target, currentDir]) => {
    if (open && target) {
      dir.value = currentDir;
      error.value = '';
      busy.value = false;
    }
  },
  { immediate: true },
);

function issueText(issue: string): string {
  if (issue === 'into_self') return '不能移动到自身或自身的子目录';
  if (issue === 'same_dir') return '目标与当前位置相同';
  return '路径非法（禁止 ../ 与绝对路径）';
}

async function submit() {
  const target = props.target;
  if (!target) return;
  const plan = movePath(target.path, dir.value, { isDir: target.isDir });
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
  dir.value = value;
  error.value = '';
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') void submit();
}
</script>

<template>
  <DialogShell
    :open="props.open"
    title="移动到"
    :description="
      props.target ? `将 ${props.target.name} 移动到目标目录` : undefined
    "
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-2">
      <Label for="hf-move">目标目录（留空 = 根目录）</Label>
      <Input
        id="hf-move"
        autofocus
        :value="dir"
        list="hf-move-dirs"
        placeholder="docs/archive"
        @update:value="onInput"
        @keydown="onKeydown"
      />
      <datalist id="hf-move-dirs">
        <option v-for="d in props.knownDirs" :key="d" :value="d"></option>
      </datalist>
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
      <Button :disabled="busy" @click="submit()">
        <Loader2 v-if="busy" class="size-4 animate-spin" aria-hidden="true" />
        移动
      </Button>
    </template>
  </DialogShell>
</template>
