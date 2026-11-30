<script setup lang="ts">
import type { McpServerConfig } from '@/lib/agentteams-api';

import type { SelectedMcpServer } from './mcp-selector';

import { computed, ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';
import { Search, Wifi, X } from '@lucide/vue';

const props = defineProps<{
  /**
   * Catalog server names pre-checked when the picker opens with an empty
   * selection (B7 21.1: new Worker creation defaults to trusted catalog
   * servers). Worker edit dialogs omit this — editing never silently
   * changes the wiring.
   */
  defaultSelectedNames?: string[];
  value: SelectedMcpServer[];
}>();

const emit = defineEmits<{ 'update:value': [mcps: SelectedMcpServer[]] }>();

const { data } = useMcpServers();
const servers = computed(() => data.value ?? []);
const open = ref(false);
const search = ref('');
const draft = ref<SelectedMcpServer[]>([]);

const filtered = computed(() => {
  const selectedNames = new Set(props.value.map((s) => s.name));
  return servers.value.filter((s) => {
    if (selectedNames.has(s.name)) return false;
    const q = search.value.toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.url.toLowerCase().includes(q);
  });
});

function handleOpen(isOpen: boolean) {
  if (isOpen) {
    // B7 21.1: on a fresh selection, seed the draft with the trusted
    // catalog names so a new Worker wires to them by default. Explicitly
    // selected entries (value) always win over the defaults.
    if (
      props.value.length === 0 &&
      props.defaultSelectedNames &&
      props.defaultSelectedNames.length > 0
    ) {
      const defaults = props.defaultSelectedNames
        .map((name) => servers.value.find((s) => s.name === name))
        // oxlint-disable-next-line unicorn/prefer-native-coercion-functions -- 原版的类型谓词；直接传 Boolean 不会把 `McpServerConfig | undefined` 收窄
        .filter((s): s is McpServerConfig => Boolean(s));
      draft.value = [...props.value, ...defaults];
    } else {
      draft.value = [...props.value];
    }
    search.value = '';
  }
  open.value = isOpen;
}

function handleToggle(srv: McpServerConfig) {
  const exists = draft.value.find((d) => d.name === srv.name);
  draft.value = exists
    ? draft.value.filter((d) => d.name !== srv.name)
    : [
        ...draft.value,
        {
          name: srv.name,
          url: srv.url,
          transport: srv.transport === 'streaminghttp' ? 'http' : srv.transport,
        },
      ];
}

function handleConfirm() {
  emit('update:value', draft.value);
  open.value = false;
}

function handleRemove(name: string) {
  emit(
    'update:value',
    props.value.filter((s) => s.name !== name),
  );
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap gap-1.5">
      <InfoTip label="MCP 分配与授权说明">
        <span class="block">
          仅分配已登记的 MCP 地址，不会创建网关服务或授予权限。
        </span>
        <span class="mt-1 block">
          请先通过 Manager / Higress 接入并授权；自定义 Headers 不会下发给
          Worker，上游凭证请配置在网关。
        </span>
        <span class="mt-1 block">
          分配后请通过「已保存配置的网关验证」确认该 Worker 的 Consumer
          已获授权。
        </span>
      </InfoTip>
      <span
        v-if="props.value.length === 0"
        class="text-sm text-muted-foreground"
      >
        暂未选择 MCP 服务器
      </span>
      <Badge
        v-for="srv in props.value"
        :key="srv.name"
        variant="secondary"
        class="gap-1 pr-1"
      >
        <Wifi class="w-3 h-3" aria-hidden="true" />
        {{ srv.name }}
        <button
          type="button"
          class="ml-1 rounded-full hover:bg-muted p-0.5"
          @click="handleRemove(srv.name)"
        >
          <X class="w-3 h-3" aria-hidden="true" />
        </button>
      </Badge>
    </div>
    <Dialog :open="open" @update:open="handleOpen">
      <DialogTrigger>
        <Button
          variant="outline"
          size="sm"
          class="w-full justify-start"
          type="button"
        >
          <Search
            class="w-3.5 h-3.5 mr-2 text-muted-foreground"
            aria-hidden="true"
          />
          {{
            props.value.length > 0
              ? `${props.value.length} 个 MCP 服务器已选择...`
              : '选择 MCP 服务器...'
          }}
        </Button>
      </DialogTrigger>
      <DialogContent
        class="w-full min-w-0 max-w-[95vw] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>选择 MCP 服务器</DialogTitle>
        </DialogHeader>

        <div class="min-w-0 space-y-3">
          <Input
            v-model:value="search"
            placeholder="搜索 MCP 服务器..."
            class="min-w-0"
          />

          <div class="max-h-[240px] overflow-y-auto space-y-1">
            <p
              v-if="filtered.length === 0"
              class="text-sm text-muted-foreground text-center py-6"
            >
              {{
                search
                  ? '没有匹配的 MCP 服务器'
                  : '暂无已登记的 MCP 地址，请先到资产中心 → 工具登记'
              }}
            </p>
            <button
              v-for="srv in filtered"
              :key="srv.name"
              type="button"
              :class="`w-full flex items-center gap-3 p-2.5 rounded-lg text-left transition-colors ${
                draft.some((d) => d.name === srv.name)
                  ? 'bg-primary/5 border border-primary/20'
                  : 'hover:bg-accent'
              }`"
              @click="handleToggle(srv)"
            >
              <div
                class="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0"
                title="仅表示已登记地址；可用性与授权需在 Worker 编辑页验证"
              >
                <Wifi
                  class="w-4 h-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="font-medium text-sm truncate">{{
                    srv.name
                  }}</span>
                  <Badge variant="outline" class="text-xs shrink-0">
                    {{ srv.transport }}
                  </Badge>
                </div>
                <p
                  class="text-xs text-muted-foreground truncate"
                  :title="srv.url"
                >
                  {{ srv.url }}
                </p>
              </div>
              <div
                v-if="draft.some((d) => d.name === srv.name)"
                class="w-5 h-5 rounded-full bg-primary flex items-center justify-center shrink-0"
              >
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                  <path
                    d="M2.5 6L5 8.5L9.5 3.5"
                    stroke="white"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>
            </button>
          </div>

          <div v-if="draft.length > 0" class="border-t pt-2">
            <span class="text-xs text-muted-foreground">
              已选择 ({{ draft.length }}):
            </span>
            <div class="flex flex-wrap gap-1 mt-1">
              <Badge
                v-for="srv in draft"
                :key="srv.name"
                variant="secondary"
                class="text-xs"
              >
                {{ srv.name }}
              </Badge>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" @click="open = false">取消</Button>
          <Button @click="handleConfirm">确定 ({{ draft.length }} 个)</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
