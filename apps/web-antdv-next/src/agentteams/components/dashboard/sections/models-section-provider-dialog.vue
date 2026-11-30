<script setup lang="ts">
import type {
  CreateLlmProviderRequest,
  LlmProviderResponse,
  ProviderForm,
} from '@/lib/higress-api';

import { computed, ref, shallowRef } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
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
import { Label } from '@/components/ui/label';
import { atFetch } from '@/core/request';
import { toast } from '@/core/toast';
import {
  useAiRoutes,
  useCreateAiRoute,
  useCreateModel,
  useUpdateModel,
} from '@/hooks/use-agentteams-models';
import {
  PROVIDER_TYPES,
  PROVIDERS_NEED_BASE_URL,
  serializeProviderForm,
  serializeRouteForm,
  validateProviderForm,
} from '@/lib/higress-api';
import { AlertTriangle, Loader2, Play, Zap } from '@lucide/vue';

import { newProviderForm, providerToForm } from './models-section';
import MappingEditor from './models-section-mapping-editor.vue';

const props = defineProps<{
  open: boolean;
  provider: LlmProviderResponse | null;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

type Failover = NonNullable<ProviderForm['tokenFailoverConfig']>;

const create = useCreateModel();
const update = useUpdateModel();
const createRoute = useCreateAiRoute();
const { data: routes } = useAiRoutes();
const form = shallowRef<ProviderForm>(
  props.provider ? providerToForm(props.provider) : newProviderForm(),
);
const tokenInput = ref('');
const errors = ref<string[]>([]);
const testing = ref(false);
const testResult = ref<null | {
  latencyMs?: number;
  message: string;
  success: boolean;
}>(null);
const editing = computed(() => Boolean(props.provider));
const pending = computed(
  () => create.isPending.value || update.isPending.value,
);

function setForm(patch: Partial<ProviderForm>) {
  form.value = { ...form.value, ...patch };
}

// After creating a provider, wire it into an auto route so Manager/Worker
// forms can immediately select the configured model aliases. Skipped when the
// provider is already referenced by a route or when editing, or when no model
// mappings are configured (empty-predicate routes would match all aliases and
// cause binding table noise).
function autoWireProviderRoute(providerName: string) {
  if (
    (routes.value ?? []).some((route) =>
      route.upstreams.some((upstream) => upstream.provider === providerName),
    )
  )
    return;
  if (form.value.modelMappings.length === 0) {
    toast.info(
      `提供商 ${providerName} 已创建。请手动创建 AI 路由并配置模型映射，或添加模型映射后重试。`,
    );
    return;
  }
  const routeName = `agentteams-${providerName}`;
  const modelPredicates = form.value.modelMappings
    .map((mapping) => ({
      matchType: 'EXACT' as const,
      matchValue: mapping.pattern.trim(),
    }))
    .filter(
      (predicate) =>
        predicate.matchValue &&
        !predicate.matchValue.includes('*') &&
        !predicate.matchValue.startsWith('~'),
    );
  createRoute.mutate(
    serializeRouteForm({
      name: routeName,
      pathPredicate: {
        matchType: 'PRE',
        matchValue: form.value.pathPrefix || '/v1',
      },
      upstreams: [
        {
          provider: providerName,
          weight: 100,
          modelMappings: form.value.modelMappings,
        },
      ],
      modelPredicates,
      authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
    }),
    {
      onSuccess: () =>
        toast.success(
          `已自动创建路由 ${routeName}，可在 Manager/Worker 中直接选择模型`,
        ),
      onError: (error) =>
        toast.error(
          `服务商已创建，但自动接入路由失败：${error.message}。可手动创建路由。`,
        ),
    },
  );
}

async function handleTest() {
  testResult.value = null;
  const token = tokenInput.value.split(',')[0]?.trim() || '';
  testing.value = true;
  try {
    const res = await atFetch('/api/agentteams/models/probe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: form.value.type,
        protocol: form.value.protocol,
        token,
        baseUrl: form.value.baseUrl || undefined,
      }),
    });
    const data = await res.json();
    testResult.value = data;
  } catch (error) {
    testResult.value = {
      success: false,
      message: error instanceof Error ? error.message : '请求失败',
    };
  } finally {
    testing.value = false;
  }
}

