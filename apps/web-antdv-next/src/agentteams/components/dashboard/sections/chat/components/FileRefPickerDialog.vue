<script setup lang="ts">
import type { StorageObject } from '@/lib/agentteams-api';
import type { FileRef } from '@/lib/file-refs';

import { computed, ref, shallowRef, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTeamFiles, useWorkerFiles } from '@/hooks/use-agentteams-storage';
import { ArrowUp, File as FileIcon, Folder, Loader2 } from '@lucide/vue';

import { computeRefPrefix, parentRefPrefix } from './FileRefPickerDialog';
import PersonalFilePicker from './PersonalFilePicker.vue';

const props = defineProps<{
  /** Browsing context: a Worker's private space or a team's shared space. */
  kind: 'team' | 'worker';
  /** 传不传决定是否出现「我的文件」来源，所以保持函数 prop。 */
  onSendPersonalFile?: (_file: File) => Promise<void> | void;
  open: boolean;
  /** Worker or team name owning the space (empty disables browsing). */
  ownerName: string;
}>();

const emit = defineEmits<{
  confirm: [refs: FileRef[]];
  'update:open': [open: boolean];
}>();

function toFileRef(object: StorageObject): FileRef {
  const name = object.key.split('/').findLast(Boolean) || object.key;
  return { name, key: object.key, size: object.size };
}

function sizeLabel(size: number): string {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : `${(size / 1024 / 1024).toFixed(1)} MB`;
}

const source = ref<'personal' | 'workspace'>(
  props.onSendPersonalFile ? 'personal' : 'workspace',
);
const prefix = ref('');

function ownerFor(kind: 'team' | 'worker'): string {
  return props.open &&
    source.value === 'workspace' &&
    props.kind === kind &&
    props.ownerName
    ? props.ownerName
    : '';
}

const workerQuery = useWorkerFiles(
  () => ownerFor('worker'),
  () => prefix.value || undefined,
);
const teamQuery = useTeamFiles(
  () => ownerFor('team'),
  () => prefix.value || undefined,
);
const objects = computed(() =>
  props.kind === 'worker' ? workerQuery.data.value : teamQuery.data.value,
);
const isLoading = computed(() =>
  props.kind === 'worker'
    ? workerQuery.isLoading.value
    : teamQuery.isLoading.value,
);

const selected = shallowRef<Map<string, FileRef>>(new Map());

watch(
  () => props.open,
  (open) => {
    if (open) {
      prefix.value = '';
      selected.value = new Map();
    }
  },
  { immediate: true },
);

const safeObjects = computed(() =>
  (objects.value ?? []).filter((obj) => !obj.key.includes('//')),
);
const dirs = computed(() => safeObjects.value.filter((o) => o.isPrefix));
const files = computed(() =>
  safeObjects.value
    .filter((o) => !o.isPrefix)
    .map((object) => ({ object, ref: toFileRef(object) })),
);

function navigateInto(prefixKey: string) {
  prefix.value = computeRefPrefix(prefix.value, prefixKey);
}

function navigateUp() {
  prefix.value = parentRefPrefix(prefix.value);
}

function toggleFile(object: StorageObject) {
  const next = new Map(selected.value);
  if (next.has(object.key)) {
    next.delete(object.key);
  } else {
    next.set(object.key, {
      ...toFileRef(object),
      workspace: { kind: props.kind, ownerName: props.ownerName },
    });
  }
  selected.value = next;
}

function close() {
  emit('update:open', false);
}

function handleConfirm() {
  emit('confirm', [...selected.value.values()]);
  close();
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg" data-testid="file-ref-picker">
      <DialogHeader>
        <DialogTitle>选择文件</DialogTitle>
      </DialogHeader>

      <div
        v-if="props.onSendPersonalFile"
        class="flex gap-2"
        aria-label="文件来源"
      >
        <Button
          :variant="source === 'personal' ? 'secondary' : 'ghost'"
          :aria-pressed="source === 'personal'"
          @click="source = 'personal'"
        >
          我的文件
        </Button>
        <Button
          v-if="props.ownerName"
          :variant="source === 'workspace' ? 'secondary' : 'ghost'"
          :aria-pressed="source === 'workspace'"
          @click="source = 'workspace'"
        >
          工作空间
        </Button>
      </div>
      <PersonalFilePicker
        v-if="source === 'personal' && props.onSendPersonalFile"
        :on-send="props.onSendPersonalFile"
        @done="close"
      />
      <template v-else>
        <div class="flex items-center gap-2 text-xs text-muted-foreground">
          <Button
            v-if="prefix"
            variant="ghost"
            size="sm"
            class="h-6 px-2"
            @click="navigateUp"
          >
            <ArrowUp class="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            返回上级
          </Button>
          <span v-else>
            {{ props.kind === 'worker' ? 'Worker' : 'Team' }} 空间根目录
          </span>
          <span class="truncate">{{ prefix || '' }}</span>
        </div>

        <div
          class="max-h-72 overflow-y-auto rounded-md border border-border/60"
        >
          <div
            v-if="isLoading"
            class="flex items-center justify-center py-8 text-muted-foreground"
          >
            <Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
          </div>
          <div
            v-else-if="safeObjects.length === 0"
            class="py-8 text-center text-sm text-muted-foreground"
          >
            {{ props.ownerName ? '此目录暂无文件' : '请先选择 Worker 或 Team' }}
          </div>
          <ul v-else class="divide-y divide-border/40">
            <li v-for="dir in dirs" :key="dir.key">
              <button
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60"
                @click="navigateInto(dir.key)"
              >
                <Folder
                  class="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span class="truncate">
                  {{ dir.key.split('/').findLast(Boolean) || dir.key }}
                </span>
              </button>
            </li>
            <li v-for="file in files" :key="file.object.key">
              <label
                class="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted/60"
              >
                <input
                  type="checkbox"
                  class="accent-primary"
                  :checked="selected.has(file.object.key)"
                  :aria-label="file.ref.name"
                  @change="toggleFile(file.object)"
                />
                <FileIcon
                  class="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span class="truncate">{{ file.ref.name }}</span>
                <span
                  v-if="file.ref.size !== undefined"
                  class="ml-auto shrink-0 text-xs text-muted-foreground"
                >
                  {{ sizeLabel(file.ref.size) }}
                </span>
              </label>
            </li>
          </ul>
        </div>

        <DialogFooter class="items-center">
          <span
            class="mr-auto text-xs text-muted-foreground"
            data-testid="picker-selected-count"
          >
            已选 {{ selected.size }} 个文件
          </span>
          <Button variant="outline" size="sm" @click="close">取消</Button>
          <Button
            size="sm"
            :disabled="selected.size === 0"
            @click="handleConfirm"
          >
            插入引用
          </Button>
        </DialogFooter>
      </template>
    </DialogContent>
  </Dialog>
</template>
