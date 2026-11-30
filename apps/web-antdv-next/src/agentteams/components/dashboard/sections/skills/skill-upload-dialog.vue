<script setup lang="ts">
import type { SkillEntry } from '@/lib/skill-center-types';

import { computed, ref } from 'vue';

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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCreateSkill } from '@/hooks/use-skill-center';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Loader2,
  Upload,
} from '@lucide/vue';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  conflict: [skill: SkillEntry];
  success: [skill: SkillEntry];
  'update:open': [open: boolean];
}>();

const file = ref<File | null>(null);
const dragging = ref(false);
const preview = ref<null | { description: string; name: string }>(null);
const parsing = ref(false);
const parseError = ref<null | string>(null);
const conflictSkill = ref<null | SkillEntry>(null);

const {
  mutateAsync,
  isPending,
  isError,
  error: createError,
} = useCreateSkill();

function handleFileChange(event: Event) {
  const f = (event.target as HTMLInputElement).files?.[0];
  if (f) {
    file.value = f;
    preview.value = null;
  }
}

function handleDrop(event: DragEvent) {
  event.preventDefault();
  dragging.value = false;
  const f = event.dataTransfer?.files?.[0];
  if (f) {
    file.value = f;
    preview.value = null;
  }
}

async function handleParse() {
  if (!file.value) return;
  parsing.value = true;
  parseError.value = null;
  try {
    const bytes = new Uint8Array(await file.value.arrayBuffer());
    const { parseSkillPackage } = await import('@/lib/skill-package');
    const parsed = parseSkillPackage(bytes);
    preview.value = { name: parsed.skillName, description: parsed.description };
  } catch (error) {
    parseError.value =
      error instanceof Error ? error.message : '技能包格式无效';
    preview.value = null;
  } finally {
    parsing.value = false;
  }
}

async function handleUpload(overwrite = false) {
  if (!file.value) return;
  try {
    const result = await mutateAsync({ file: file.value, overwrite });
    if (result.conflict) {
      conflictSkill.value = result as SkillEntry;
      emit('conflict', result as SkillEntry);
    } else {
      emit('success', result);
    }
  } catch {
    // Error handled by mutation
  }
}

async function handleOverwriteConfirm() {
  conflictSkill.value = null;
  await handleUpload(true);
}

function handleClose() {
  file.value = null;
  preview.value = null;
  parseError.value = null;
  conflictSkill.value = null;
  emit('update:open', false);
}

const isReady = computed(
  () => !!file.value && !!preview.value && !isPending.value,
);
</script>

<template>
  <Dialog :open="props.open" @update:open="handleClose">
    <DialogContent class="sm:max-w-lg max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>上传技能包</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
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
              <Button
                variant="outline"
                size="sm"
                class="mt-2 relative z-10"
                :disabled="parsing"
                @click="handleParse"
              >
                <Loader2
                  v-if="parsing"
                  class="h-4 w-4 mr-1 animate-spin"
                  aria-hidden="true"
                />
                <template v-else>解析预览</template>
              </Button>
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
          v-if="parseError"
          class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{{ parseError }}</p>
        </div>

        <div v-if="preview" class="space-y-2 p-3 rounded-md bg-muted/50">
          <div class="flex items-center gap-2">
            <Badge variant="secondary">技能名称</Badge>
            <span class="font-mono text-sm">{{ preview.name }}</span>
          </div>
          <div class="flex items-start gap-2">
            <Badge variant="secondary">描述</Badge>
            <span class="text-sm text-muted-foreground">
              {{ preview.description }}
            </span>
          </div>
        </div>

        <div
          v-if="isError"
          class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{{ createError?.message ?? '上传失败' }}</p>
        </div>
      </div>

      <DialogFooter class="gap-2 sm:gap-0">
        <Button variant="outline" @click="handleClose">取消</Button>
        <Button :disabled="!isReady || isPending" @click="handleUpload(false)">
          <template v-if="isPending">
            <Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            上传中...
          </template>
          <template v-else>上传</template>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <AlertDialog
    :open="!!conflictSkill"
    @update:open="(next: boolean) => !next && (conflictSkill = null)"
  >
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle class="flex items-center gap-2">
          <AlertTriangle class="h-5 w-5 text-amber-500" aria-hidden="true" />
          技能已存在
        </AlertDialogTitle>
        <AlertDialogDescription class="space-y-2">
          <p>
            技能
            <span class="font-mono font-medium text-foreground">{{
              conflictSkill?.name
            }}</span>
            已存在{{
              conflictSkill?.version ? `（版本 ${conflictSkill.version}）` : ''
            }}。
          </p>
          <p>上传新版本将覆盖已有技能的所有文件。是否继续？</p>
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel @click="conflictSkill = null">
          取消
        </AlertDialogCancel>
        <AlertDialogAction @click="handleOverwriteConfirm">
          覆盖上传
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
