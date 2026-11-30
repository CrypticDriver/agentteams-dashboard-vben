<script setup lang="ts">
import type { ManagerMcpServer } from '@/lib/agentteams-api';

import { ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Plus, X } from '@lucide/vue';

import { normalizeMcpDraft } from './manager-drawer-logic';

const props = defineProps<{
  managerName: string;
  open: boolean;
  saving: boolean;
  value: ManagerMcpServer[];
}>();

const emit = defineEmits<{
  cancel: [];
  submit: [servers: ManagerMcpServer[]];
}>();

function cloneRows(): ManagerMcpServer[] {
  return props.value.map((row) => ({ ...row }));
}

const rows = ref<ManagerMcpServer[]>(cloneRows());
const error = ref<null | string>(null);

watch(
  () => props.managerName,
  () => {
    rows.value = cloneRows();
  },
);

// 每次打开都从当前 spec 重新起稿（取消后重开不留上次未保存的行）。
watch(
  () => props.open,
  (open) => {
    if (open) {
      rows.value = cloneRows();
      error.value = null;
    }
  },
);

function setRow(index: number, patch: Partial<ManagerMcpServer>) {
  rows.value = rows.value.map((row, i) =>
    i === index ? { ...row, ...patch } : row,
  );
}

function removeRow(index: number) {
  rows.value = rows.value.filter((_, i) => i !== index);
}

function addRow() {
  rows.value = [...rows.value, { name: '', url: '' }];
}

function submit() {
  const normalized = normalizeMcpDraft(rows.value);
  if (normalized.error || !normalized.servers) {
    error.value = normalized.error ?? '配置不完整';
    return;
  }
  error.value = null;
  emit('submit', normalized.servers);
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !next && emit('cancel')"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>MCP Servers 配置 - {{ props.managerName }}</DialogTitle>
        <DialogDescription>
          每行一个 MCP server；保存为整表替换（清空全部 = 保存空表）。
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-2 py-2">
        <p v-if="rows.length === 0" class="text-xs text-muted-foreground">
          暂无 MCP server。
        </p>

        <div
          v-for="(row, index) in rows"
          :key="index"
          class="flex flex-wrap items-center gap-2"
        >
          <Input
            :aria-label="`MCP name ${index + 1}`"
            class="w-32 shrink-0"
            placeholder="name"
            :value="row.name"
            @update:value="(v: string) => setRow(index, { name: v })"
          />
          <Input
            :aria-label="`MCP url ${index + 1}`"
            class="min-w-32 flex-1 font-mono text-xs"
            placeholder="http://host/mcp"
            :value="row.url"
            @update:value="(v: string) => setRow(index, { url: v })"
          />
          <Input
            :aria-label="`MCP transport ${index + 1}`"
            class="w-32 shrink-0 font-mono text-xs"
            placeholder="transport（可选）"
            :value="row.transport ?? ''"
            @update:value="(v: string) => setRow(index, { transport: v })"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="h-9 w-9 shrink-0 p-0 text-destructive hover:text-destructive"
            :aria-label="`删除 MCP ${index + 1}`"
            @click="removeRow(index)"
          >
            <X class="size-3.5" aria-hidden="true" />
          </Button>
        </div>

        <p v-if="error" role="alert" class="text-xs text-destructive">
          {{ error }}
        </p>

        <Button type="button" variant="outline" size="sm" @click="addRow">
          <Plus class="mr-1 size-3.5" aria-hidden="true" />
          添加
        </Button>
      </div>

      <DialogFooter>
        <Button variant="outline" @click="emit('cancel')">取消</Button>
        <Button :disabled="props.saving" @click="submit">
          {{ props.saving ? '保存中…' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
