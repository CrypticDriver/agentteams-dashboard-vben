<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MAX_PATHS_PER_RULE, validateAccessPath } from '@/lib/workspace-access';
import { FolderOpen, X } from '@lucide/vue';

import DirectoryPickerDialog from './directory-picker-dialog.vue';
import { pathProblemText } from './human-workspace-access-dialog';

const props = defineProps<{
  disabled: boolean;
  humanName: string;
  paths: string[];
}>();

const emit = defineEmits<{
  change: [next: string[]];
}>();

const input = ref('');
const hint = ref('');
const pickerOpen = ref(false);

const atLimit = computed(() => props.paths.length >= MAX_PATHS_PER_RULE);

function add() {
  const path = input.value.trim();
  if (!path) return;
  if (props.paths.includes(path)) {
    hint.value = '该路径已在列表中';
    return;
  }
  const problem = validateAccessPath(path);
  if (problem) {
    hint.value = pathProblemText(problem);
    return;
  }
  if (atLimit.value) return;
  emit('change', [...props.paths, path]);
  input.value = '';
  hint.value = '';
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault();
    add();
  }
}
</script>

<template>
  <div class="space-y-1.5">
    <div class="flex flex-wrap items-center gap-1.5">
      <span
        v-for="(path, index) in props.paths"
        :key="`${path}-${index}`"
        class="inline-flex min-h-11 max-w-full items-center gap-1 rounded-md border bg-muted/40 px-1.5 py-0.5 font-mono text-xs sm:min-h-6"
      >
        <span class="min-w-0 break-all">{{ path }}</span>
        <button
          type="button"
          class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:size-4"
          :aria-label="`移除路径 ${path}`"
          :disabled="props.disabled"
          @click="
            emit(
              'change',
              props.paths.filter((_, i) => i !== index),
            )
          "
        >
          <X class="h-3 w-3" aria-hidden="true" />
        </button>
      </span>
      <span
        v-if="props.paths.length === 0"
        class="text-xs text-muted-foreground"
      >
        未配置路径
      </span>
    </div>
    <div class="flex flex-wrap items-center gap-1.5">
      <Input
        :value="input"
        placeholder="添加路径（支持 * 和 **）"
        aria-label="添加路径"
        class="min-w-[160px] flex-1"
        :disabled="props.disabled || atLimit"
        @update:value="
          (value: string) => {
            input = value;
            hint = '';
          }
        "
        @keydown="onKeyDown"
      />
      <Button
        variant="outline"
        class="min-h-11"
        aria-label="浏览目录"
        title="浏览目录"
        :disabled="props.disabled || atLimit"
        @click="pickerOpen = true"
      >
        <FolderOpen class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        浏览…
      </Button>
      <Button
        variant="outline"
        class="min-h-11"
        :disabled="props.disabled || atLimit || input.trim() === ''"
        @click="add"
      >
        添加
      </Button>
    </div>
    <p v-if="hint" role="alert" class="text-xs text-destructive">
      {{ hint }}
    </p>
    <p v-if="atLimit" class="text-xs text-status-waiting">
      每规则至多 {{ MAX_PATHS_PER_RULE }} 条路径，已达上限。
    </p>
    <DirectoryPickerDialog
      v-if="pickerOpen"
      open
      :human-name="props.humanName"
      @update:open="(next: boolean) => !next && (pickerOpen = false)"
      @pick="
        (path: string) => {
          input = path;
          hint = '';
        }
      "
    />
  </div>
</template>
