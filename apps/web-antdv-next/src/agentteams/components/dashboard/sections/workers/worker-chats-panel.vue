<script setup lang="ts">
// C worker 会话只读面板（上游 #1295 等合并；issue #1293）——
// 给 AgentTeams 里的无头 QwenPaw Worker「补头」：
// 用户经 AgentTeams 即可看见 Worker 的 QwenPaw 会话（列表 → agent 上下文详情）。
//   · detail = **agent 上下文**（可能含压缩历史/未发送工具输出）——
//     必须标注，区别于实发房间消息（#1293 数据敏感性定案）
//   · L2 只见自己所在 Matrix 房间的会话（服务端强制 room 级边界）；
//     越权统一 404（W8 不可探测）——前端 404 = 占位横幅，不渲染空列表
//   · status 端点仅 QwenPaw ≥2.2.1：旧 runtime 404 → 隐藏状态灯（版本无关门）
//   · 只读：无发送/编辑面（上游端点只读，本层不造写路径）

import type {
  ChatDetail,
  ChatMessage,
  ChatSpec,
  ChatStatus,
  LoadState,
} from './worker-chats-panel';

import { computed, ref, shallowRef, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { atFetch } from '@/core/request';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Loader2,
  MessageSquare,
  RefreshCw,
} from '@lucide/vue';

import {
  buildSpawnChatRows,
  DEPTH_PAD,
  formatTs,
  isSpawnChat,
  renderContentBlock,
  spawnChatKey,
} from './worker-chats-panel';
import WorkerChatsPanelChatRows from './worker-chats-panel-chat-rows.vue';
import WorkerChatsPanelListHeader from './worker-chats-panel-list-header.vue';

const props = withDefaults(
  defineProps<{
    /**
     * 顶层「智能体会话 / 子代理会话」双 tab（Worker 详情「会话」卡用；
     * 默认关闭 = 房间抽屉原行为不变，ChatRoom 等既有消费者不受影响）。
     */
    showKindTabs?: boolean;
    workerName: string;
  }>(),
  { showKindTabs: false },
);

const base = computed(
  () => `/api/agentteams/workers/${encodeURIComponent(props.workerName)}/chats`,
);

const state = ref<LoadState>('loading');
const loadError = ref('');
const chats = shallowRef<ChatSpec[]>([]);
const openId = ref<null | string>(null);
const detail = shallowRef<ChatDetail | null>(null);
const detailState = ref<LoadState>('loading');
const detailError = ref('');
const chatStatus = ref<ChatStatus>('');
// 顶层会话类别（showKindTabs 生效时）：智能体会话 = 非 spawn；子代理 = spawn。
const kind = ref<'agent' | 'spawn'>('agent');
const spawnCollapsed = shallowRef<ReadonlySet<string>>(new Set());

function toggleSpawnCollapsed(key: string) {
  const next = new Set(spawnCollapsed.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  spawnCollapsed.value = next;
}

async function load() {
  try {
    const res = await atFetch(base.value, { cache: 'no-store' });
    // 404: unknown worker / L2 boundary / older Controller without #1295.
    // 403: known worker but the caller lacks read access (Controller
    //      RBAC returns 403 for workers outside the L2 user's scope).
    // Both are unprobeable from the client — render the same hidden
    // placeholder rather than a red error banner that tells the user
    // "you don't have permission" (information disclosure + noise).
    if (res.status === 404 || res.status === 403) {
      state.value = 'hidden';
      return;
    }
    if (!res.ok) {
      let detailText = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as {
          detail?: string;
          error?: string;
          message?: string;
        };
        detailText = body?.detail || body?.message || body?.error || detailText;
      } catch {
        // non-JSON
      }
      state.value = 'error';
      loadError.value = detailText;
      return;
    }
    const data = (await res.json()) as
      | ChatSpec[]
      | { chats?: ChatSpec[]; items?: ChatSpec[] };
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data.chats)
        ? data.chats
        : Array.isArray(data.items)
          ? data.items
          : [];
    chats.value = list;
    state.value = 'ready';
  } catch (error) {
    state.value = 'error';
    loadError.value = error instanceof Error ? error.message : '网络错误';
  }
}

watch(
  base,
  (_next, _prev, onCleanup) => {
    const t = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(t));
  },
  { immediate: true },
);

async function loadStatus(chatId: string) {
  try {
    const res = await atFetch(
      `${base.value}/${encodeURIComponent(chatId)}/status`,
      {
        cache: 'no-store',
      },
    );
    // 旧 runtime（<2.2.1）无 /status → 404 = 隐藏状态灯（版本无关门）
    if (!res.ok) {
      chatStatus.value = '';
      return;
    }
    const data = (await res.json()) as { status?: string };
    chatStatus.value = data.status === 'running' ? 'running' : 'idle';
  } catch {
    chatStatus.value = '';
  }
}

