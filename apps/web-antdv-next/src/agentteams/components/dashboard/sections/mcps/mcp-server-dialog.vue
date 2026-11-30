<script setup lang="ts">
import { computed, reactive, ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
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
import { Textarea } from '@/components/ui/textarea';
import {
  useCreateMcpServer,
  useTestMcpServer,
  useUpdateMcpServer,
} from '@/hooks/use-agentteams-mcps';
import { CheckCircle2, Loader2, Play, XCircle } from '@lucide/vue';

interface McpServerFormValues {
  name: string;
  url: string;
  transport: 'sse' | 'streaminghttp';
  type?: string;
  timeout?: number;
  headers?: Record<string, string>;
  description?: string;
}

const props = defineProps<{
  open: boolean;
  server?: McpServerFormValues & { name: string };
}>();

const emit = defineEmits<{
  success: [];
  'update:open': [open: boolean];
}>();

const TRANSPORT_OPTIONS: { label: string; value: 'sse' | 'streaminghttp' }[] = [
  { value: 'sse', label: 'SSE' },
  { value: 'streaminghttp', label: 'Streamable HTTP (推荐)' },
];

const TYPE_OPTIONS = [
  { value: 'streamable-http-proxy', label: 'Streamable HTTP 代理' },
  { value: 'sse-proxy', label: 'SSE 代理' },
  { value: 'rest-to-mcp', label: 'REST to MCP' },
];

const isEdit = computed(() => !!props.server);

const name = ref(props.server?.name ?? '');
const url = ref(props.server?.url ?? '');
const transport = ref<McpServerFormValues['transport']>(
  props.server ? props.server.transport : 'sse',
);
const type = ref(props.server?.type ?? '');
const timeout = ref(String(props.server?.timeout ?? ''));
const description = ref(props.server?.description ?? '');
const errors = reactive<{ name?: string; url?: string }>({});
let isSubmitted = false;

const nameInput = ref<InstanceType<typeof Input> | null>(null);
const urlInput = ref<InstanceType<typeof Input> | null>(null);

const createMutation = useCreateMcpServer();
const updateMutation = useUpdateMcpServer();
const testMutation = useTestMcpServer();
const isSaving = computed(
  () => createMutation.isPending.value || updateMutation.isPending.value,
);

const headerKeys = ref<string[]>(
  props.server?.headers ? Object.keys(props.server.headers) : [],
);
const headerValues = ref<Record<string, string>>(props.server?.headers || {});
const testResult = ref<null | {
  latencyMs?: number;
  message: string;
  statusCode?: number;
  success: boolean;
}>(null);

function validateName() {
  if (!name.value) {
    errors.name = '请输入服务器名称';
  } else if (
    !isEdit.value &&
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name.value)
  ) {
    errors.name = '仅允许字母、数字、点、下划线、连字符';
  } else {
    errors.name = undefined;
  }
}

function validateUrl() {
  if (!url.value) {
    errors.url = '请输入服务端点 URL';
  } else if (/^https?:\/\/.+/.test(url.value)) {
    errors.url = undefined;
  } else {
    errors.url = '须为有效的 HTTP(S) 地址';
  }
}

function onNameInput(value: string) {
  name.value = value;
  if (isSubmitted) validateName();
}

function onUrlInput(value: string) {
  url.value = value;
  if (isSubmitted) validateUrl();
}

function handleClose() {
  name.value = '';
  url.value = '';
  transport.value = 'sse';
  type.value = '';
  timeout.value = '';
  description.value = '';
  errors.name = undefined;
  errors.url = undefined;
  isSubmitted = false;
  headerKeys.value = [];
  headerValues.value = {};
  testResult.value = null;
  emit('update:open', false);
}

async function onSubmit() {
  isSubmitted = true;
  validateName();
  validateUrl();
  if (errors.name) {
    nameInput.value?.focus();
    return;
  }
  if (errors.url) {
    urlInput.value?.focus();
    return;
  }
  if (!transport.value) return;

  const data = {
    name: name.value,
    url: url.value,
    transport: transport.value,
    type: type.value,
    timeout: timeout.value === '' ? Number.NaN : +timeout.value,
    description: description.value,
  };
  const headers =
    headerKeys.value.length > 0
      ? Object.fromEntries(
          headerKeys.value
            .filter((k) => k.trim())
            .map((k) => [k.trim(), headerValues.value[k] || '']),
        )
      : undefined;

  const payload = { ...data, headers };

  await (isEdit.value
    ? updateMutation.mutateAsync({
        name: data.name,
        data: {
          url: data.url,
          transport: data.transport,
          type: data.type,
          timeout: data.timeout,
          headers,
          description: data.description,
        },
      })
    : createMutation.mutateAsync(payload));
  emit('success');
  handleClose();
}

