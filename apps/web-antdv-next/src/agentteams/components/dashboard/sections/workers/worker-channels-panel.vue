<script setup lang="ts">
import type {
  ChannelField,
  HealthInfo,
  LocalizedText,
  PanelMessage,
} from './worker-channels-panel';

import { computed, onBeforeUnmount, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import {
  buildChannelFields,
  IS_BUILTIN_KEY,
} from '@/lib/channel-field-templates';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCw,
} from '@lucide/vue';

import { localize } from './worker-channels-panel';
import WorkerChannelsPanelFieldControl from './worker-channels-panel-field-control.vue';
import WorkerChannelsPanelHealthDot from './worker-channels-panel-health-dot.vue';
import WorkerChannelsPanelMsgLine from './worker-channels-panel-msg-line.vue';

interface ChannelSchema {
  config_fields: ChannelField[];
  description: string;
  label: string;
}

type ChannelsMap = Record<string, Record<string, unknown>>;
interface ConflictAgent {
  agent_id: string;
  agent_name: string;
}

type LoadState = 'error' | 'loading' | 'ready' | 'unavailable';

interface QrState {
  channel: string;
  credentials: Record<string, string>;
  img: string;
  status: 'expired' | 'fail' | 'success' | 'waiting';
  token: string;
}

const props = defineProps<{
  workerName: string;
}>();

const base = (workerName: string) =>
  `/api/agentteams/workers/${encodeURIComponent(workerName)}/channels`;

// QR 登录只存在于这 5 个频道（QwenPaw QRCODE_AUTH_HANDLERS，
// qrcode_auth_handler.py:826 实读；其余频道无 handler → qrcode 端点恒 404）
const QR_CHANNELS = new Set(['dingtalk', 'feishu', 'qq', 'wechat', 'wecom']);

const UNAVAILABLE_TEXT =
  '当前 Controller 未提供频道端点，或该 Worker 的 QwenPaw 版本过旧（无 channel 路由）。升级 AgentTeams / Worker 运行时后自动生效。';

const state = ref<LoadState>('loading');
const loadError = ref('');
const channels = ref<ChannelsMap>({});
const types = ref<string[]>([]);
const schemas = ref<Record<string, ChannelSchema>>({});
const health = ref<Record<string, HealthInfo>>({});
const editing = ref<null | string>(null);
const draft = ref<Record<string, unknown>>({});
const saveMsg = ref<null | PanelMessage>(null);
const saving = ref(false);
const qr = ref<null | QrState>(null);
const qrError = ref('');
const conflictPrompt = ref<null | {
  agents: ConflictAgent[];
  channel: string;
  payload: Record<string, unknown>;
}>(null);
let pollTimer: null | ReturnType<typeof setInterval> = null;

function stopPoll() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

onBeforeUnmount(stopPoll);

async function loadHealth(map: ChannelsMap, workerName: string) {
  const next: Record<string, HealthInfo> = {};
  await Promise.all(
    Object.keys(map)
      .filter((ch) => map[ch]?.enabled === true)
      .map(async (ch) => {
        try {
          const res = await atFetch(
            `${base(workerName)}/${encodeURIComponent(ch)}/health`,
            { cache: 'no-store' },
          );
          if (res.ok) next[ch] = (await res.json()) as HealthInfo;
        } catch {
          // 单频道 health 失败不阻塞列表
        }
      }),
  );
  health.value = next;
}

