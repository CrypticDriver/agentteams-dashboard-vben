<script setup lang="ts">
import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useUploadWorkerSkill } from '@/hooks/use-agentteams-worker-skills';
import { AlertCircle, Check, Loader2, Upload } from '@lucide/vue';

/** 技能包分发弹窗（从旧的详情弹窗抽出，现只在抽屉「技能」卡里打开）。 */
const props = defineProps<{
  existingSkills: string[];
  open: boolean;
  workerName: string;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
  uploaded: [];
}>();

const file = ref<File | null>(null);
const dragging = ref(false);
const uploadMutation = useUploadWorkerSkill();

function handleFileChange(event: Event) {
  const next = (event.target as HTMLInputElement).files?.[0];
  if (next) file.value = next;
}

function handleDrop(event: DragEvent) {
  event.preventDefault();
  dragging.value = false;
  const next = event.dataTransfer?.files?.[0];
  if (next) file.value = next;
}

function handleDragOver(event: DragEvent) {
  event.preventDefault();
  dragging.value = true;
}

const result = computed(() => uploadMutation.data.value);
const status = computed(() => {
  if (!result.value) return null;
  if (!result.value.specUpdated) return 'spec-failed';
  return result.value.reloadError ? 'reload-failed' : 'success';
});

function onOpenChange(next: boolean) {
  if (!next) {
    file.value = null;
    uploadMutation.reset();
  }
  emit('update:open', next);
}

async function handleUpload() {
  if (!file.value) return;
  try {
    await uploadMutation.mutateAsync({
      workerName: props.workerName,
      file: file.value,
    });
    file.value = null;
    emit('uploaded');
  } catch {
    // 错误横幅由 uploadMutation.isError 渲染
  }
}
</script>

<template>
  <Dialog :open="props.open" @update:open="onOpenChange">
    <DialogContent class="max-w-[95vw] sm:max-w-md">
      <DialogHeader>
        <DialogTitle>向 {{ props.workerName }} 分发技能包</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-2">
        <div class="space-y-2">
          <label class="text-sm font-medium">技能包 (ZIP) *</label>
          <div
            :class="`relative rounded-md border-2 border-dashed p-6 text-center transition-colors ${
              dragging
                ? 'border-primary bg-primary/5'
                : 'border-dashed border-border hover:border-primary/50'
            }`"
            @dragover="handleDragOver"
            @dragleave="dragging = false"
            @drop="handleDrop"
          >
            <input
              type="file"
              accept=".zip"
              aria-label="技能包 ZIP"
              class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              @change="handleFileChange"
            />
            <div v-if="file" class="flex flex-col items-center gap-2">
              <Check class="h-6 w-6 text-green-500" aria-hidden="true" />
              <p class="text-sm font-medium">{{ file.name }}</p>
              <p class="text-xs text-muted-foreground">
                {{ (file.size / 1024).toFixed(1) }} KB
              </p>
            </div>
            <div v-else class="flex flex-col items-center gap-2">
              <Upload
                class="h-6 w-6 text-muted-foreground"
                aria-hidden="true"
              />
              <p class="text-sm text-muted-foreground">
                拖拽 ZIP 文件到此处，或点击选择
              </p>
              <p class="text-xs text-muted-foreground">
                须包含 SKILL.md（含 name / description 字段）
              </p>
            </div>
          </div>
        </div>

        <div
          v-if="uploadMutation.isError.value"
          class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{{ uploadMutation.error.value?.message ?? '上传失败' }}</p>
        </div>

        <div
          v-if="result && status === 'success'"
          class="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300"
        >
          <Check class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p class="font-medium">{{ result.skillName }}</p>
            <p class="text-xs opacity-80">{{ result.description }}</p>
            <p class="mt-1 text-xs opacity-75">{{ result.note }}</p>
          </div>
        </div>

        <div
          v-if="result && status === 'reload-failed'"
          class="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
        >
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p class="font-medium">技能已就位，但 Worker 重启未确认</p>
            <p class="text-xs opacity-80">
              {{ result.skillName }} · 文件与 spec.skills 已写入
            </p>
            <p class="mt-1 text-xs opacity-75">
              {{
                result.reloadError ??
                '稍后会自动 reload，或手动触发 ensure-ready。'
              }}
            </p>
          </div>
        </div>

        <div
          v-if="result && status === 'spec-failed'"
          class="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
        >
          <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p class="font-medium">技能文件已上传，但声明式分配更新失败</p>
            <p class="text-xs opacity-80">
              {{ result.skillName }} · {{ result.filesCount }} 个文件
            </p>
            <p class="mt-1 text-xs opacity-75">
              {{ result.specError ?? '请稍后重试，或手动刷新 Worker 详情。' }}
            </p>
          </div>
        </div>

        <div v-if="props.existingSkills.length > 0" class="space-y-2">
          <p class="text-sm font-medium">该 Worker 已有技能</p>
          <div class="flex flex-wrap gap-1">
            <Badge
              v-for="skill in props.existingSkills"
              :key="skill"
              variant="secondary"
              class="text-xs"
            >
              {{ skill }}
            </Badge>
          </div>
        </div>
      </div>
      <div class="flex justify-end gap-2">
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button
          :disabled="!file || uploadMutation.isPending.value"
          @click="handleUpload()"
        >
          <template v-if="uploadMutation.isPending.value">
            <Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            上传中...
          </template>
          <template v-else>分发技能</template>
        </Button>
      </div>
    </DialogContent>
  </Dialog>
</template>