async function handleTest() {
  testResult.value = null;
  if (!url.value.startsWith('http')) {
    testResult.value = {
      success: false,
      message: '请输入有效的 HTTP(S) URL 后再测试',
    };
    return;
  }
  // The test must carry the form's own auth headers and timeout, otherwise a
  // registered MCP that requires Authorization fails here while the list
  // page (which passes both) succeeds.
  const headers = Object.fromEntries(
    headerKeys.value
      .filter((k) => k.trim())
      .map((k) => [k.trim(), headerValues.value[k] || '']),
  );
  const timeoutValue = Number(timeout.value);
  try {
    const result = await testMutation.mutateAsync({
      url: url.value,
      transport: transport.value,
      timeout:
        Number.isFinite(timeoutValue) && timeoutValue > 0 ? timeoutValue : 8000,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    });
    testResult.value = result;
  } catch (error: unknown) {
    testResult.value = {
      success: false,
      message: error instanceof Error ? error.message : '测试请求失败',
    };
  }
}

function addHeaderRow() {
  headerKeys.value = [...headerKeys.value, ''];
}

function removeHeaderRow(index: number) {
  const key = headerKeys.value[index];
  const nextKeys = headerKeys.value.filter((_, i) => i !== index);
  const nextValues = { ...headerValues.value };
  if (key) Reflect.deleteProperty(nextValues, key);
  headerKeys.value = nextKeys;
  headerValues.value = nextValues;
}

function renameHeaderKey(idx: number, value: string) {
  const nextKeys = [...headerKeys.value];
  const oldKey = nextKeys[idx];
  nextKeys[idx] = value;
  headerKeys.value = nextKeys;
  if (oldKey) {
    const nextValues = { ...headerValues.value };
    nextValues[value] = nextValues[oldKey] || '';
    Reflect.deleteProperty(nextValues, oldKey);
    headerValues.value = nextValues;
  }
}

function setHeaderValue(key: string, value: string) {
  headerValues.value = { ...headerValues.value, [key]: value };
}
</script>