async function load() {
  const { workerName } = props;
  try {
    const [resCh, resTypes, resSchemas] = await Promise.all([
      atFetch(base(workerName), { cache: 'no-store' }),
      atFetch(`${base(workerName)}/types`, { cache: 'no-store' }),
      atFetch(`${base(workerName)}/schemas`, { cache: 'no-store' }),
    ]);
    if (
      resCh.status === 404 ||
      resTypes.status === 404 ||
      resSchemas.status === 404
    ) {
      state.value = 'unavailable';
      return;
    }
    if (!resCh.ok || !resTypes.ok || !resSchemas.ok) {
      throw new Error(
        `HTTP ${[resCh, resTypes, resSchemas].map((r) => r.status).join('/')}`,
      );
    }
    const map = (await resCh.json()) as ChannelsMap;
    const ts = (await resTypes.json()) as string[];
    const sc = (await resSchemas.json()) as Record<string, ChannelSchema>;
    channels.value = map;
    types.value = ts;
    schemas.value = sc;
    state.value = 'ready';
    void loadHealth(map, workerName);
  } catch (error) {
    state.value = 'error';
    loadError.value = error instanceof Error ? error.message : '加载失败';
  }
}

// 延迟一个宏任务（同 B5：避免 effect 同步阶段进入 load 的 setState 链）
watch(
  () => props.workerName,
  (_next, _prev, onCleanup) => {
    const t = setTimeout(() => void load(), 0);
    onCleanup(() => clearTimeout(t));
  },
  { immediate: true },
);

// ── 编辑/保存 ───────────────────────────────────────────────────
// 表单字段双路：/schemas 有该频道（插件频道）→ schema 驱动；
// 无（builtin 频道，服务端无 config_fields）→ 模板表（channel-field-templates）。
function fieldsFor(ch: string): ChannelField[] {
  const schema = schemas.value[ch];
  if (schema?.config_fields?.length) return schema.config_fields;
  return buildChannelFields(ch, channels.value[ch]).map((f) => ({
    ...f,
    label: f.name as LocalizedText,
  }));
}

const fields = computed(() => (editing.value ? fieldsFor(editing.value) : []));

function openEdit(ch: string) {
  saveMsg.value = null;
  conflictPrompt.value = null;
  const cur = { ...channels.value[ch] };
  Reflect.deleteProperty(cur, IS_BUILTIN_KEY); // API 元数据，不入 PUT body（console 同款剥离）
  draft.value = cur;
  editing.value = ch;
}

function setField(name: string, value: unknown) {
  draft.value = { ...draft.value, [name]: value };
}

