<script setup lang="ts">
import type {
  AiRoute,
  LlmProviderResponse,
  RouteForm,
} from '@/lib/higress-api';

import { computed, ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useUpdateAiRoute } from '@/hooks/use-agentteams-models';
import { PROVIDER_TYPES, serializeRouteForm } from '@/lib/higress-api';
import { Loader2 } from '@lucide/vue';

import { mappingRules } from './models-section';

const props = defineProps<{
  open: boolean;
  providers: LlmProviderResponse[];
  route: AiRoute | null;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const update = useUpdateAiRoute();
const currentProviders = computed(
  () => props.route?.upstreams.map((upstream) => upstream.provider) ?? [],
);
const candidates = computed(() =>
  props.providers.filter(
    (provider) =>
      provider.tokenCount > 0 &&
      !currentProviders.value.includes(provider.name),
  ),
);
const selected = ref('');
const errors = ref<string[]>([]);
const pending = computed(() => update.isPending.value);

function submit() {
  const route = props.route;
  if (!route || !selected.value) return;
  const target = selected.value;
  // Preserve the route structure: keep every upstream (and its model
  // mapping / failover config), only shift weights so the target provider
  // takes 100% of the traffic. Adds the target as a new upstream when it is
  // not part of the route yet.
  // Reuse serializeRouteForm so that modelPredicates matchType is correctly
  // normalised to the API format (EQUAL/PRE) and upstream modelMappings are
  // serialised the same way the form editor does.
  const existing = route.upstreams.some(
    (upstream) => upstream.provider === target,
  );
  const upstreams = route.upstreams.map((upstream) => ({
    ...upstream,
    weight: upstream.provider === target ? 100 : 0,
  }));
  if (!existing) {
    upstreams.push({ provider: target, weight: 100, modelMapping: {} });
  }
  const tempForm: RouteForm = {
    name: route.name,
    pathPredicate: route.pathPredicate,
    upstreams: upstreams.map((u) => ({
      provider: u.provider,
      weight: u.weight,
      modelMappings: mappingRules(u.modelMapping),
    })),
    modelPredicates: route.modelPredicates ?? [],
    authConfig: route.authConfig ?? {
      enabled: true,
      allowedCredentialTypes: ['key-auth'],
    },
    ...(route.fallbackConfig ? { fallbackConfig: route.fallbackConfig } : {}),
  };
  const payload = serializeRouteForm(tempForm);
  update.mutate(
    {
      name: route.name,
      data: { ...payload, domains: route.domains },
    },
    {
      onSuccess: () => {
        emit('update:open', false);
        selected.value = '';
      },
      onError: (error) => {
        errors.value = [error.message];
      },
    },
  );
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => emit('update:open', next)"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-md">
      <DialogHeader>
        <DialogTitle>切换提供商 - {{ props.route?.name }}</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-2">
        <div
          class="rounded-md border border-border/50 bg-muted/30 p-3 text-xs text-muted-foreground"
        >
          <p>
            当前上游提供商：{{
              currentProviders.length > 0 ? currentProviders.join('、') : '-'
            }}
          </p>
          <InfoTip label="切换提供商说明">
            切换将调整权重使目标提供商接管 100% 流量，其余上游权重置
            0；现有上游的模型映射与故障转移配置均保留。若目标提供商尚未在路由中，将追加为新上游，其模型映射为空，需在编辑路由中补充别名映射后才能正常解析。
          </InfoTip>
        </div>
        <div>
          <Label>目标提供商 *</Label>
          <select
            aria-label="目标提供商"
            :disabled="pending"
            class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            :value="selected"
            @change="
              (event: Event) =>
                (selected = (event.target as HTMLSelectElement).value)
            "
          >
            <option value="">选择提供商...</option>
            <option
              v-for="provider in candidates"
              :key="provider.name"
              :value="provider.name"
            >
              {{ provider.name }}（{{
                PROVIDER_TYPES.find((type) => type.value === provider.type)
                  ?.label || provider.type
              }}，{{ provider.tokenCount }} Token）
            </option>
          </select>
          <p v-if="candidates.length === 0" class="mt-2 text-xs text-amber-600">
            没有可切换的提供商（当前路由已使用全部可用提供商）。请先添加新的提供商。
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
        <Button :disabled="pending || !selected" @click="submit">
          <Loader2
            v-if="pending"
            class="mr-1 size-4 animate-spin"
            aria-hidden="true"
          />
          切换并保存
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