function submit() {
  const tokens = tokenInput.value
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
  const next = {
    ...form.value,
    tokens: tokens.length > 0 ? tokens : form.value.tokens,
  };
  const nextErrors = validateProviderForm(next, editing.value);
  if (nextErrors.length > 0) {
    errors.value = nextErrors;
    return;
  }
  const onSuccess = () => emit('update:open', false);
  if (props.provider) {
    update.mutate(
      { name: props.provider.name, data: serializeProviderForm(next, true) },
      {
        onSuccess,
        onError: (error) => {
          errors.value = [error.message];
        },
      },
    );
  } else {
    const payload = serializeProviderForm(next) as CreateLlmProviderRequest;
    create.mutate(payload, {
      onSuccess: () => {
        onSuccess();
        autoWireProviderRoute(payload.name);
      },
      onError: (error) => {
        errors.value = [error.message];
      },
    });
  }
}

const failover = computed<Failover>(
  () =>
    form.value.tokenFailoverConfig ?? {
      enabled: false,
      failureThreshold: 1,
      successThreshold: 1,
      healthCheckInterval: 30,
      healthCheckModel: '',
    },
);

function setFailover(patch: Partial<Failover>) {
  setForm({ tokenFailoverConfig: { ...failover.value, ...patch } });
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => emit('update:open', next)"
  >
    <DialogContent
      class="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-3xl"
    >
      <DialogHeader>
        <DialogTitle class="flex items-center gap-1">
          {{ editing ? `编辑提供商 - ${props.provider?.name}` : '创建提供商' }}
          <InfoTip label="提供商配置步骤">
            <span class="block">
              第 1 步：填写供应商名称、类型和 API Key。
            </span>
            <span class="mt-1 block">
              第 2 步：非官方地址需填写自定义 Base URL，并以 /v1 或 /v3 结尾。
            </span>
            <span class="mt-1 block">
              第 3
              步：在「模型映射」中填写请求别名和实际模型名。保存后会自动创建路由。
            </span>
          </InfoTip>
        </DialogTitle>
        <DialogDescription>
          配置 AI 模型供应商，填入 API Key 后即可在路由中引用
        </DialogDescription>
      </DialogHeader>
      <div class="space-y-4 py-2">
        <div class="grid gap-3 md:grid-cols-4">
          <div>
            <Label>名称 *</Label>
            <Input
              :disabled="editing || pending"
              :value="form.name"
              placeholder="例如 my-provider"
              @update:value="(name: string) => setForm({ name })"
            />
          </div>
          <div>
            <Label>类型 *</Label>
            <select
              :disabled="pending"
              class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              :value="form.type"
              @change="
                (event: Event) =>
                  setForm({ type: (event.target as HTMLSelectElement).value })
              "
            >
              <option
                v-for="type in PROVIDER_TYPES"
                :key="type.value"
                :value="type.value"
              >
                {{ type.label }}
              </option>
            </select>
          </div>
          <div>
            <Label>协议</Label>
            <select
              :disabled="pending"
              class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              :value="form.protocol"
              @change="
                (event: Event) =>
                  setForm({
                    protocol: (event.target as HTMLSelectElement)
                      .value as ProviderForm['protocol'],
                  })
              "
            >
              <option value="openai/v1">openai/v1</option>
              <option value="original">original</option>
            </select>
            <p class="text-xs text-muted-foreground mt-0.5">
              绝大多数用 openai/v1
            </p>
          </div>
          <div>
            <Label>网关路径前缀</Label>
            <Input
              :disabled="pending"
              :value="form.pathPrefix || '/v1'"
              placeholder="/v1"
              @update:value="(pathPrefix: string) => setForm({ pathPrefix })"
            />
          </div>
        </div>
        <div>
          <div class="flex items-center gap-1">
            <Label>
              {{
                editing
                  ? `新增 Token（当前 ${props.provider?.tokenCount ?? 0} 个，留空保留）`
                  : 'API Key *（多个用逗号分隔）'
              }}
            </Label>
            <InfoTip label="API Key 测试说明">
              输入 API Key 后点「测试连通性」验证是否可用。多个 Key
              用英文逗号分隔可实现负载轮换。
            </InfoTip>
          </div>
          <div class="flex gap-2">
            <Input
              v-model:value="tokenInput"
              :disabled="pending || testing"
              type="password"
              class="flex-1"
              placeholder="sk-... 或 ark-..."
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              :disabled="testing || (!tokenInput && !editing)"
              @click="handleTest"
            >
              <Loader2
                v-if="testing"
                class="w-3.5 h-3.5 mr-1 animate-spin"
                aria-hidden="true"
              />
              <Play v-else class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              测试连通性
            </Button>
          </div>
        </div>
        <div
          v-if="testResult"
          :class="`flex items-center gap-2 text-xs p-2 rounded ${testResult.success ? 'bg-emerald-500/10 text-emerald-600' : 'bg-destructive/10 text-destructive'}`"
        >
          <Zap
            v-if="testResult.success"
            class="w-3.5 h-3.5 shrink-0"
            aria-hidden="true"
          />
          <AlertTriangle
            v-else
            class="w-3.5 h-3.5 shrink-0"
            aria-hidden="true"
          />
          {{ testResult.message }}
          <span
            v-if="testResult.latencyMs != null"
            class="text-muted-foreground"
          >
            ({{ testResult.latencyMs }}ms)
          </span>
          <InfoTip label="连通性测试范围">
            连通性测试以上游 API Key 直连提供商，不经过网关；指定 Worker
            经网关的可调用性请在该 Worker 编辑页运行「已保存配置的网关验证」。
          </InfoTip>
        </div>
        <div v-if="PROVIDERS_NEED_BASE_URL.has(form.type)">
          <div class="flex items-center gap-1">
            <Label>自定义 Base URL</Label>
            <InfoTip label="Base URL 填写说明">
              不填则用官方地址。必须以 /v1 或 /v3 结尾，指向 OpenAI 兼容的 Chat
              Completions API。
            </InfoTip>
          </div>
          <Input
            :disabled="pending"
            :value="form.baseUrl ?? ''"
            placeholder="https://api.example.com/v1"
            @update:value="(baseUrl: string) => setForm({ baseUrl })"
          />
        </div>
        <div class="space-y-3 rounded-md border p-3">
          <div class="flex items-center gap-2">
            <Input
              id="provider-failover"
              class="size-4"
              type="checkbox"
              :checked="failover.enabled"
              :disabled="pending"
              @update:checked="(enabled: boolean) => setFailover({ enabled })"
            />
            <Label for="provider-failover">启用 Token 故障转移</Label>
          </div>
          <div v-if="failover.enabled" class="grid gap-3 md:grid-cols-4">
            <div>
              <Label>失败阈值</Label>
              <Input
                :disabled="pending"
                type="number"
                min="1"
                :value="failover.failureThreshold"
                @update:value="
                  (value: string) =>
                    setFailover({ failureThreshold: Number(value) })
                "
              />
            </div>
            <div>
              <Label>成功阈值</Label>
              <Input
                :disabled="pending"
                type="number"
                min="1"
                :value="failover.successThreshold"
                @update:value="
                  (value: string) =>
                    setFailover({ successThreshold: Number(value) })
                "
              />
            </div>
            <div>
              <Label>检查间隔（秒）</Label>
              <Input
                :disabled="pending"
                type="number"
                min="1"
                :value="failover.healthCheckInterval"
                @update:value="
                  (value: string) =>
                    setFailover({ healthCheckInterval: Number(value) })
                "
              />
            </div>
            <div>
              <Label>健康检查模型</Label>
              <Input
                :disabled="pending"
                :value="failover.healthCheckModel"
                @update:value="
                  (healthCheckModel: string) =>
                    setFailover({ healthCheckModel })
                "
              />
            </div>
          </div>
        </div>
        <MappingEditor
          label="模型映射（请求别名 → 实际模型）"
          :value="form.modelMappings"
          @update:value="(modelMappings) => setForm({ modelMappings })"
        />
        <div
          v-if="errors.length > 0"
          class="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <p v-for="error in errors" :key="error">{{ error }}</p>
        </div>
      </div>
      <DialogFooter>
        <Button
          variant="outline"
          :disabled="pending"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button :disabled="pending" @click="submit">
          <Loader2
            v-if="pending"
            class="mr-1 size-4 animate-spin"
            aria-hidden="true"
          />
          {{ editing ? '保存修改' : '创建提供商' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