async function doPut(ch: null | string, payload: Record<string, unknown>) {
  if (!ch) return;
  const { workerName } = props;
  saving.value = true;
  saveMsg.value = null;
  try {
    const res = await atFetch(`${base(workerName)}/${encodeURIComponent(ch)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as {
          detail?: string;
          error?: string;
          message?: string;
        };
        if (typeof body.detail === 'string' && body.detail)
          detail = body.detail;
        else if (typeof body.message === 'string' && body.message)
          detail = body.message;
        else if (typeof body.error === 'string' && body.error)
          detail = body.error;
      } catch {
        // non-JSON
      }
      saveMsg.value = { kind: 'err', text: `保存失败：${detail}` };
      return;
    }
    const persisted =
      res.headers.get('x-agentteams-minio-persisted') ?? 'skipped';
    // 读回验证（插件同款）：保存后 GET，比对发出 payload 的每个键
    // （只比发出的键——服务端对未发字段补默认值，全量比对会假不一致）
    let readbackNote = '';
    try {
      const rb = await atFetch(
        `${base(workerName)}/${encodeURIComponent(ch)}`,
        { cache: 'no-store' },
      );
      if (rb.ok) {
        const got = (await rb.json()) as Record<string, unknown>;
        const mismatch = Object.keys(payload).filter(
          (f) => String(payload[f] ?? '') !== String(got[f] ?? ''),
        );
        readbackNote =
          mismatch.length > 0
            ? `读回不一致（${mismatch.join(', ')}），请手动核对`
            : '读回验证通过';
      }
    } catch {
      readbackNote = '读回验证不可用';
    }
    let persistNote = 'MinIO 读回跳过';
    if (persisted === 'true') persistNote = 'MinIO 基线已收敛';
    else if (persisted === 'false')
      persistNote = 'MinIO 基线未收敛（参考值，非写失败）';
    saveMsg.value = {
      kind: 'ok',
      text: `已保存 · ${readbackNote} · ${persistNote}`,
    };
    channels.value = {
      ...channels.value,
      [ch]: { ...channels.value[ch], ...payload },
    };
    editing.value = null;
    void loadHealth(channels.value, workerName);
  } catch (error) {
    saveMsg.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : '保存失败',
    };
  } finally {
    saving.value = false;
  }
}

async function handleSave() {
  const ch = editing.value;
  if (!ch || saving.value) return;
  const { workerName } = props;
  const payload: Record<string, unknown> = { ...draft.value };
  Reflect.deleteProperty(payload, IS_BUILTIN_KEY);
  // console 频道保存强制 enabled（mirror console keepConsoleEnabled——
  // 防把 worker 自己的 console 频道关掉）
  if (ch === 'console') payload.enabled = true;
  // conflict-check 预检（mirror console handleSubmit：仅 enabled 时查；
  // 2.0.x worker 无此路由 → 上游 404 透传 = 版本门 → warn 继续，不阻塞保存）
  if (payload.enabled === true) {
    try {
      const c = await atFetch(
        `${base(workerName)}/${encodeURIComponent(ch)}/conflict-check`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      if (c.ok) {
        const body = (await c.json()) as {
          agents?: ConflictAgent[];
          conflict?: boolean;
        };
        if (body.conflict && (body.agents?.length ?? 0) > 0) {
          conflictPrompt.value = {
            channel: ch,
            agents: body.agents as ConflictAgent[],
            payload,
          };
          return;
        }
      } else {
        console.warn(
          `conflict-check unavailable (HTTP ${c.status}); saving without preflight`,
        );
      }
    } catch (error) {
      console.warn('conflict-check failed; saving without preflight', error);
    }
  }
  void doPut(ch, payload);
}

function confirmConflictSave() {
  if (!conflictPrompt.value) return;
  const { payload } = conflictPrompt.value;
  conflictPrompt.value = null;
  void doPut(editing.value, payload);
}

const conflictNames = computed(() =>
  (conflictPrompt.value?.agents ?? [])
    .map((a) =>
      a.agent_name && a.agent_name !== a.agent_id
        ? `${a.agent_name} (${a.agent_id})`
        : a.agent_id,
    )
    .join('、'),
);

// ── restart ────────────────────────────────────────────────────
const restartMsg = ref<null | PanelMessage>(null);

async function handleRestart(ch: string) {
  const { workerName } = props;
  restartMsg.value = null;
  try {
    const res = await atFetch(
      `${base(workerName)}/${encodeURIComponent(ch)}/restart`,
      { method: 'POST' },
    );
    if (!res.ok) {
      restartMsg.value = {
        kind: 'err',
        text: `restart 失败：HTTP ${res.status}`,
      };
      return;
    }
    const body = (await res.json().catch(() => null)) as null | {
      detail?: string;
      status?: string;
    };
    restartMsg.value = {
      kind: 'ok',
      text: `已重启频道（${body?.status ?? 'restarted'}）`,
    };
    void loadHealth(channels.value, workerName);
  } catch (error) {
    restartMsg.value = {
      kind: 'err',
      text: error instanceof Error ? error.message : 'restart 失败',
    };
  }
}

// ── 二维码登录（wechat/dingtalk 扫描流）────────────────────────
async function handleQrcode(ch: string) {
  const { workerName } = props;
  stopPoll();
  qr.value = null;
  qrError.value = '';
  try {
    const res = await atFetch(
      `${base(workerName)}/${encodeURIComponent(ch)}/qrcode`,
      { cache: 'no-store' },
    );
    if (res.status === 404) {
      qrError.value = '该频道不支持二维码登录（或 qwenpaw 版本无此路由）';
      return;
    }
    if (!res.ok) {
      qrError.value = `二维码获取失败：HTTP ${res.status}`;
      return;
    }
    const body = (await res.json()) as {
      poll_token: string;
      qrcode_img: string;
    };
    qr.value = {
      channel: ch,
      img: body.qrcode_img,
      token: body.poll_token,
      status: 'waiting',
      credentials: {},
    };
    pollTimer = setInterval(async () => {
      try {
        const s = await atFetch(
          `${base(workerName)}/${encodeURIComponent(ch)}/qrcode/status?token=${encodeURIComponent(body.poll_token)}`,
          { cache: 'no-store' },
        );
        if (!s.ok) return;
        const st = (await s.json()) as {
          credentials: Record<string, string>;
          status: QrState['status'];
        };
        if (qr.value) {
          qr.value = {
            ...qr.value,
            status: st.status,
            credentials: st.credentials ?? {},
          };
        }
        if (st.status !== 'waiting') stopPoll();
      } catch {
        // 单次轮询失败忽略
      }
    }, 2000);
  } catch (error) {
    qrError.value = error instanceof Error ? error.message : '二维码获取失败';
  }
}

async function writeBackCredentials() {
  const cur = qr.value;
  if (!cur || cur.status !== 'success') return;
  const { workerName } = props;
  const current = { ...channels.value[cur.channel] };
  Reflect.deleteProperty(current, IS_BUILTIN_KEY);
  const merged = { ...current, ...cur.credentials };
  try {
    const res = await atFetch(
      `${base(workerName)}/${encodeURIComponent(cur.channel)}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(merged),
      },
    );
    if (!res.ok) {
      qrError.value = `凭证回写失败：HTTP ${res.status}`;
      return;
    }
    channels.value = { ...channels.value, [cur.channel]: merged };
    qr.value = null;
    saveMsg.value = { kind: 'ok', text: '扫码凭证已回写并热加载' };
  } catch (error) {
    qrError.value = error instanceof Error ? error.message : '凭证回写失败';
  }
}

