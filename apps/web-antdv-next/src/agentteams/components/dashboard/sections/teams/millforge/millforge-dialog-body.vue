<script setup lang="ts">
// 千锻对话框主体（原版 millforge-dialog.tsx 内部的 MillforgeDialogBody）——
// 顶层四 tab：注入（源/模板/编译预览/注入面板）/ 自定义团队 / 模块更新 / 注入历史。
// 由 millforge-dialog.vue 在 open 时挂载、按 team.name 作 key 重建，
// 因此核心状态（useMillforgeCore）随关闭/换团队整体丢弃，与原版一致。

import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import { ref } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AlertCircle, Loader2 } from '@lucide/vue';

import MillforgeBuildPreview from './millforge-build-preview.vue';
import MillforgeCustomTab from './millforge-custom-tab.vue';
import MillforgeHistory from './millforge-history.vue';
import MillforgeInjectPanel from './millforge-inject-panel.vue';
import MillforgeModulesTab from './millforge-modules-tab.vue';
import MillforgeSourcePack from './millforge-source-pack.vue';
import MillforgeTemplatePicker from './millforge-template-picker.vue';
import { useMillforgeCore } from './use-millforge-core';

const props = defineProps<{
  canInstall: boolean;
  modelAliases?: readonly string[];
  team: TeamResponse;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  injected: [];
}>();

const PANE = 'min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3';

const core = useMillforgeCore({
  team: () => props.team,
  workers: () => props.workers,
  onInjected: () => emit('injected'),
});
const activeTab = ref('inject');

function onTabChange(value: string) {
  activeTab.value = value;
}
</script>

<template>
  <Tabs
    :value="activeTab"
    class="flex min-h-0 flex-1 flex-col gap-0"
    @update:value="onTabChange"
  >
    <TabsList class="mx-4 mt-2 h-auto w-fit flex-wrap justify-start gap-1">
      <TabsTrigger value="inject" class="h-9 px-3 text-xs">注入</TabsTrigger>
      <TabsTrigger value="custom" class="h-9 px-3 text-xs">
        自定义团队
      </TabsTrigger>
      <TabsTrigger value="modules" class="h-9 px-3 text-xs">
        模块更新
      </TabsTrigger>
      <TabsTrigger value="history" class="h-9 px-3 text-xs">
        注入历史
      </TabsTrigger>
    </TabsList>

    <TabsContent value="inject" :class="PANE">
      <MillforgeSourcePack :core="core" />
      <MillforgeTemplatePicker :core="core" />
      <div class="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          class="h-9"
          data-testid="millforge-compile"
          :disabled="!core.pack || core.compiling"
          @click="void core.compileWithTemplate(core.teamName)"
        >
          <Loader2
            v-if="core.compiling"
            class="size-3.5 animate-spin"
            aria-hidden="true"
          />
          编译预览
        </Button>
        <span class="text-xs text-muted-foreground">
          编译仅预览 SOUL——注入才写入 Worker CR
        </span>
      </div>

      <Alert v-if="core.compileError" variant="destructive">
        <AlertCircle class="size-4" aria-hidden="true" />
        <AlertTitle>编译失败</AlertTitle>
        <AlertDescription
          class="max-h-40 overflow-auto font-mono text-xs break-all whitespace-pre-wrap"
        >
          {{ core.compileError }}
        </AlertDescription>
      </Alert>

      <div v-if="core.build" class="space-y-2">
        <p class="text-xs font-semibold text-muted-foreground">
          编译预览（build {{ core.build.build_id }} ·
          {{
            core.build.source === 'custom' ? '自定义（team_json）' : '模板'
          }}）
        </p>
        <MillforgeBuildPreview :build="core.build" />
        <MillforgeInjectPanel
          :core="core"
          :workers="props.workers"
          :team-name="core.teamName"
          :model-aliases="props.modelAliases"
        />
      </div>
    </TabsContent>

    <TabsContent value="custom" :class="PANE">
      <MillforgeCustomTab :core="core" :fallback-team-name="core.teamName" />
    </TabsContent>

    <TabsContent value="modules" :class="PANE">
      <MillforgeModulesTab
        :default-team="props.team.name"
        :can-install="props.canInstall"
      />
    </TabsContent>

    <TabsContent value="history" :class="PANE">
      <MillforgeHistory :core="core" />
    </TabsContent>
  </Tabs>
</template>
