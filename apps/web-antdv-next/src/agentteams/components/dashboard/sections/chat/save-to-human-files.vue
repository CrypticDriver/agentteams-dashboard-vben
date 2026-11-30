<script setup lang="ts">
import { computed, ref } from 'vue';

import { atFetch } from '@/core/request';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { humanFilesApi } from '@/lib/human-files-api';
import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { useMatrixStore } from '@/lib/matrix-store';
import { Check, Download, Loader2 } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';

const props = defineProps<{
  filename: string;
  homeserver: string;
  mediaUrl: string;
}>();

const queryClient = useQueryClient();
const sessionUser = useAgentTeamsStore((state) => state.sessionUser);
const userLevel = useAgentTeamsStore((state) => state.userLevel);
const matrix = useMatrixStore();
const userId = computed(() => matrix.value.userId);
const saving = ref(false);
const savedPath = ref('');
const error = ref('');

async function save() {
  const currentUser = sessionUser.value;
  if (saving.value || savedPath.value || !currentUser || !userId.value) return;
  saving.value = true;
  error.value = '';
  try {
    let name = currentUser.startsWith('@')
      ? (currentUser.slice(1).split(':')[0] ?? '')
      : currentUser;
    // Human logins return the verified Human resource name. Global Admin
    // logins may have no Human binding and need an explicit identity check.
    if (userLevel.value >= 3) {
      const humans = await agentteamsApi.listHumans();
      const human = humans.find((human) => human.matrixUserID === userId.value);
      if (!human)
        throw new Error('当前账号的 Human 个人文件区尚未就绪，请稍后重试');
      name = human.name;
    }
    const url = mxcToDownloadUrl(props.mediaUrl, props.homeserver);
    if (!url) throw new Error('附件地址无效');
    // Only the local Matrix proxy receives Matrix credentials.
    const response = await atFetch(url, {
      headers: props.mediaUrl.startsWith('mxc://')
        ? { Authorization: `Bearer ${matrix.value.accessToken}` }
        : {},
    });
    if (!response.ok) throw new Error(`附件读取失败（${response.status}）`);
    const blob = await response.blob();
    const base = props.filename.split(/[\\/]/).pop() || '附件';
    const safeName = base === '.' || base === '..' ? '附件' : base;
    const path = `聊天附件/${Date.now()}-${safeName}`;
    await humanFilesApi.uploadFile(name, path, blob, { fileName: safeName });
    savedPath.value = path;
    await queryClient.invalidateQueries({
      predicate: (query) =>
        (String(query.queryKey[0]).startsWith('human-files') ||
          query.queryKey[0] === 'human-quota') &&
        query.queryKey[1] === name,
    });
  } catch (error_) {
    error.value = `保存到我的 Human 文件区失败：${error_ instanceof Error ? error_.message : '请重试'}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="mt-2 text-xs">
    <button
      type="button"
      :disabled="saving || !!savedPath || !sessionUser || !userId"
      :title="savedPath || '保存到当前账号的 Human 文件区'"
      class="inline-flex items-center gap-1.5 text-primary hover:underline disabled:cursor-default disabled:no-underline"
      @click.stop="void save()"
    >
      <Loader2 v-if="saving" class="size-3.5 animate-spin" aria-hidden="true" />
      <Check v-else-if="savedPath" class="size-3.5" aria-hidden="true" />
      <Download v-else class="size-3.5" aria-hidden="true" />
      {{
        saving ? '正在保存…' : savedPath ? '已保存到我的文件' : '保存到我的文件'
      }}
    </button>
    <p
      v-if="savedPath"
      role="status"
      class="mt-1 break-all text-muted-foreground"
    >
      {{ savedPath }}
    </p>
    <p v-if="error" role="alert" class="mt-1 text-status-failed">{{ error }}</p>
  </div>
</template>
