<script setup lang="ts">
import type { HumanResponse } from '@/lib/agentteams-api';

import { computed, ref, watch } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { agentteamsApi } from '@/lib/agentteams-api';
import { Lock, Mail, Shield } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

import DetailRow from './human-detail-dialog-detail-row.vue';
import RBACSummary from './human-detail-dialog-rbac-summary.vue';
import RoomBadge from './human-detail-dialog-room-badge.vue';
import TagList from './human-detail-dialog-tag-list.vue';
import HumanFilesPanel from './human-files-panel.vue';
import HumanSyncPanel from './human-sync-panel.vue';
import { PERMISSION_BADGE_CLASSES, PERMISSION_LABELS } from './human-types';

const props = defineProps<{
  human: HumanResponse | null;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const BASE_FIELDS: Array<[string, (h: HumanResponse) => string]> = [
  ['名称', (h) => h.name],
  ['显示名称', (h) => h.displayName],
  ['阶段', (h) => h.phase],
];

const { data, isFetching, isError, refetch } = useQuery({
  queryKey: computed(() => ['agentteams-human-detail', props.human?.name]),
  queryFn: () => agentteamsApi.getHuman(props.human!.name),
  enabled: computed(() => !!props.human),
  gcTime: 0, // A provisioning credential must not linger after closing.
  retry: false,
});
const human = computed(() => data.value ?? props.human);
const tab = ref('info');
// Opening another record must not land on the previous one's file browser.
watch(
  () => props.human?.name,
  () => {
    tab.value = 'info';
  },
);
</script>

<template>
  <Dialog :open="!!human" @update:open="emit('update:open', $event)">
    <DialogContent
      :class="`max-w-[95vw] max-h-[85vh] overflow-y-auto ${
        tab === 'files' ? 'sm:max-w-3xl' : 'sm:max-w-lg'
      }`"
    >
      <DialogHeader>
        <DialogTitle>Human 详情 - {{ human?.name }}</DialogTitle>
      </DialogHeader>
      <Tabs v-model:value="tab" class="min-w-0">
        <TabsList class="w-full justify-start">
          <TabsTrigger value="info">基本信息</TabsTrigger>
          <TabsTrigger value="files">文件</TabsTrigger>
        </TabsList>
        <TabsContent value="info" class="space-y-3 py-4 text-sm">
          <p v-if="isFetching" class="text-xs text-muted-foreground">
            详情加载中…
          </p>
          <div
            v-if="isError"
            class="flex items-center gap-2 text-xs text-destructive"
            role="alert"
          >
            详情加载失败
            <Button variant="ghost" size="sm" @click="void refetch()">
              重试
            </Button>
          </div>
          <div v-if="human" class="space-y-3 text-sm">
            <div class="flex items-center gap-2 mb-3">
              <StatusDot :phase="human.phase" />
              <PhaseBadge kind="human" :phase="human.phase" />
            </div>
            <DetailRow
              v-for="[label, read] in BASE_FIELDS"
              :key="label"
              :label="label"
              :value="read(human)"
            />
            <DetailRow
              label="Matrix 用户"
              :value="human.matrixUserID || '-'"
              :copy="human.matrixUserID || undefined"
            />
            <div class="flex justify-between py-1 border-b border-border/50">
              <span class="text-muted-foreground">初始密码</span>
              <div
                v-if="human.initialPassword"
                class="flex items-center gap-1 min-w-0 max-w-[60%]"
              >
                <Badge
                  variant="outline"
                  class="text-xs gap-1 bg-status-waiting/10 text-status-waiting border-status-waiting/20 shrink-0"
                >
                  <Lock class="w-2.5 h-2.5" aria-hidden="true" />
                  敏感
                </Badge>
                <span class="font-mono text-xs truncate">
                  {{ human.initialPassword }}
                </span>
                <CopyButton :text="human.initialPassword" />
              </div>
              <span v-else class="text-xs text-muted-foreground">-</span>
            </div>
            <div class="flex justify-between py-1 border-b border-border/50">
              <span class="text-muted-foreground">邮箱</span>
              <div
                v-if="human.email"
                class="flex items-center gap-1 min-w-0 max-w-[60%]"
              >
                <Mail
                  class="w-3 h-3 text-muted-foreground shrink-0"
                  aria-hidden="true"
                />
                <span class="text-xs truncate">{{ human.email }}</span>
              </div>
              <span v-else class="text-xs text-muted-foreground">-</span>
            </div>
            <div class="flex justify-between py-1 border-b border-border/50">
              <span class="text-muted-foreground">权限等级</span>
              <Badge
                variant="outline"
                :class="`text-xs ${
                  PERMISSION_BADGE_CLASSES[human.permissionLevel ?? 2] || ''
                }`"
              >
                <Shield class="w-3 h-3 mr-1" aria-hidden="true" />
                {{ human.permissionLevel ?? 2 }} -
                {{ PERMISSION_LABELS[human.permissionLevel ?? 2] }}
              </Badge>
            </div>
            <DetailRow
              v-if="human.message"
              label="消息"
              :value="human.message"
            />
            <RBACSummary :human="human" />
            <TagList :items="human.accessibleTeams" label="可访问团队" />
            <TagList :items="human.accessibleWorkers" label="可访问 Workers" />
            <HumanSyncPanel v-if="data" :human-name="human.name" />
            <div class="pt-2">
              <p class="text-muted-foreground mb-2">
                房间 ({{ human.rooms?.length || 0 }})
              </p>
              <div class="max-h-32 overflow-y-auto custom-scrollbar">
                <div class="flex flex-wrap gap-1">
                  <template v-if="human.rooms && human.rooms.length > 0">
                    <RoomBadge
                      v-for="room in human.rooms"
                      :key="room"
                      :room="room"
                    />
                  </template>
                  <span v-else class="text-xs text-muted-foreground">-</span>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
        <TabsContent value="files" class="py-4">
          <HumanFilesPanel
            v-if="human"
            :key="human.name"
            :human-name="human.name"
            active
          />
        </TabsContent>
      </Tabs>
    </DialogContent>
  </Dialog>
</template>
