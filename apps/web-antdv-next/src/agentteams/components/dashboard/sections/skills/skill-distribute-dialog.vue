<script setup lang="ts">
import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  useUploadWorkerSkill,
  useWorkerSkills,
} from '@/hooks/use-agentteams-worker-skills';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { AlertCircle, Check, Loader2, Upload } from '@lucide/vue';

const props = defineProps<{
  dialogOpen: boolean;
}>();

const emit = defineEmits<{ 'update:dialogOpen': [open: boolean] }>();

const selectedWorker = ref('');
const file = ref<File | null>(null);
const dragging = ref(false);

const { data: workersData } = useWorkers();
const workers = computed(() => workersData.value ?? []);
const { data: currentSkillsData } = useWorkerSkills(() => selectedWorker.value);
const currentSkills = computed(() => currentSkillsData.value ?? []);
const {
  mutateAsync,
  isPending,
  isError,
  isSuccess,
  error: uploadError,
  data: uploadData,
} = useUploadWorkerSkill();

function handleFileChange(event: Event) {
  const f = (event.target as HTMLInputElement).files?.[0];
  if (f) file.value = f;
}

function handleDrop(event: DragEvent) {
  event.preventDefault();
  dragging.value = false;
  const f = event.dataTransfer?.files?.[0];
  if (f) file.value = f;
}

async function handleUpload() {
  if (!selectedWorker.value || !file.value) return;
  await mutateAsync({ workerName: selectedWorker.value, file: file.value });
}

function handleClose() {
  selectedWorker.value = '';
  file.value = null;
  emit('update:dialogOpen', false);
}

const isReady = computed(
  () => !!selectedWorker.value && !!file.value && !isPending.value,
);
</script>

<template>
  <Dialog :open="props.dialogOpen" @update:open="handleClose">
    <DialogContent class="sm:max-w-lg max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>向 Worker 分发技能包</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <label class="text-sm font-medium">选择 Worker *</label>
          <select
            class="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            :value="selectedWorker"
            @change="
              (event: Event) =>
                (selectedWorker = (event.target as HTMLSelectElement).value)
            "
          >
            <option value="">-- 选择 Worker --</option>
            <option v-for="w in workers" :key="w.name" :value="w.name">
              {{ w.name }}
            </option>
          </select>
        </div>

        <div class="space-y-2">
          <label class="text-sm font-medium">技能包 (ZIP) *</label>
          <div
            :class="`relative rounded-md border-2 border-dashed p-6 text-center transition-colors ${
              dragging
                ? 'border-primary bg-primary/5'
                : 'border-dashed border-border hover:border-primary/50'
            }`"
            @dragover="
              (event: DragEvent) => {
                event.preventDefault();
                dragging = true;
              }
            "
            @dragleave="dragging = false"
            @drop="handleDrop"
          >
            <input
              type="file"
              accept=".zip"
              class="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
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
          v-if="isError"
          class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{{ uploadError?.message ?? '上传失败' }}</p>
        </div>

        <template v-if="isSuccess && uploadData">
          <div
            v-if="uploadData.specUpdated && !uploadData.reloadError"
            class="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300"
          >
            <Check class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p class="font-medium">{{ uploadData.skillName }}</p>
              <p class="text-xs opacity-80">{{ uploadData.description }}</p>
              <p class="text-xs opacity-75 mt-1">{{ uploadData.note }}</p>
            </div>
          </div>
          <div
            v-else-if="uploadData.specUpdated"
            class="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
          >
            <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p class="font-medium">技能已就位，但 Worker 重启未确认</p>
              <p class="text-xs opacity-80">
                {{ uploadData.skillName }} · 文件与 spec.skills 已写入
              </p>
              <p class="text-xs opacity-75 mt-1">
                {{
                  uploadData.reloadError ??
                  '稍后会自动 reload，或手动触发 ensure-ready。'
                }}
              </p>
            </div>
          </div>
          <div
            v-else
            class="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300"
          >
            <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p class="font-medium">技能文件已上传，但声明式分配更新失败</p>
              <p class="text-xs opacity-80">
                {{ uploadData.skillName }} · {{ uploadData.filesCount }} 个文件
              </p>
              <p class="text-xs opacity-75 mt-1">
                {{
                  uploadData.specError ?? '请稍后重试，或手动刷新 Worker 详情。'
                }}
              </p>
            </div>
          </div>
        </template>

        <div
          v-if="selectedWorker && currentSkills.length > 0"
          class="space-y-2"
        >
          <p class="text-sm font-medium">该 Worker 已有技能</p>
          <div class="flex flex-wrap gap-1">
            <Badge
              v-for="s in currentSkills"
              :key="s"
              variant="secondary"
              class="text-xs"
            >
              {{ s }}
            </Badge>
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" @click="handleClose">取消</Button>
        <Button :disabled="!isReady || isPending" @click="handleUpload">
          <template v-if="isPending">
            <Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            上传中...
          </template>
          <template v-else>分发技能</template>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