<template>
  <Dialog :open="props.open" @update:open="handleClose">
    <DialogContent class="sm:max-w-lg max-w-[95vw] overflow-hidden">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-1">
          {{ isEdit ? '编辑 MCP 服务器' : '添加 MCP 服务器' }}
          <InfoTip label="MCP 目录配置说明">
            <span class="block">
              仅保存目录配置。地址更新后，已有 Worker
              保持原地址，请逐个重新分配。
            </span>
            <span class="mt-1 block">
              Headers 仅保存在登记中，不会自动注入 Worker。此处测试按登记的
              Headers 直连配置地址，只验证登记地址可达。
            </span>
            <span class="mt-1 block">
              登记或测试成功不代表 Worker 已获网关授权；请在 Worker
              编辑页运行「已保存配置的网关验证」。
            </span>
          </InfoTip>
        </DialogTitle>
      </DialogHeader>
      <form
        class="space-y-4 max-h-[70vh] overflow-y-auto pr-1"
        @submit.prevent="onSubmit"
      >
        <div v-if="isEdit" class="space-y-2">
          <Label for="name">服务器名称</Label>
          <Input
            id="name"
            ref="nameInput"
            name="name"
            :value="name"
            disabled
            @update:value="onNameInput"
          />
          <p v-if="errors.name" class="text-sm text-destructive">
            {{ errors.name }}
          </p>
        </div>
        <div v-else class="space-y-2">
          <Label for="name">
            服务器名称 <span class="text-destructive">*</span>
          </Label>
          <Input
            id="name"
            ref="nameInput"
            name="name"
            :value="name"
            placeholder="my-mcp-server"
            @update:value="onNameInput"
          />
          <p v-if="errors.name" class="text-sm text-destructive">
            {{ errors.name }}
          </p>
        </div>

        <div class="grid grid-cols-2 gap-4">
          <div class="space-y-2">
            <Label for="type">服务器类型</Label>
            <Select
              :default-value="props.server?.type || ''"
              @update:value="(v) => (type = v)"
            >
              <SelectTrigger id="type" class="w-full min-w-0">
                <SelectValue placeholder="选择类型" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="opt in TYPE_OPTIONS"
                  :key="opt.value"
                  :value="opt.value"
                >
                  {{ opt.label }}
                </SelectItem>
              </SelectContent>
            </Select>
            <input type="hidden" name="type" :value="type" />
          </div>

          <div class="space-y-2">
            <Label for="timeout">超时 (ms)</Label>
            <Input
              id="timeout"
              v-model:value="timeout"
              name="timeout"
              type="number"
              placeholder="5000"
            />
          </div>
        </div>

        <div class="space-y-2">
          <Label for="url">
            服务端点 URL <span class="text-destructive">*</span>
          </Label>
          <div class="flex gap-2">
            <Input
              id="url"
              ref="urlInput"
              name="url"
              :value="url"
              placeholder="https://example.com/mcp"
              class="flex-1"
              @update:value="onUrlInput"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              :disabled="testMutation.isPending.value"
              @click="handleTest"
            >
              <Loader2
                v-if="testMutation.isPending.value"
                class="w-3.5 h-3.5 mr-1 animate-spin"
                aria-hidden="true"
              />
              <Play v-else class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              测试
            </Button>
          </div>
          <p v-if="errors.url" class="text-sm text-destructive">
            {{ errors.url }}
          </p>
          <div
            v-if="testResult"
            :class="`flex items-center gap-2 text-xs p-2 rounded ${testResult.success ? 'bg-emerald-500/10 text-emerald-600' : 'bg-destructive/10 text-destructive'}`"
          >
            <CheckCircle2
              v-if="testResult.success"
              class="w-3.5 h-3.5 shrink-0"
              aria-hidden="true"
            />
            <XCircle v-else class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{{ testResult.message }}</span>
            <span
              v-if="
                testResult.latencyMs !== null &&
                testResult.latencyMs !== undefined
              "
              class="text-muted-foreground"
            >
              ({{ testResult.latencyMs }}ms)
            </span>
          </div>
        </div>

        <div class="space-y-2">
          <div class="flex items-center gap-1">
            <Label for="transport">
              传输方式 <span class="text-destructive">*</span>
            </Label>
            <InfoTip label="传输方式说明">
              Streamable HTTP 为 MCP 协议推荐传输方式，支持多客户端连接。
            </InfoTip>
          </div>
          <Select
            :default-value="props.server?.transport || 'sse'"
            @update:value="
              (v) => (transport = v as McpServerFormValues['transport'])
            "
          >
            <SelectTrigger id="transport" class="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="opt in TRANSPORT_OPTIONS"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <input
            id="transport-value"
            type="hidden"
            name="transport"
            :value="transport"
          />
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1">
              <Label>自定义请求头</Label>
              <InfoTip label="自定义请求头说明">
                如 Authorization 或 X-API-Key，用于认证和自定义路由。Headers
                仅保存在登记中，不会自动注入 Worker。
              </InfoTip>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="h-7 text-xs"
              @click="addHeaderRow"
            >
              添加
            </Button>
          </div>
          <div
            v-for="(key, idx) in headerKeys"
            :key="idx"
            class="flex gap-2 items-center"
          >
            <Input
              placeholder="Header 名称"
              :value="key"
              class="flex-1"
              @update:value="(v) => renameHeaderKey(idx, v)"
            />
            <Input
              placeholder="值"
              :value="headerValues[key] || ''"
              class="flex-1"
              @update:value="(v) => setHeaderValue(key, v)"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="h-7 text-xs text-destructive"
              @click="removeHeaderRow(idx)"
            >
              移除
            </Button>
          </div>
        </div>

        <div class="space-y-2">
          <Label for="description">描述（可选）</Label>
          <Textarea
            id="description"
            v-model:value="description"
            name="description"
            placeholder="MCP 服务器用途描述..."
            :rows="2"
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" @click="handleClose">
            取消
          </Button>
          <Button type="submit" :disabled="isSaving">
            {{ isSaving ? '保存中...' : '保存' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
