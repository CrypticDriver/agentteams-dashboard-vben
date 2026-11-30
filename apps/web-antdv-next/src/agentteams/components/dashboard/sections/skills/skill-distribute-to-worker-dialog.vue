<script setup lang="ts">
import type {
  DistributeStep,
  WorkerDistributeState,
  WorkerStatus,
} from './skill-distribute-to-worker-dialog';

import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { AlertCircle, Check, Loader2, Send, X } from '@lucide/vue';

import {
  workerStateClass,
  workerStateLabel,
} from './skill-distribute-to-worker-dialog';
import StepItem from './skill-distribute-to-worker-dialog-step-item.vue';

const props = defineProps<{
  open: boolean;
  skillName: string;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const selectedWorkers = ref<string[]>([]);
const step = ref<DistributeStep>('idle');
const error = ref<null | string>(null);
const workerStates = ref<WorkerDistributeState[]>([]);

const { data: workersData } = useWorkers();
const workers = computed(() => workersData.value ?? []);

function handleClose() {
  selectedWorkers.value = [];
  step.value = 'idle';
  error.value = null;
  workerStates.value = [];
  emit('update:open', false);
}

function toggleWorker(workerName: string) {
  selectedWorkers.value = selectedWorkers.value.includes(workerName)
    ? selectedWorkers.value.filter((w) => w !== workerName)
    : [...selectedWorkers.value, workerName];
}

function setWorkerState(
  workerName: string,
  status: WorkerStatus,
  note?: string,
) {
  workerStates.value = workerStates.value.map((s) =>
    s.name === workerName
      ? note === undefined
        ? { ...s, status }
        : { ...s, status, note }
      : s,
  );
}

/**
 * Read the worker's current `spec.skills` straight from the controller so
 * we never lose a concurrent insert made by another Dashboard session. The
 * page-level `useWorkers()` snapshot can be minutes stale and using it
 * here would clobber skills added by another tab.
 */
async function fetchLatestSpecSkills(workerName: string): Promise<string[]> {
  const latest = await agentteamsApi.getWorker(workerName);
  return Array.isArray(latest.skills) ? latest.skills : [];
}

async function handleDistribute() {
  const targets = selectedWorkers.value;
  const skillName = props.skillName;
  const workerList = workers.value;
  if (targets.length === 0) return;

  error.value = null;

  step.value = 'downloading';
  let file: File;
  try {
    try {
      file = await agentteamsApi.downloadSkill(skillName);
    } catch {
      file = await agentteamsApi.downloadNacosSkill(skillName);
    }
  } catch (error_) {
    error.value = error_ instanceof Error ? error_.message : '下载技能失败';
    step.value = 'idle';
    return;
  }

  step.value = 'uploading';
  workerStates.value = targets.map((name) => ({
    name,
    status: 'pending',
  }));

  interface PerWorkerResult {
    uploaded: boolean;
    uploadedSkillName: null | string;
    fileNote: string;
    specUpdated: boolean;
    specError?: string;
  }

  const perWorker: Record<string, PerWorkerResult> = {};
  for (const workerName of targets) {
    const targetWorker = workerList.find((w) => w.name === workerName);
    const result: PerWorkerResult = {
      uploaded: false,
      uploadedSkillName: null,
      fileNote: '',
      specUpdated: false,
    };
    perWorker[workerName] = result;

    setWorkerState(workerName, 'uploading');

    let uploadError: null | string = null;
    let resolvedName: null | string = null;
    let fileNote = '';
    try {
      const res = await agentteamsApi.uploadWorkerSkill(
        workerName,
        file,
        targetWorker?.runtime,
        { restart: false },
      );
      resolvedName = res.skillName;
      fileNote = res.note ?? '上传成功';
      result.uploaded = true;
      result.uploadedSkillName = resolvedName;
      result.fileNote = fileNote;
    } catch (error_) {
      uploadError = error_ instanceof Error ? error_.message : '上传失败';
    }

    // Files are on disk; now extend `spec.skills` idempotently. We must
    // not report "all good" if the controller declined the spec update —
    // the Worker reconciler and AT controller rely on spec.skills matching
    // the on-disk prefix. Re-read the worker's spec before merging so a
    // concurrent dashboard session cannot have its new skills clobbered.
    if (result.uploaded && resolvedName) {
      try {
        const currentSkills = await fetchLatestSpecSkills(workerName);
        if (currentSkills.includes(resolvedName)) {
          result.specUpdated = true;
          setWorkerState(workerName, 'uploading-done', fileNote);
        } else {
          const merged = [...currentSkills, resolvedName];
          await agentteamsApi.updateWorker(workerName, { skills: merged });
          result.specUpdated = true;
          setWorkerState(workerName, 'uploading-done', fileNote);
        }
      } catch (error_) {
        result.specError =
          error_ instanceof Error ? error_.message : 'spec.skills 更新失败';
        setWorkerState(
          workerName,
          'spec-failed',
          `文件已上传，但 spec.skills 更新失败: ${result.specError}`,
        );
        // Continue to the next worker — this one is in a partial state but
        // we must not let it block other workers.
        continue;
      }
    } else if (uploadError) {
      setWorkerState(workerName, 'failed', uploadError ?? '上传失败');
      continue;
    }
  }

  // Restart only workers whose files AND spec.skills are in place. Workers
  // in spec-failed state still have their files on disk, but skipping the
  // restart avoids the controller bouncing them into a state where the
  // on-disk prefix and the spec diverge further.
  step.value = 'restarting';
  const restartable: string[] = [];
  for (const workerName of targets) {
    const r = perWorker[workerName];
    if (r?.uploaded && r.specUpdated) restartable.push(workerName);
  }
  for (const workerName of restartable) {
    setWorkerState(workerName, 'restarting', '重启中...');
    try {
      const restartRes = await agentteamsApi.restartWorker(workerName);
      setWorkerState(workerName, 'done', restartRes.note || '已重启');
    } catch (error_) {
      setWorkerState(
        workerName,
        'failed',
        `文件与 spec.skills 已就绪，但重启失败: ${error_ instanceof Error ? error_.message : 'unknown'}`,
      );
    }
  }

  step.value = 'done';
}

const isRunning = computed(
  () => step.value !== 'idle' && step.value !== 'done',
);

const doneCount = computed(
  () => workerStates.value.filter((s) => s.status === 'done').length,
);
const failedStates = computed(() =>
  workerStates.value.filter((s) => s.status === 'failed'),
);
const specFailedStates = computed(() =>
  workerStates.value.filter((s) => s.status === 'spec-failed'),
);
</script>

<template>
  <Dialog :open="props.open" @update:open="handleClose">
    <DialogContent class="sm:max-w-md max-w-[95vw]">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <Send class="h-5 w-5" aria-hidden="true" />
          分发技能到 Worker
        </DialogTitle>
      </DialogHeader>

      <div class="space-y-4 py-4">
        <div class="p-3 rounded-md bg-muted/50 border">
          <p class="text-xs text-muted-foreground">技能</p>
          <p class="font-mono font-medium">{{ props.skillName }}</p>
        </div>

        <div class="space-y-2">
          <label class="text-sm font-medium">
            目标 Worker * ({{ selectedWorkers.length }} 个已选)
          </label>
          <div v-if="isRunning" class="space-y-1 max-h-48 overflow-y-auto">
            <div
              v-for="ws in workerStates"
              :key="ws.name"
              class="flex items-center justify-between px-3 py-1.5 rounded border text-sm"
            >
              <span class="font-mono">{{ ws.name }}</span>
              <span
                :class="`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${workerStateClass(ws.status)}`"
              >
                {{ workerStateLabel(ws.status) }}
              </span>
            </div>
          </div>
          <div
            v-else
            class="max-h-48 overflow-y-auto rounded-md border divide-y"
          >
            <p
              v-if="workers.length === 0"
              class="p-3 text-sm text-muted-foreground"
            >
              暂无可用的 Worker
            </p>
            <button
              v-for="w in workers"
              :key="w.name"
              type="button"
              :class="`w-full flex items-center justify-between px-3 py-2 text-sm text-left hover:bg-muted/50 transition-colors ${selectedWorkers.includes(w.name) ? 'bg-primary/5' : ''}`"
              @click="toggleWorker(w.name)"
            >
              <div>
                <span class="font-mono">{{ w.name }}</span>
                <span
                  class="text-muted-foreground ml-2 text-xs"
                  v-text="`(${w.runtime})`"
                ></span>
              </div>
              <Check
                v-if="selectedWorkers.includes(w.name)"
                class="h-4 w-4 text-primary"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        <div
          v-if="isRunning"
          class="space-y-2 p-3 rounded-md border bg-muted/30"
        >
          <StepItem
            label="下载技能包"
            :active-step="step"
            step-key="downloading"
          />
          <StepItem
            :label="`上传到 ${selectedWorkers.length} 个 Worker`"
            :active-step="step"
            step-key="uploading"
          />
          <StepItem
            label="重启 Worker"
            :active-step="step"
            step-key="restarting"
          />
        </div>

        <div
          v-if="error"
          class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
        >
          <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{{ error }}</p>
        </div>

        <div v-if="step === 'done'" class="space-y-2">
          <div
            class="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300"
          >
            <Check class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              技能 "{{ props.skillName }}" 已分发到 {{ doneCount }} 个 Worker{{
                failedStates.length > 0
                  ? `，${failedStates.length} 个失败`
                  : ''
              }}{{
                specFailedStates.length > 0
                  ? `，${specFailedStates.length} 个部分失败`
                  : ''
              }}
            </p>
          </div>
          <div
            v-if="failedStates.length > 0 || specFailedStates.length > 0"
            class="space-y-1"
          >
            <div
              v-for="s in [...specFailedStates, ...failedStates]"
              :key="s.name"
              :class="`flex items-center gap-2 px-3 py-1 rounded border text-sm ${
                s.status === 'spec-failed'
                  ? 'border-amber-200 text-amber-700 bg-amber-50 dark:bg-amber-950'
                  : 'border-red-200 text-red-600'
              }`"
            >
              <X class="h-3 w-3" aria-hidden="true" />
              <span class="font-mono">{{ s.name }}</span>
              <span class="text-xs opacity-75">{{ s.note }}</span>
            </div>
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" @click="handleClose">
          {{ step === 'done' ? '关闭' : '取消' }}
        </Button>
        <Button v-if="step === 'done'" @click="handleClose">完成</Button>
        <Button
          v-else
          :disabled="selectedWorkers.length === 0 || isRunning"
          @click="handleDistribute"
        >
          <template v-if="isRunning">
            <Loader2 class="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            {{
              step === 'downloading'
                ? '下载中...'
                : step === 'uploading'
                  ? '上传中...'
                  : '重启中...'
            }}
          </template>
          <template v-else>
            {{ `分发到 ${selectedWorkers.length || ''} 个 Worker` }}
          </template>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
