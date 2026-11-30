<script setup lang="ts">
import type { AiRoute, RouteForm } from '@/lib/higress-api';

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
import {
  useCreateAiRoute,
  useUpdateAiRoute,
} from '@/hooks/use-agentteams-models';
import {
  parseFallbackConfig,
  serializeRouteForm,
  summarizeFallbackConfig,
  validateRouteForm,
} from '@/lib/higress-api';
import { Loader2, Plus, Trash2 } from '@lucide/vue';

import { newRouteForm, routeToForm } from './models-section';
import ConsumerNamesInput from './models-section-consumer-names-input.vue';
import MappingEditor from './models-section-mapping-editor.vue';

const props = defineProps<{
  fallbackConfigWritable: boolean;
  open: boolean;
  providerNames: string[];
  route: AiRoute | null;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

type Upstream = RouteForm['upstreams'][number];
type ModelPredicate = RouteForm['modelPredicates'][number];

const FALLBACK_PLACEHOLDER = '{\n  "maxRetries": 2\n}';

const create = useCreateAiRoute();
const update = useUpdateAiRoute();
// routeToForm 的结果与查询缓存共享 pathPredicate / modelPredicates 等引用，
// 表单一律整体替换，不就地修改。
const form = shallowRef<RouteForm>(
  props.route ? routeToForm(props.route) : newRouteForm(props.providerNames),
);
const fallbackJson = ref(
  props.route?.fallbackConfig
    ? JSON.stringify(props.route.fallbackConfig, null, 2)
    : '',
);
const errors = ref<string[]>([]);
const editing = computed(() => Boolean(props.route));
const pending = computed(
  () => create.isPending.value || update.isPending.value,
);

function setForm(patch: Partial<RouteForm>) {
  form.value = { ...form.value, ...patch };
}

function submit() {
  const parsedFallback = parseFallbackConfig(fallbackJson.value);
  const next = { ...form.value, fallbackConfig: parsedFallback.config };
  const nextErrors = [
    ...validateRouteForm(next, props.providerNames),
    ...(parsedFallback.error ? [parsedFallback.error] : []),
  ];
  if (nextErrors.length > 0) {
    errors.value = nextErrors;
    return;
  }
  const payload = serializeRouteForm(next);
  const onSuccess = () => emit('update:open', false);
  const onError = (error: Error) => {
    errors.value = [error.message];
  };
  if (props.route) {
    update.mutate(
      { name: props.route.name, data: payload },
      { onSuccess, onError },
    );
  } else {
    create.mutate(payload, { onSuccess, onError });
  }
}

function updateUpstream(index: number, patch: Partial<Upstream>) {
  setForm({
    upstreams: form.value.upstreams.map((upstream, upstreamIndex) =>
      upstreamIndex === index ? { ...upstream, ...patch } : upstream,
    ),
  });
}

function selectedByOthers(index: number) {
  return new Set(
    form.value.upstreams
      .filter((_, upstreamIndex) => upstreamIndex !== index)
      .map((item) => item.provider)
      .filter(Boolean),
  );
}

function updatePredicate(index: number, patch: Partial<ModelPredicate>) {
  setForm({
    modelPredicates: form.value.modelPredicates.map((item, itemIndex) =>
      itemIndex === index ? { ...item, ...patch } : item,
    ),
  });
}

function setAuth(patch: Partial<RouteForm['authConfig']>) {
  setForm({ authConfig: { ...form.value.authConfig, ...patch } });
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => emit('update:open', next)"
  >
    <DialogContent
      class="max-h-[90vh] max-w-[95vw] overflow-y-auto sm:max-w-4xl"
    >
      <DialogHeader>
        <DialogTitle>
          {{ editing ? `编辑路由 - ${props.route?.name}` : '创建 AI 路由' }}
        </DialogTitle>
        <DialogDescription>
          路由决定请求模型别名如何匹配到上游提供商。每个上游可配置独立的模型映射。
        </DialogDescription>
      </DialogHeader>
      <div class="space-y-4 py-2">
        <div class="grid gap-3 md:grid-cols-3">
          <div>
            <Label>路由名称 *</Label>
            <Input
              :disabled="editing || pending"
              :value="form.name"
              placeholder="例如 agentteams-ark"
              @update:value="(name: string) => setForm({ name })"
            />
          </div>
          <div>
            <Label>路径匹配类型</Label>
            <select
              :disabled="pending"
              class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value="PRE"
            >
              <option value="PRE">前缀（PRE）</option>
            </select>
          </div>
          <div>
            <Label>路径匹配 *</Label>
            <Input
              :disabled="pending"
              :value="form.pathPredicate.matchValue"
              @update:value="
                (matchValue: string) =>
                  setForm({
                    pathPredicate: { ...form.pathPredicate, matchValue },
                  })
              "
            />
          </div>
        </div>
        <div class="space-y-3 rounded-md border p-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1">
              <Label>上游提供商与权重</Label>
              <InfoTip label="上游权重说明">
                选择提供商并设置流量权重。多上游时权重总和必须为 100。
              </InfoTip>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              :disabled="pending"
              @click="
                setForm({
                  upstreams: [
                    ...form.upstreams,
                    { provider: '', weight: 0, modelMappings: [] },
                  ],
                })
              "
            >
              <Plus class="mr-1 size-3" aria-hidden="true" />添加上游
            </Button>
          </div>
          <div
            v-for="(upstream, index) in form.upstreams"
            :key="index"
            class="space-y-2 rounded border p-3"
          >
            <div class="grid gap-2 md:grid-cols-[1fr_110px_36px]">
              <select
                aria-label="上游提供商"
                :disabled="pending"
                class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
                :value="upstream.provider"
                @change="
                  (event: Event) =>
                    updateUpstream(index, {
                      provider: (event.target as HTMLSelectElement).value,
                    })
                "
              >
                <option value="">选择提供商...</option>
                <option
                  v-for="name in props.providerNames"
                  :key="name"
                  :value="name"
                  :disabled="selectedByOthers(index).has(name)"
                >
                  {{ name }}
                </option>
              </select>
              <Input
                aria-label="上游权重"
                :disabled="pending"
                type="number"
                min="0"
                max="100"
                :value="upstream.weight"
                @update:value="
                  (value: string) =>
                    updateUpstream(index, { weight: Number(value) })
                "
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                :disabled="pending || form.upstreams.length === 1"
                aria-label="删除上游"
                @click="
                  setForm({
                    upstreams: form.upstreams.filter(
                      (_, upstreamIndex) => upstreamIndex !== index,
                    ),
                  })
                "
              >
                <Trash2 class="size-4 text-destructive" aria-hidden="true" />
              </Button>
            </div>
            <MappingEditor
              label="上游模型映射（仅对此上游生效，覆盖提供商级别映射）"
              :value="upstream.modelMappings"
              @update:value="
                (modelMappings) => updateUpstream(index, { modelMappings })
              "
            />
          </div>
        </div>
        <div class="space-y-3 rounded-md border p-3">
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1">
              <Label>请求模型匹配</Label>
              <InfoTip label="模型匹配规则说明">
                <span class="block">精确（EXACT）：只匹配指定的模型别名。</span>
                <span class="mt-1 block">
                  前缀（PRE）：匹配以该值开头的所有别名，不要加 *。
                </span>
                <span class="mt-1 block">
                  不添加任何匹配规则会变成通配符路由，容易造成绑定表混乱。
                </span>
              </InfoTip>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              :disabled="pending"
              @click="
                setForm({
                  modelPredicates: [
                    ...form.modelPredicates,
                    { matchType: 'EXACT', matchValue: '' },
                  ],
                })
              "
            >
              <Plus class="mr-1 size-3" aria-hidden="true" />添加匹配
            </Button>
          </div>
          <p
            v-if="form.modelPredicates.length === 0"
            class="text-xs text-muted-foreground italic"
          >
            尚未添加匹配规则，当前为通配符路由（不推荐）
          </p>
          <div
            v-for="(predicate, index) in form.modelPredicates"
            :key="index"
            class="grid gap-2 md:grid-cols-[150px_1fr_36px]"
          >
            <select
              aria-label="模型匹配类型"
              :disabled="pending"
              class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              :value="predicate.matchType"
              @change="
                (event: Event) =>
                  updatePredicate(index, {
                    matchType: (event.target as HTMLSelectElement).value,
                  })
              "
            >
              <option value="EXACT">精确（EXACT）</option>
              <option value="PRE">前缀（PRE）</option>
            </select>
            <Input
              aria-label="模型匹配值"
              :disabled="pending"
              :value="predicate.matchValue"
              :placeholder="
                predicate.matchType === 'EXACT'
                  ? '例: deepseek-chat'
                  : '例: kimi-'
              "
              @update:value="
                (matchValue: string) => updatePredicate(index, { matchValue })
              "
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              :disabled="pending"
              aria-label="删除模型匹配"
              @click="
                setForm({
                  modelPredicates: form.modelPredicates.filter(
                    (_, itemIndex) => itemIndex !== index,
                  ),
                })
              "
            >
              <Trash2 class="size-4 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div class="space-y-3 rounded-md border p-3">
          <div class="flex items-center gap-2">
            <Input
              id="route-auth"
              class="size-4"
              type="checkbox"
              :checked="form.authConfig.enabled"
              :disabled="pending"
              @update:checked="(enabled: boolean) => setAuth({ enabled })"
            />
            <Label for="route-auth">启用认证</Label>
            <InfoTip label="路由认证与授权说明">
              新增路由不会自动授权已有 Worker。保存后请在 Consumers
              中检查绑定范围，并在 Worker
              编辑页验证已保存模型；提供商连接成功不代表 Worker 已有访问权限。
            </InfoTip>
          </div>
          <div v-if="form.authConfig.enabled" class="flex items-center gap-2">
            <Input
              id="key-auth"
              class="size-4"
              type="checkbox"
              :checked="
                form.authConfig.allowedCredentialTypes.includes('key-auth')
              "
              :disabled="pending"
              @update:checked="
                (checked: boolean) =>
                  setAuth({
                    allowedCredentialTypes: checked ? ['key-auth'] : [],
                  })
              "
            />
            <Label for="key-auth">Key Auth</Label>
          </div>
          <div v-if="form.authConfig.enabled" class="space-y-2">
            <div class="flex items-center gap-1">
              <Label for="route-consumers">授权 Consumer（逗号分隔）</Label>
              <InfoTip label="Consumer 授权说明">
                只授权此路由；Worker Consumer 通常为
                worker-加运行时名称。保存后在 Worker
                编辑页验证，不要通过关闭认证解决授权失败。
              </InfoTip>
            </div>
            <ConsumerNamesInput
              :value="form.authConfig.allowedConsumers || []"
              :disabled="pending"
              @update:value="
                (allowedConsumers) => setAuth({ allowedConsumers })
              "
            />
          </div>
        </div>
        <div>
          <Label>回退配置</Label>
          <textarea
            v-if="props.fallbackConfigWritable"
            :disabled="pending"
            class="min-h-28 w-full rounded-md border border-input bg-transparent p-3 font-mono text-sm"
            :value="fallbackJson"
            :placeholder="FALLBACK_PLACEHOLDER"
            @input="
              (event: Event) =>
                (fallbackJson = (event.target as HTMLTextAreaElement).value)
            "
          ></textarea>
          <p
            v-else
            class="mt-2 rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground"
          >
            {{ summarizeFallbackConfig(props.route?.fallbackConfig) }}。当前
            Higress Console API 版本仅提供只读摘要。
          </p>
        </div>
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
          {{ editing ? '保存修改' : '创建路由' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
