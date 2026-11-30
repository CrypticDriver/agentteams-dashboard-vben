<script setup lang="ts">
import type { ManagerDocKind } from './manager-doc-dialog';

import { computed, ref, watch } from 'vue';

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
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2 } from '@lucide/vue';

import { MANAGER_DOC_META } from './manager-doc-dialog';

const props = defineProps<{
  initial: string;
  kind: ManagerDocKind;
  open: boolean;
  saving: boolean;
}>();

const emit = defineEmits<{
  cancel: [];
  submit: [draft: string];
}>();

const meta = computed(() => MANAGER_DOC_META[props.kind]);
const draft = ref(props.initial);
const confirmOpen = ref(false);
const localError = ref<null | string>(null);

watch(
  () => props.initial,
  (initial) => {
    draft.value = initial;
  },
);

// 每次打开都从当前 spec 重新起稿（取消后重开不留上次未保存的改动）。
watch(
  () => props.open,
  (open) => {
    if (open) {
      draft.value = props.initial;
      localError.value = null;
      confirmOpen.value = false;
    }
  },
);

const changed = computed(() => draft.value !== props.initial);

function requestSave() {
  if (draft.value.trim() === '' && props.initial.trim() !== '') {
    localError.value =
      '空内容无法清除既有值（Controller 仅应用非空值），已保留原值';
    return;
  }
  localError.value = null;
  confirmOpen.value = true;
}

function confirmSave() {
  confirmOpen.value = false;
  emit('submit', draft.value);
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !next && emit('cancel')"
  >
    <DialogContent
      class="flex h-[86vh] max-w-none flex-col gap-0 overflow-hidden p-0 w-[min(96vw,960px)] max-sm:h-[100dvh] max-sm:w-full max-sm:rounded-none"
    >
      <DialogHeader class="shrink-0 border-b px-5 py-3 text-left">
        <DialogTitle>编辑 {{ meta.file }}</DialogTitle>
        <DialogDescription>{{ meta.hint }}</DialogDescription>
      </DialogHeader>

      <div class="min-h-0 flex-1 p-4">
        <textarea
          :aria-label="`${meta.file} 内容`"
          class="h-full min-h-[300px] w-full resize-none rounded-md border bg-background p-3 font-mono text-xs leading-relaxed"
          :value="draft"
          :placeholder="
            props.kind === 'soul'
              ? 'SOUL.md 内容（人格 / 身份定义）'
              : 'AGENTS.md 内容（操作规则 / 纪律）'
          "
          @input="draft = ($event.target as HTMLTextAreaElement).value"
        ></textarea>
      </div>

      <DialogFooter class="shrink-0 border-t px-5 py-3">
        <p
          v-if="localError"
          role="alert"
          class="mr-auto text-xs text-destructive"
        >
          {{ localError }}
        </p>
        <p v-else class="mr-auto text-xs text-muted-foreground">
          {{ draft.length }} 字符{{ changed ? ' · 有未保存修改' : '' }}
        </p>
        <Button variant="outline" @click="emit('cancel')">取消</Button>
        <Button :disabled="!changed || props.saving" @click="requestSave">
          <template v-if="props.saving">
            <Loader2 class="mr-1 size-3.5 animate-spin" aria-hidden="true" />
            保存中…
          </template>
          <template v-else>保存</template>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <AlertDialog
    :open="confirmOpen"
    @update:open="(next: boolean) => (confirmOpen = next)"
  >
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>确认覆盖 {{ meta.file }}？</AlertDialogTitle>
        <AlertDialogDescription>
          保存会整篇覆盖该 Manager 的 {{ meta.file }}，AgentTeams Controller
          将在下次调谐时下发到容器。
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="props.saving">取消</AlertDialogCancel>
        <AlertDialogAction :disabled="props.saving" @click="confirmSave">
          确认保存
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
