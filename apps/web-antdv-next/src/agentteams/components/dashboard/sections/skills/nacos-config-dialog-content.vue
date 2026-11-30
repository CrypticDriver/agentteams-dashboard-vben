<script setup lang="ts">
import type { NacosConfig } from '@/lib/skill-center-types';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useNacosSync, useUpdateNacosConfig } from '@/hooks/use-nacos-config';
import { AlertCircle, RefreshCw, Save } from '@lucide/vue';

const props = defineProps<{
  config: NacosConfig | null | undefined;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const {
  mutateAsync: updateConfig,
  isPending: isUpdating,
  isError: isUpdateError,
  error: updateError,
} = useUpdateNacosConfig();
const { mutateAsync: syncSkills, isPending: isSyncing } = useNacosSync();

const registryUrl = ref(props.config?.registryUrl || '');
const namespace = ref(props.config?.namespace || 'public');
const alias = ref(props.config?.alias || '');
const protocol = ref<'http' | 'https'>(props.config?.protocol || 'http');
const apiPrefix = ref(props.config?.apiPrefix ?? '/nacos');
const mode = ref<'services' | 'skills'>(props.config?.mode || 'services');
const username = ref(props.config?.username || '');
const password = ref(props.config?.password || '');

async function handleSave() {
  await updateConfig({
    registryUrl: registryUrl.value,
    namespace: namespace.value,
    alias: alias.value || undefined,
    protocol: protocol.value,
    apiPrefix: apiPrefix.value ?? '/nacos',
    mode: mode.value,
    username: username.value || undefined,
    password: password.value || undefined,
  });
}

async function handleSync() {
  await syncSkills();
}

function handleClose() {
  emit('update:open', false);
}

const isReady = computed(() => !!registryUrl.value && !isUpdating.value);
</script>

<template>
  <DialogContent class="sm:max-w-lg max-w-[95vw]">
    <DialogHeader>
      <DialogTitle>Nacos 注册中心配置</DialogTitle>
    </DialogHeader>
    <div class="space-y-4 py-4">
      <div class="space-y-2">
        <Label>注册中心 URL *</Label>
        <Input
          v-model:value="registryUrl"
          placeholder="nacos://host:port/namespace"
        />
        <p class="text-xs text-muted-foreground">
          格式：nacos://host:port/namespace
        </p>
      </div>

      <div class="space-y-2">
        <Label>显示别名</Label>
        <Input v-model:value="alias" placeholder="例如：公司 Nacos" />
        <p class="text-xs text-muted-foreground">
          列表中使用简短别名代替长 URL
        </p>
      </div>

      <div class="grid grid-cols-2 gap-4">
        <div class="space-y-2">
          <Label>协议</Label>
          <Select
            :value="protocol"
            @update:value="(v: string) => (protocol = v as 'http' | 'https')"
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="http">HTTP</SelectItem>
              <SelectItem value="https">HTTPS</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="space-y-2">
          <Label>模式</Label>
          <Select
            :value="mode"
            @update:value="(v: string) => (mode = v as 'services' | 'skills')"
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="services">服务发现 (Nacos 2.x)</SelectItem>
              <SelectItem value="skills">
                Skill 注册中心 (Nacos 3.2+)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div v-if="mode === 'services'" class="space-y-2">
        <Label>API 路径前缀</Label>
        <Input v-model:value="apiPrefix" placeholder="/nacos" />
        <p class="text-xs text-muted-foreground">默认 /nacos，某些部署为 /</p>
      </div>

      <div class="space-y-2">
        <Label>命名空间</Label>
        <Input v-model:value="namespace" placeholder="public" />
      </div>

      <div class="space-y-2">
        <Label>用户名（可选）</Label>
        <Input v-model:value="username" placeholder="nacos" />
      </div>

      <div class="space-y-2">
        <Label>密码（可选）</Label>
        <Input
          v-model:value="password"
          type="password"
          placeholder="********"
        />
      </div>

      <div
        v-if="props.config?.lastSyncStatus"
        class="flex items-center gap-2 text-xs"
      >
        <Badge
          :variant="
            props.config.lastSyncStatus === 'success'
              ? 'secondary'
              : 'destructive'
          "
        >
          {{
            props.config.lastSyncStatus === 'success'
              ? '上次同步成功'
              : '上次同步失败'
          }}
        </Badge>
        <span v-if="props.config.lastSyncAt" class="text-muted-foreground">
          {{ new Date(props.config.lastSyncAt).toLocaleString('zh-CN') }}
        </span>
      </div>

      <div
        v-if="props.config?.lastSyncError"
        class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
      >
        <AlertCircle class="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
        <p class="whitespace-pre-line">{{ props.config.lastSyncError }}</p>
      </div>

      <div
        v-if="isUpdateError"
        class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
      >
        <AlertCircle class="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p>{{ updateError?.message ?? '保存失败' }}</p>
      </div>
    </div>

    <DialogFooter class="gap-2">
      <Button variant="outline" @click="handleClose">取消</Button>
      <Button
        variant="outline"
        :disabled="isSyncing || !props.config"
        @click="handleSync"
      >
        <RefreshCw
          v-if="isSyncing"
          class="h-4 w-4 mr-1 animate-spin"
          aria-hidden="true"
        />
        <RefreshCw v-else class="h-4 w-4 mr-1" aria-hidden="true" />
        同步
      </Button>
      <Button :disabled="!isReady || isUpdating" @click="handleSave">
        <template v-if="isUpdating">
          <Save class="mr-2 h-4 w-4 animate-pulse" aria-hidden="true" />
          保存中...
        </template>
        <template v-else>
          <Save class="mr-2 h-4 w-4" aria-hidden="true" />
          保存
        </template>
      </Button>
    </DialogFooter>
  </DialogContent>
</template>
