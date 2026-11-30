<script setup lang="ts">
// 「模块更新」tab 的单个模块行（原版 millforge-modules-tab.tsx 内部的 ModuleRow）：
// 状态标签 + 单个版本下拉 + 单个安装/更新按钮。

import type {
  IndexModule,
  MillforgeModuleEntry,
  ModuleUpdateState,
} from '@/lib/module-updates';

import type { InstalledRow, PendingInstall } from './millforge-modules-tab';

import { computed, ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  buildModuleVersionOptions,
  installedVersionsLabel,
  moduleInstallDirection,
  moduleUpdateState,
  pickDefaultModuleVersion,
} from '@/lib/module-updates';
import { Download } from '@lucide/vue';

import { STATE_CLASSES, STATE_LABELS } from './millforge-modules-tab';

const props = defineProps<{
  canInstall: boolean;
  entry: IndexModule;
  installed: InstalledRow | undefined;
  rawEntry: MillforgeModuleEntry | undefined;
}>();

const emit = defineEmits<{
  start: [target: PendingInstall];
}>();

const versions = computed(() => props.installed?.versions ?? []);
const currentVersion = computed(() =>
  versions.value.length === 1 ? (versions.value[0] ?? null) : null,
);
const state = computed<'inconsistent' | ModuleUpdateState>(() =>
  props.installed?.consistent === false
    ? 'inconsistent'
    : moduleUpdateState(versions.value, props.entry.latest),
);
const options = computed(() =>
  buildModuleVersionOptions(props.rawEntry, currentVersion.value),
);
const picked = ref<null | string>(pickDefaultModuleVersion(options.value));
const versionKey = computed(() =>
  options.value.map((option) => option.value).join(','),
);

watch([versionKey, currentVersion, () => props.rawEntry], () => {
  picked.value = pickDefaultModuleVersion(
    buildModuleVersionOptions(props.rawEntry, currentVersion.value),
  );
});

const pickable = computed(
  () =>
    state.value === 'update-available' ||
    state.value === 'not-installed' ||
    state.value === 'inconsistent',
);
const pickedDisabled = computed(
  () =>
    !!options.value.find((option) => option.value === picked.value)?.disabled,
);
const direction = computed(() =>
  picked.value
    ? moduleInstallDirection(picked.value, currentVersion.value)
    : 'install',
);
const actionLabel = computed(() => {
  if (state.value === 'inconsistent') return '统一到此版本';
  if (direction.value === 'install') return '安装';
  return direction.value === 'downgrade' ? '降级' : '更新';
});
const isRunner = computed(() => props.entry.kind === 'runner');

function onPick(value: string) {
  picked.value = value;
}

function start() {
  if (!picked.value) return;
  emit('start', {
    entry: props.entry,
    version: picked.value,
    currentVersion: currentVersion.value,
    installedLabel: installedVersionsLabel(versions.value),
  });
}
</script>

<template>
  <div
    class="space-y-1.5 rounded-lg border p-2.5"
    :data-testid="`module-row-${props.entry.module}`"
  >
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="text-sm font-medium">{{ props.entry.module }}</span>
      <span
        v-if="
          props.entry.pluginId && props.entry.pluginId !== props.entry.module
        "
        class="font-mono text-xs text-muted-foreground"
      >
        {{ props.entry.pluginId }}
      </span>
      <Badge v-if="props.entry.kind" variant="secondary" class="text-xs">
        {{ isRunner ? 'runner（不可安装）' : props.entry.kind }}
      </Badge>
      <Badge variant="outline" :class="`text-xs ${STATE_CLASSES[state]}`">
        {{ STATE_LABELS[state] }}
      </Badge>
      <Badge
        v-if="props.installed?.consistent === false"
        variant="outline"
        :class="`text-xs ${STATE_CLASSES.inconsistent}`"
      >
        团队内版本不一致
      </Badge>
      <Badge
        v-if="props.installed?.loaded === false"
        variant="outline"
        class="text-xs text-muted-foreground"
      >
        未加载
      </Badge>
      <span
        class="ml-auto flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
      >
        <span>
          当前
          <span class="font-mono">{{ installedVersionsLabel(versions) }}</span>
        </span>
        <span>
          最新 <span class="font-mono">{{ props.entry.latest ?? '—' }}</span>
        </span>
      </span>
    </div>

    <div
      v-if="props.installed?.members && props.installed.members.length > 0"
      class="flex flex-wrap gap-x-3 gap-y-1 text-xs"
    >
      <span
        v-for="member in props.installed.members"
        :key="member.worker"
        class="inline-flex items-center gap-1"
      >
        <span
          class="size-1.5 rounded-full"
          :class="member.loaded ? 'bg-emerald-500' : 'bg-muted-foreground/40'"
          aria-hidden="true"
        ></span>
        <span class="font-mono">{{ member.worker }}</span>
        <span class="font-mono text-muted-foreground">
          {{ member.version || '—' }}
        </span>
      </span>
    </div>

    <p v-if="props.entry.note" class="text-xs text-muted-foreground">
      {{ props.entry.note }}
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="!isRunner && pickable && options.length > 0">
        <Select :value="picked ?? undefined" @update:value="onPick">
          <SelectTrigger
            class="h-9 min-w-40 text-xs"
            :aria-label="`${props.entry.module} 版本`"
          >
            <SelectValue placeholder="选择版本" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="option in options"
              :key="option.value"
              :value="option.value"
              :disabled="option.disabled"
              class="text-xs"
            >
              {{ option.value
              }}{{
                option.reason === 'current'
                  ? '（当前）'
                  : option.reason === 'unavailable'
                    ? '（不可用）'
                    : ''
              }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Button
          size="sm"
          class="h-9 min-h-9 min-w-24"
          :disabled="!props.canInstall || !picked || pickedDisabled"
          @click="start"
        >
          <Download class="size-3.5" aria-hidden="true" />
          {{ actionLabel }}
        </Button>
      </template>
      <span
        v-if="!props.canInstall && pickable"
        class="text-xs text-muted-foreground"
      >
        更新需要管理员（L1）权限。
      </span>
      <span v-if="isRunner" class="text-xs text-muted-foreground">
        runner 模块不通过插件安装。
      </span>
      <span
        v-if="!isRunner && pickable && options.length === 0"
        class="text-xs text-muted-foreground"
      >
        索引中无版本条目（制品/校验字段缺失），暂不可安装。
      </span>
      <span v-if="state === 'uptodate'" class="text-xs text-muted-foreground">
        已是最新，无需操作。
      </span>
      <span
        v-if="state === 'unknown' && !isRunner"
        class="text-xs text-muted-foreground"
      >
        索引未给出可更新版本。
      </span>
    </div>
  </div>
</template>