async function openChat(chatId: string) {
  openId.value = chatId;
  detail.value = null;
  detailState.value = 'loading';
  detailError.value = '';
  chatStatus.value = '';
  void loadStatus(chatId);
  try {
    const res = await atFetch(`${base.value}/${encodeURIComponent(chatId)}`, {
      cache: 'no-store',
    });
    if (!res.ok) {
      let detailText = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as {
          detail?: string;
          error?: string;
          message?: string;
        };
        detailText = body?.detail || body?.message || body?.error || detailText;
      } catch {
        // non-JSON
      }
      // 403 = same RBAC boundary as the list endpoint — surface a soft
      // empty state (no red error), since the chat is in the sidebar
      // because the user CAN read the list, but the underlying chat
      // either moved rooms or is gated differently. Collapse to the
      // hidden placeholder so the dialog isn't trapped on an error
      // banner that re-opens every time the user clicks the avatar.
      if (res.status === 403 || res.status === 404) {
        detailState.value = 'hidden';
        detail.value = null;
        return;
      }
      detailState.value = 'error';
      detailError.value = detailText;
      return;
    }
    const data = (await res.json()) as ChatDetail;
    detail.value = data;
    detailState.value = 'ready';
  } catch (error) {
    detailState.value = 'error';
    detailError.value = error instanceof Error ? error.message : '网络错误';
  }
}

// 双 tab 模式按 spawn 标记分流（同一运行时列表，互斥，不重复展示）；
// showKindTabs=false（房间抽屉）= 全量走原语义。
const agentChats = computed(() =>
  props.showKindTabs ? chats.value.filter((c) => !isSpawnChat(c)) : chats.value,
);
const spawnChats = computed(() =>
  props.showKindTabs ? chats.value.filter((c) => isSpawnChat(c)) : [],
);
const spawnRows = computed(() =>
  props.showKindTabs
    ? buildSpawnChatRows(spawnChats.value, spawnCollapsed.value)
    : [],
);

const msgs = computed(() => detail.value?.messages ?? []);

function messageBlocks(m: ChatMessage): string[] {
  const blocks = Array.isArray(m.content)
    ? m.content.map((block) => renderContentBlock(block))
    : [renderContentBlock(m.content)];
  return blocks.filter((b) => b.length > 0);
}

// 顶层双 tab：智能体会话（非 spawn）/ 子代理会话（spawn）——两个 tab 同一
// 数据面（运行时 /workers/{name}/chats），不重叠。
function onKindChange(v: string) {
  kind.value = v === 'spawn' ? 'spawn' : 'agent';
  openId.value = null;
  detail.value = null;
  detailState.value = 'loading';
  detailError.value = '';
  chatStatus.value = '';
}

function onSpawnRowKeydown(e: KeyboardEvent, chatId: string) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    void openChat(chatId);
  }
}
</script>

