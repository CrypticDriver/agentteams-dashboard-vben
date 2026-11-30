<script setup lang="ts">
import type {
  ModelAccessCliDraft,
  ModelAccessPair,
  ModelAccessScopeDraft,
} from '@/lib/model-access';
import type { ModelCandidateCatalog } from '@/lib/model-catalog';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { MODEL_ACCESS_ROLES } from '@/lib/model-access';
import { Plus, Trash2 } from '@lucide/vue';

import PairRows from './human-model-access-dialog-pair-rows.vue';
import SurfaceSection from './human-model-access-dialog-surface-section.vue';

const props = defineProps<{
  catalog: ModelCandidateCatalog;
  disabled: boolean;
  index: number;
  scope: ModelAccessScopeDraft;
  tables: string[];
}>();

const emit = defineEmits<{
  change: [next: ModelAccessScopeDraft];
  remove: [];
}>();

const CLI_OPTIONS = ['qwen-code', 'opencode', 'qoder'] as const;
const NO_TABLE = '__none__';
// Radix Select forbids an empty-string item value; the wire value for the
// default role is "" (all roles), so the trigger uses a sentinel.
const DEFAULT_ROLE = '__default__';

const tableOptions = computed(() =>
  props.scope.table && !props.tables.includes(props.scope.table)
    ? [...props.tables, props.scope.table]
    : props.tables,
);
const freeClis = computed(() => {
  const usedClis = new Set(props.scope.codingCli.map((cli) => cli.cli));
  return CLI_OPTIONS.filter((cli) => !usedClis.has(cli));
});

function setCli(cliIndex: number, next: ModelAccessCliDraft) {
  emit('change', {
    ...props.scope,
    codingCli: props.scope.codingCli.map((item, i) =>
      i === cliIndex ? next : item,
    ),
  });
}

function cliChoices(cli: string): string[] {
  return (CLI_OPTIONS as readonly string[]).includes(cli)
    ? [...CLI_OPTIONS]
    : [cli, ...CLI_OPTIONS];
}

function addCli() {
  const first = freeClis.value[0];
  if (!first) return;
  emit('change', {
    ...props.scope,
    codingCli: [...props.scope.codingCli, { cli: first, entries: [] }],
  });
}
</script>

<template>
  <div class="space-y-2 rounded-lg border p-3">
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-xs font-semibold">作用域 {{ props.index + 1 }}</span>
      <Button
        variant="ghost"
        size="sm"
        class="ml-auto min-h-11 text-destructive hover:text-destructive"
        :disabled="props.disabled"
        @click="emit('remove')"
      >
        <Trash2 class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        移除作用域
      </Button>
    </div>

    <div class="grid gap-2 sm:grid-cols-2">
      <div class="space-y-1">
        <Label class="text-xs">角色</Label>
        <Select
          :value="props.scope.role || DEFAULT_ROLE"
          :disabled="props.disabled"
          @update:value="
            (value: string) =>
              emit('change', {
                ...props.scope,
                role: value === DEFAULT_ROLE ? '' : value,
              })
          "
        >
          <SelectTrigger
            class="w-full"
            :aria-label="`作用域 ${props.index + 1} 角色`"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="role in MODEL_ACCESS_ROLES"
              :key="role.value || DEFAULT_ROLE"
              :value="role.value || DEFAULT_ROLE"
            >
              {{ role.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="space-y-1">
        <Label class="text-xs">共享表（可选）</Label>
        <Select
          :value="props.scope.table || NO_TABLE"
          :disabled="props.disabled"
          @update:value="
            (value: string) =>
              emit('change', {
                ...props.scope,
                table: value === NO_TABLE ? '' : value,
              })
          "
        >
          <SelectTrigger
            class="w-full"
            :aria-label="`作用域 ${props.index + 1} 共享表`"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem :value="NO_TABLE">不使用共享表（内联授权）</SelectItem>
            <SelectItem v-for="name in tableOptions" :key="name" :value="name">
              {{ name }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>

    <p v-if="props.scope.table" class="text-xs text-muted-foreground">
      共享表与内联授权二选一：当前作用域只引用表「{{
        props.scope.table
      }}」，内联配置不写入。
    </p>
    <div v-else class="space-y-2">
      <SurfaceSection title="主模型" hint="(provider, model) 成对；空 = 全锁">
        <PairRows
          :entries="props.scope.main"
          :catalog="props.catalog"
          :disabled="props.disabled"
          @change="
            (main: ModelAccessPair[]) =>
              emit('change', { ...props.scope, main })
          "
        />
      </SurfaceSection>

      <SurfaceSection title="spawn" hint="空值可继承主模型">
        <label class="flex items-center gap-2 text-xs">
          <Switch
            :checked="props.scope.spawn.inherit === true"
            :disabled="props.disabled"
            :aria-label="`作用域 ${props.index + 1} spawn 继承`"
            @update:checked="
              (checked: boolean) =>
                emit('change', {
                  ...props.scope,
                  spawn: {
                    ...props.scope.spawn,
                    inherit: checked || undefined,
                  },
                })
            "
          />
          继承主模型（不再填 entries）
        </label>
        <PairRows
          v-if="!props.scope.spawn.inherit"
          :entries="props.scope.spawn.entries"
          :catalog="props.catalog"
          :disabled="props.disabled"
          @change="
            (entries: ModelAccessPair[]) =>
              emit('change', {
                ...props.scope,
                spawn: { ...props.scope.spawn, entries },
              })
          "
        />
      </SurfaceSection>

      <SurfaceSection title="Coding CLI" hint="qwen-code / opencode / qoder">
        <div class="space-y-2">
          <div
            v-for="(cli, cliIndex) in props.scope.codingCli"
            :key="cliIndex"
            class="space-y-1.5 rounded-md border border-dashed p-2"
          >
            <div class="flex flex-wrap items-center gap-2">
              <Select
                :value="cli.cli"
                :disabled="props.disabled"
                @update:value="
                  (value: string) => setCli(cliIndex, { ...cli, cli: value })
                "
              >
                <SelectTrigger
                  class="w-[150px]"
                  :aria-label="`CLI ${cliIndex + 1}`"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="name in cliChoices(cli.cli)"
                    :key="name"
                    :value="name"
                  >
                    {{ name }}
                  </SelectItem>
                </SelectContent>
              </Select>
              <label class="flex items-center gap-2 text-xs">
                <Switch
                  :checked="cli.inherit === true"
                  :disabled="props.disabled"
                  :aria-label="`CLI ${cliIndex + 1} 继承`"
                  @update:checked="
                    (checked: boolean) =>
                      setCli(cliIndex, {
                        ...cli,
                        inherit: checked || undefined,
                      })
                  "
                />
                继承
              </label>
              <Button
                variant="ghost"
                size="sm"
                class="ml-auto min-h-11 text-destructive hover:text-destructive"
                :disabled="props.disabled"
                @click="
                  emit('change', {
                    ...props.scope,
                    codingCli: props.scope.codingCli.filter(
                      (_, i) => i !== cliIndex,
                    ),
                  })
                "
              >
                移除 CLI
              </Button>
            </div>
            <PairRows
              v-if="!cli.inherit"
              :entries="cli.entries"
              :catalog="props.catalog"
              :disabled="props.disabled"
              @change="
                (entries: ModelAccessPair[]) =>
                  setCli(cliIndex, { ...cli, entries })
              "
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            class="min-h-11"
            :disabled="props.disabled || freeClis.length === 0"
            @click="addCli"
          >
            <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            添加 CLI
          </Button>
        </div>
      </SurfaceSection>
    </div>
  </div>
</template>
