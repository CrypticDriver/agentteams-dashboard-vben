<script setup lang="ts">
import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUpdateCheck } from '@/hooks/use-update-check';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
} from '@lucide/vue';

/**
 * 「设置 → 更新」tab: shows the page's own build identity and runs the
 * manual update check (stale-page detection + upstream release advisory).
 * Admins (dashboard level 3 = CR L1) additionally get the in-app hot patch
 * action — download the latest release bundle, hot-swap the app files, and
 * let the supervisor restart the process, with the page polling until the
 * new build is live.
 */
const {
  state,
  check,
  applyUpdate,
  updateContainer,
  pageBuildId,
  pageBuiltAt,
  pageVersion,
} = useUpdateCheck();
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const isAdmin = computed(() => userLevel.value >= 3);

function formatTime(value: string): string {
  return new Date(value).toLocaleString('zh-CN');
}
</script>

<template>
  <div class="space-y-5 py-4">
    <div class="space-y-1.5">
      <p class="text-sm font-medium">当前版本</p>
      <div
        class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
      >
        <Badge variant="outline" class="font-mono text-xs">
          v{{ pageVersion }}
        </Badge>
        <Badge variant="outline" class="font-mono text-xs">
          {{ pageBuildId.slice(0, 16) }}
        </Badge>
        <span v-if="pageBuiltAt">构建于 {{ formatTime(pageBuiltAt) }}</span>
      </div>
    </div>

    <div class="space-y-3">
      <Button size="sm" :disabled="state.phase === 'checking'" @click="check()">
        <Loader2
          v-if="state.phase === 'checking'"
          class="w-4 h-4 mr-1.5 animate-spin"
          aria-hidden="true"
        />
        <RefreshCw v-else class="w-4 h-4 mr-1.5" aria-hidden="true" />
        检查更新
      </Button>

      <p
        v-if="state.phase === 'uptodate'"
        class="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400"
      >
        <CheckCircle2 class="w-4 h-4" aria-hidden="true" />
        已是最新版本
      </p>

      <div
        v-if="state.phase === 'update-available'"
        class="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3"
      >
        <p class="flex items-center gap-1.5 text-sm font-medium">
          <ArrowUpCircle class="w-4 h-4 text-amber-500" aria-hidden="true" />
          发现新版本{{
            state.serverVersion ? ` v${state.serverVersion}` : ''
          }}，页面需要刷新追平
        </p>
        <p class="text-xs break-all text-muted-foreground font-mono">
          服务器构建号：{{ state.serverBuildId.slice(0, 16)
          }}{{ state.builtAt ? ` · ${formatTime(state.builtAt)}` : '' }}
        </p>
        <Button size="sm" @click="applyUpdate()">
          <Download class="w-4 h-4 mr-1.5" aria-hidden="true" />
          立即更新
        </Button>
      </div>

      <div
        v-if="state.phase === 'upstream-available'"
        class="space-y-2 rounded-md border border-blue-500/40 bg-blue-500/5 p-3"
      >
        <p class="flex items-center gap-1.5 text-sm font-medium">
          <ArrowUpCircle class="w-4 h-4 text-blue-500" aria-hidden="true" />
          上游有新版本 {{ state.latestVersion }}
        </p>
        <p class="text-xs text-muted-foreground">
          {{
            isAdmin
              ? '可一键热更新：应用内下载最新构建并自动重启（约 1-3 分钟，期间页面会自动等待并刷新）。'
              : '当前页面与服务器构建一致；请联系管理员（L1）触发热更新。'
          }}
        </p>
        <Button v-if="isAdmin" size="sm" @click="updateContainer()">
          <ArrowUpCircle class="w-4 h-4 mr-1.5" aria-hidden="true" />
          热更新
        </Button>
      </div>

      <div
        v-if="state.phase === 'updating'"
        class="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/5 p-3"
      >
        <p class="flex items-center gap-2 text-sm font-medium">
          <Loader2
            class="w-4 h-4 animate-spin text-amber-500"
            aria-hidden="true"
          />
          正在应用热更新，请勿关闭页面
        </p>
        <p class="text-xs text-muted-foreground">
          下载补丁包并热替换应用文件，随后服务自动重启（最长约 5
          分钟）；完成后页面将自动刷新进入新版本。
        </p>
      </div>

      <p
        v-if="state.phase === 'error'"
        class="flex items-center gap-1.5 text-sm text-destructive"
      >
        <AlertCircle class="w-4 h-4" aria-hidden="true" />
        {{ state.message }}
      </p>
    </div>
  </div>
</template>
