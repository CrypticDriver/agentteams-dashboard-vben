<script setup lang="ts">
import type { FileOpTarget } from './files-dialogs';

import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { filesErrorText, needsUnsavedConfirm } from '@/lib/files-model';
import { humanFilesApi, HumanFilesError } from '@/lib/human-files-api';
import { cn } from '@/lib/utils';
import { AlertTriangle, Loader2 } from '@lucide/vue';

import ErrorLine from './files-dialogs-error-line.vue';

const props = defineProps<{
  humanName: string;
  open: boolean;
  target: FileOpTarget | null;
}>();

const emit = defineEmits<{
  saved: [];
  'update:open': [open: boolean];
}>();

const text = ref('');
const baseline = ref('');
const etag = ref<string | undefined>(undefined);
const loading = ref(false);
const busy = ref(false);
const conflict = ref(false);
const error = ref('');

async function load() {
  const target = props.target;
  if (!target) return;
  loading.value = true;
  error.value = '';
  conflict.value = false;
  try {
    const r = await humanFilesApi.readText(props.humanName, target.path);
    text.value = r.text;
    baseline.value = r.text;
    etag.value = r.etag;
  } catch (error_) {
    error.value = filesErrorText(error_);
  } finally {
    loading.value = false;
  }
}

watch(
  [() => props.open, () => props.target?.path],
  ([open]) => {
    if (open && props.target) {
      text.value = '';
      baseline.value = '';
      etag.value = undefined;
      void load();
    }
  },
  { immediate: true },
);

async function save(force: boolean) {
  const target = props.target;
  if (!target) return;
  busy.value = true;
  error.value = '';
  try {
    const r = await humanFilesApi.writeFile(
      props.humanName,
      target.path,
      text.value,
      { ifMatch: force ? undefined : etag.value },
    );
    etag.value = r.etag || undefined;
    baseline.value = text.value;
    conflict.value = false;
    emit('saved');
    emit('update:open', false);
  } catch (error_) {
    if (error_ instanceof HumanFilesError && error_.status === 412) {
      conflict.value = true;
      return;
    }
    error.value = filesErrorText(error_);
  } finally {
    busy.value = false;
  }
}

function requestClose(next: boolean) {
  if (
    !next &&
    needsUnsavedConfirm(text.value, baseline.value) &&
    // oxlint-disable-next-line no-alert -- 原版即 window.confirm，保持同一交互
    !window.confirm('有未保存的修改，确定关闭？')
  ) {
    return;
  }
  emit('update:open', next);
}

function onTextInput(event: Event) {
  text.value = (event.target as HTMLTextAreaElement).value;
}
</script>

<template>
  <Dialog :open="props.open" @update:open="requestClose">
    <DialogContent class="flex max-h-[85vh] flex-col sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>编辑 {{ props.target?.name ?? '' }}</DialogTitle>
        <DialogDescription>
          不超过 1 MiB 的文本文件；保存使用
          If-Match，冲突（412）时选择重新加载或覆盖。
        </DialogDescription>
      </DialogHeader>
      <div
        v-if="conflict"
        role="alert"
        class="flex flex-wrap items-center gap-2 rounded-md border border-status-waiting/40 bg-status-waiting/10 p-2 text-xs"
      >
        <AlertTriangle
          class="size-4 shrink-0 text-status-waiting"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">文件已被他人修改（412）。</span>
        <Button size="sm" variant="outline" @click="load()">重新加载</Button>
        <Button size="sm" variant="destructive" @click="save(true)">
          覆盖保存
        </Button>
      </div>
      <div class="min-h-0 flex-1">
        <p
          v-if="loading"
          class="py-8 text-center text-xs text-muted-foreground"
        >
          加载中…
        </p>
        <textarea
          v-else
          aria-label="文件内容"
          :value="text"
          spellcheck="false"
          :class="
            cn(
              'h-[45vh] w-full resize-none rounded-md border bg-background p-3 font-mono text-xs leading-5',
              'focus-visible:outline-2 focus-visible:outline-primary',
            )
          "
          @input="onTextInput"
        ></textarea>
      </div>
      <ErrorLine :text="error" />
      <DialogFooter>
        <Button variant="ghost" :disabled="busy" @click="requestClose(false)">
          取消
        </Button>
        <Button :disabled="busy || loading" @click="save(false)">
          <Loader2 v-if="busy" class="size-4 animate-spin" aria-hidden="true" />
          保存
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