// ── 渲染 ───────────────────────────────────────────────────────
const ordered = computed(() =>
  types.value.length > 0
    ? types.value
    : [
        ...Object.keys(schemas.value),
        ...Object.keys(channels.value).filter((c) => !schemas.value[c]),
      ],
);

function toggleEdit(ch: string) {
  saveMsg.value = null;
  restartMsg.value = null;
  if (editing.value === ch) editing.value = null;
  else openEdit(ch);
}
</script>

<template>
  <div
    v-if="state === 'loading'"
    class="flex items-center gap-2 pt-2 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
    频道配置加载中…
  </div>
  <div
    v-else-if="state === 'unavailable'"
    class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
  >
    <AlertCircle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span>{{ UNAVAILABLE_TEXT }}</span>
  </div>
  <div
    v-else-if="state === 'error'"
    class="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
  >
    <AlertCircle class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1">加载失败：{{ loadError }}</span>
    <Button variant="ghost" size="sm" class="h-6 px-2 text-xs" @click="load()">
      <RefreshCw class="mr-1 h-3 w-3" aria-hidden="true" />
      重试
    </Button>
  </div>
  <div v-else class="space-y-2 pt-2">
    <p class="text-muted-foreground">频道接入（#1219）</p>

    <div class="space-y-1">
      <div
        v-for="ch in ordered"
        :key="ch"
        class="rounded-md border border-border/60"
      >
        <div class="flex items-center gap-2 px-2 py-1.5">
          <button
            type="button"
            class="flex items-center gap-1.5 text-xs hover:underline"
            @click="toggleEdit(ch)"
          >
            <ChevronDown
              v-if="editing === ch"
              class="h-3 w-3"
              aria-hidden="true"
            />
            <ChevronRight v-else class="h-3 w-3" aria-hidden="true" />
            <span class="font-medium">{{ schemas[ch]?.label || ch }}</span>
          </button>
          <span class="text-xs text-muted-foreground">{{ ch }}</span>
          <WorkerChannelsPanelHealthDot
            :info="health[ch]"
            :enabled="channels[ch]?.enabled === true"
          />
          <div class="ml-auto flex items-center gap-1">
            <Button
              v-if="QR_CHANNELS.has(ch)"
              variant="ghost"
              size="sm"
              class="h-6 px-1.5 text-xs"
              @click="handleQrcode(ch)"
            >
              <QrCode class="mr-1 h-3 w-3" aria-hidden="true" />
              扫码
            </Button>
            <Button
              variant="ghost"
              size="sm"
              class="h-6 px-1.5 text-xs"
              @click="handleRestart(ch)"
            >
              <RotateCw class="mr-1 h-3 w-3" aria-hidden="true" />
              重启
            </Button>
          </div>
        </div>
        <div
          v-if="editing === ch"
          class="space-y-2 border-t border-border/60 p-2"
        >
          <label v-for="f in fields" :key="f.name" class="block space-y-0.5">
            <span class="text-xs text-muted-foreground">{{
              (localize(f.label) || f.name) + (f.required ? ' *' : '')
            }}</span>
            <WorkerChannelsPanelFieldControl
              :field="f"
              :value="draft[f.name]"
              @change="(v: unknown) => setField(f.name, v)"
            />
            <span v-if="f.help" class="block text-xs text-muted-foreground">{{
              localize(f.help)
            }}</span>
          </label>
          <div
            v-if="conflictPrompt && conflictPrompt.channel === ch"
            class="space-y-1.5 rounded-md border border-red-300 bg-red-50 p-2 dark:border-red-800 dark:bg-red-950/40"
          >
            <p class="text-xs text-red-700 dark:text-red-300">
              Bot 冲突：{{ conflictNames }}正在使用相同的 Bot
              凭据，保存后对方将被挤下线。
            </p>
            <div class="flex items-center gap-2">
              <Button
                variant="destructive"
                size="sm"
                class="h-7 text-xs"
                @click="confirmConflictSave"
              >
                仍要保存
              </Button>
              <Button
                variant="ghost"
                size="sm"
                class="h-7 text-xs"
                @click="conflictPrompt = null"
              >
                取消
              </Button>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <Button
              size="sm"
              class="h-7 text-xs"
              :disabled="saving"
              @click="handleSave()"
            >
              <Loader2
                v-if="saving"
                class="mr-1 h-3 w-3 animate-spin"
                aria-hidden="true"
              />
              <Check v-else class="mr-1 h-3 w-3" aria-hidden="true" />
              保存（热加载免重启）
            </Button>
            <Button
              size="sm"
              variant="ghost"
              class="h-7 text-xs"
              @click="editing = null"
            >
              取消
            </Button>
          </div>
        </div>
        <!-- 二维码块行级渲染（「扫码」按钮在行头，未展开编辑也须可见） -->
        <div
          v-if="qr && qr.channel === ch"
          class="space-y-1 border-t border-border/60 p-2"
        >
          <img
            :src="`data:image/png;base64,${qr.img}`"
            :alt="`扫码登录 ${ch}`"
            class="h-40 w-40"
          />
          <p class="text-xs text-muted-foreground">
            <template v-if="qr.status === 'waiting'">等待扫码…</template>
            <template v-if="qr.status === 'success'">
              扫码成功，可回写凭证。
            </template>
            <template v-if="qr.status === 'fail'">扫码失败，请重试。</template>
            <template v-if="qr.status === 'expired'">
              二维码已过期，请重新获取。
            </template>
          </p>
          <Button
            v-if="qr.status === 'success'"
            size="sm"
            class="h-7 text-xs"
            @click="writeBackCredentials()"
          >
            回写凭证
          </Button>
        </div>
        <WorkerChannelsPanelMsgLine
          v-if="qrError"
          :msg="{ kind: 'err', text: qrError }"
        />
      </div>
    </div>

    <!-- 消息面板级渲染（单例，列表下方——编辑区关闭后仍可见） -->
    <WorkerChannelsPanelMsgLine v-if="saveMsg" :msg="saveMsg" />
    <WorkerChannelsPanelMsgLine v-if="restartMsg" :msg="restartMsg" />
  </div>
</template>
