<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import { computed, ref, shallowRef } from 'vue';

import { Button } from '@/components/ui/button';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  entryDisplayName,
  entryRelPath,
  humanFilesApi,
  joinHumanDir,
  parentHumanDir,
} from '@/lib/human-files-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { File as FileIcon, Folder, Loader2 } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

const props = defineProps<{
  /** 返回值会被等待（上传完成后才关闭），所以保持函数 prop。 */
  onSend: (_file: File) => Promise<void> | void;
}>();

const emit = defineEmits<{ done: [] }>();

const sessionUser = useAgentTeamsStore((state) => state.sessionUser);
const userLevel = useAgentTeamsStore((state) => state.userLevel);
const userId = useMatrixStore((state) => state.userId);
const dir = ref('');
const selected = shallowRef<HumanFileEntry | null>(null);
const sending = ref(false);
const error = ref('');

const identity = useQuery({
  queryKey: computed(() => [
    'chat-personal-human',
    sessionUser.value,
    userId.value,
    userLevel.value,
  ]),
  enabled: computed(() => !!sessionUser.value && !!userId.value),
  queryFn: async () => {
    const user = sessionUser.value ?? '';
    if (userLevel.value < 3) {
      return user.startsWith('@') ? (user.slice(1).split(':')[0] ?? '') : user;
    }
    const humans = await agentteamsApi.listHumans();
    const human = humans.find((item) => item.matrixUserID === userId.value);
    if (!human) throw new Error('当前账号的个人文件区尚未就绪');
    return human.name;
  },
  retry: false,
});
const listing = useQuery({
  queryKey: computed(() => ['human-files', identity.data.value, dir.value]),
  queryFn: () =>
    humanFilesApi.listDirectory(identity.data.value ?? '', dir.value),
  enabled: computed(() => !!identity.data.value),
  retry: false,
});

function changeDir(path: string) {
  dir.value = path;
  selected.value = null;
  error.value = '';
}

async function send() {
  const entry = selected.value;
  const owner = identity.data.value;
  if (!entry || !owner || sending.value) return;
  sending.value = true;
  error.value = '';
  try {
    const path = entry.path ?? joinHumanDir(dir.value, entry.name);
    const blob = await humanFilesApi.download(owner, path, {
      size: entry.size,
    });
    await props.onSend(
      new File([blob], entryDisplayName(entry), {
        type: blob.type || 'application/octet-stream',
      }),
    );
    emit('done');
  } catch (error_) {
    error.value =
      error_ instanceof Error ? error_.message : '文件发送失败，请重试';
  } finally {
    sending.value = false;
  }
}

const loadError = computed(() => identity.error.value || listing.error.value);
const entries = computed(() => listing.data.value?.entries);

function retry() {
  if (identity.error.value) void identity.refetch();
  else void listing.refetch();
}
</script>

<template>
  <div class="space-y-3">
    <p class="text-xs text-muted-foreground">
      选中的文件将作为附件发送到当前会话，接收方可以下载。
    </p>
    <div class="flex items-center gap-2 text-xs text-muted-foreground">
      <Button
        v-if="dir"
        variant="ghost"
        size="sm"
        :disabled="sending"
        @click="changeDir(parentHumanDir(dir))"
      >
        返回上级
      </Button>
      <span class="truncate">我的文件 / {{ dir }}</span>
    </div>
    <div v-if="loadError" role="alert" class="text-sm text-status-failed">
      {{ loadError.message
      }}<Button variant="ghost" size="sm" @click="retry">重试</Button>
    </div>
    <p v-else-if="!sessionUser || !userId" role="status">
      请先登录后选择个人文件
    </p>
    <p
      v-else-if="identity.isLoading.value || listing.isLoading.value"
      role="status"
      class="flex items-center gap-2 text-sm"
    >
      <Loader2
        class="size-4 animate-spin"
        aria-hidden="true"
      />正在加载我的文件…
    </p>
    <ul
      v-else
      class="max-h-72 divide-y divide-border/40 overflow-y-auto rounded-md border border-border/60"
    >
      <li
        v-if="entries?.length === 0"
        class="p-6 text-center text-sm text-muted-foreground"
      >
        此目录暂无文件
      </li>
      <li v-for="entry in entries" :key="entryRelPath(entry)">
        <button
          v-if="entry.type === 'directory'"
          type="button"
          :disabled="sending"
          class="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
          @click="changeDir(entry.path ?? joinHumanDir(dir, entry.name))"
        >
          <Folder class="size-4" aria-hidden="true" />{{
            entryDisplayName(entry)
          }}
        </button>
        <label
          v-else
          class="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-muted"
        >
          <input
            type="radio"
            name="personal-file"
            :aria-label="entryDisplayName(entry)"
            :disabled="sending"
            :checked="selected === entry"
            @change="selected = entry"
          />
          <FileIcon class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ entryDisplayName(entry) }}</span>
        </label>
      </li>
    </ul>
    <p v-if="error" role="alert" class="text-sm text-status-failed">
      {{ error }}
    </p>
    <div class="flex justify-end">
      <Button :disabled="!selected || sending" @click="send()">
        {{ sending ? '正在发送…' : '发送到当前会话' }}
      </Button>
    </div>
  </div>
</template>
