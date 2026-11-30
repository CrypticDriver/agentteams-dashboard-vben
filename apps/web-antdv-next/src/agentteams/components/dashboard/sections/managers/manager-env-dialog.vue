<script setup lang="ts">
import { ref, watch } from 'vue';

import WorkerEnvEditor from '@/components/dashboard/sections/workers/worker-env-editor.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const props = defineProps<{
  managerName: string;
  open: boolean;
  saving: boolean;
  value: Record<string, string>;
}>();

const emit = defineEmits<{
  cancel: [];
  submit: [env: Record<string, string>];
}>();

const draft = ref<Record<string, string>>(props.value);
const valid = ref(true);

watch(
  () => props.managerName,
  () => {
    draft.value = props.value;
  },
);

// 每次打开都从当前 spec 重新起稿（取消后重开不留上次未保存的改动）。
watch(
  () => props.open,
  (open) => {
    if (open) {
      draft.value = props.value;
      valid.value = true;
    }
  },
);
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !next && emit('cancel')"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Env 配置 - {{ props.managerName }}</DialogTitle>
        <DialogDescription>
          每行一个环境变量；保存为整表替换（清空全部 = 保存空表）。
        </DialogDescription>
      </DialogHeader>

      <div class="max-h-[60vh] overflow-y-auto py-2">
        <WorkerEnvEditor
          :value="props.value"
          @update:value="(env: Record<string, string>) => (draft = env)"
          @validity-change="(next: boolean) => (valid = next)"
        />
      </div>

      <DialogFooter>
        <Button variant="outline" @click="emit('cancel')">取消</Button>
        <Button
          :disabled="props.saving || !valid"
          @click="emit('submit', draft)"
        >
          {{ props.saving ? '保存中…' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