<template>
  <div
    v-if="state === 'loading'"
    class="flex items-center gap-2 pt-2 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    会话加载中…
  </div>

  <div
    v-else-if="state === 'hidden'"
    class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
  >
    <MessageSquare class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span>
      当前无可见会话——仅可查看你所加入房间内的会话；Controller
      版本未含会话端点或无该 Worker 访问权时同样显示此提示。
    </span>
  </div>

  <div
    v-else-if="state === 'error'"
    class="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
  >
    <Loader2 class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1">会话加载失败：{{ loadError }}</span>
    <Button variant="ghost" size="sm" class="h-6 px-2 text-xs" @click="load()">
      <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
      重试
    </Button>
  </div>

  <div v-else-if="openId && detailState !== 'loading'" class="space-y-2 pt-2">
    <div class="flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        class="h-6 px-2 text-xs"
        @click="openId = null"
      >
        <ArrowLeft class="mr-1 h-3 w-3" aria-hidden="true" />
        返回列表
      </Button>
      <span class="truncate font-mono text-xs">{{ openId }}</span>
      <Badge
        v-if="chatStatus === 'running'"
        class="bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
      >
        running
      </Badge>
      <Badge v-if="chatStatus === 'idle'" variant="secondary" class="text-xs">
        idle
      </Badge>
      <div class="flex-1"></div>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 px-2 text-xs"
        @click="loadStatus(openId)"
      >
        <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
        刷新状态
      </Button>
    </div>

    <div
      class="rounded-md border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
    >
      Agent
      上下文视图——可能含压缩历史与未发送的工具调用/输出，与实发房间消息不同。
    </div>

    <div
      v-if="detailState === 'error'"
      class="rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
    >
      详情加载失败：{{ detailError }}
    </div>

    <div
      v-if="detailState === 'hidden'"
      class="rounded-md border border-border/60 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground"
    >
      该会话不可见（不在你的访问范围内，或 Controller 不再持有它）。
    </div>

    <div
      v-if="detailState === 'ready'"
      class="max-h-[60vh] space-y-1.5 overflow-y-auto pr-1"
    >
      <p
        v-if="msgs.length === 0"
        class="px-2 py-1 text-xs text-muted-foreground"
      >
        该会话暂无消息。
      </p>
      <div
        v-for="(m, i) in msgs"
        :key="m.id ?? i"
        class="rounded-md border border-border/60 px-2 py-1.5"
      >
        <div class="mb-0.5 flex items-center gap-1.5">
          <span class="text-xs font-medium uppercase text-muted-foreground">
            {{ m.role || m.type || 'message' }}
          </span>
        </div>
        <!--
          `break-all` (vs `break-words`) keeps whitespace in
          the original text but lets long uuids / tool names
          wrap anywhere, so the narrow dialog column doesn't
          force mid-word mid-character wraps that hurt
          readability. Tailwind's `break-words` is the same
          as `overflow-wrap: anywhere` and only breaks
          inside the last possible word on the line.
        -->
        <p
          v-for="(b, j) in messageBlocks(m)"
          :key="j"
          class="whitespace-pre-wrap break-all text-xs font-mono"
        >
          {{ b }}
        </p>
      </div>
    </div>
  </div>

  <div v-else-if="props.showKindTabs" class="pt-2">
    <Tabs :value="kind" @update:value="onKindChange">
      <TabsList class="h-9 w-fit">
        <TabsTrigger value="agent" class="text-xs">
          智能体会话 ({{ agentChats.length }})
        </TabsTrigger>
        <TabsTrigger value="spawn" class="text-xs">
          子代理会话 ({{ spawnChats.length }})
        </TabsTrigger>
      </TabsList>
      <TabsContent value="agent" class="space-y-2">
        <WorkerChatsPanelListHeader @refresh="load()" />
        <WorkerChatsPanelChatRows :list="agentChats" @open="openChat" />
      </TabsContent>
      <TabsContent value="spawn" class="space-y-2">
        <WorkerChatsPanelListHeader @refresh="load()" />
        <div class="grid gap-1">
          <p
            v-if="spawnRows.length === 0"
            class="rounded-md border border-border/60 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground"
          >
            暂无子代理会话（该 Worker 当前没有子代理会话）。
          </p>
          <div
            v-for="{ chat, depth, hasChildren } in spawnRows"
            :key="spawnChatKey(chat)"
            role="button"
            tabindex="0"
            :aria-label="`查看会话 ${chat.session_id || chat.id}`"
            class="flex min-h-11 w-full cursor-pointer items-center gap-1.5 rounded-lg border border-border/60 bg-muted/20 py-1 pr-2 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            :class="DEPTH_PAD[Math.min(depth, DEPTH_PAD.length - 1)]"
            @click="openChat(chat.id)"
            @keydown="onSpawnRowKeydown($event, chat.id)"
          >
            <button
              v-if="hasChildren"
              type="button"
              :aria-expanded="!spawnCollapsed.has(spawnChatKey(chat))"
              aria-label="展开/收起子会话"
              class="flex size-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
              @click.stop="toggleSpawnCollapsed(spawnChatKey(chat))"
              @keydown.stop
            >
              <ChevronRight
                v-if="spawnCollapsed.has(spawnChatKey(chat))"
                class="h-3.5 w-3.5"
                aria-hidden="true"
              />
              <ChevronDown v-else class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span v-else class="w-11 shrink-0" aria-hidden="true"></span>
            <MessageSquare
              class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-xs font-medium">
                  {{ chat.name || chat.id.slice(0, 8) }}
                </span>
                <Badge
                  v-if="chat.pinned"
                  variant="secondary"
                  class="h-4 px-1 text-xs"
                >
                  置顶
                </Badge>
                <Badge
                  v-if="chat.archived"
                  variant="outline"
                  class="h-4 px-1 text-xs text-muted-foreground"
                >
                  已归档
                </Badge>
                <Badge
                  v-if="chat.status"
                  :variant="chat.status === 'running' ? 'default' : 'secondary'"
                  class="h-4 px-1 text-xs"
                >
                  {{ chat.status }}
                </Badge>
              </div>
              <p class="truncate font-mono text-xs text-muted-foreground">
                {{ chat.id }}{{ chat.channel ? ` · ${chat.channel}` : ''
                }}{{ chat.updated_at ? ` · ${formatTs(chat.updated_at)}` : '' }}
              </p>
            </div>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  </div>

  <div v-else class="space-y-2 pt-2">
    <WorkerChatsPanelListHeader @refresh="load()" />
    <WorkerChatsPanelChatRows :list="chats" @open="openChat" />
  </div>
</template>
