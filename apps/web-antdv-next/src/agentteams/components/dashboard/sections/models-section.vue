<script setup lang="ts">
import type { AiRoute, LlmProviderResponse } from '@/lib/higress-api';

import { computed, ref, shallowRef } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { useManagers } from '@/hooks/use-agentteams-managers';
import {
  useAiRoutes,
  useDeleteAiRoute,
  useDeleteModel,
  useModels,
} from '@/hooks/use-agentteams-models';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useHigressConsoleAccess } from '@/hooks/use-higress-console-access';
import { PROVIDER_TYPES } from '@/lib/higress-api';
import { buildModelBindings } from '@/lib/model-bindings';
import {
  ArrowLeftRight,
  Key,
  Loader2,
  Pencil,
  Plus,
  Route,
  Server,
  Trash2,
} from '@lucide/vue';

import ManagerModelSetup from './manager-model-setup.vue';
import ConsumerSection from './models-section-consumer-section.vue';
import HigressReferencePanel from './models-section-higress-reference-panel.vue';
import ProviderDialog from './models-section-provider-dialog.vue';
import RateLimitSection from './models-section-rate-limit-section.vue';
import RouteDialog from './models-section-route-dialog.vue';
import RouteProviderSwitchDialog from './models-section-route-provider-switch-dialog.vue';
import RuntimeStatusCard from './models-section-runtime-status-card.vue';
import ModelsSessionFallback from './models-section-session-fallback.vue';

const consoleAccess = useHigressConsoleAccess();
const { data: infrastructure } = useInfrastructure();
const providersQuery = useModels(consoleAccess.canManage);
const routesQuery = useAiRoutes(consoleAccess.canManage);
const { data: managers } = useManagers();
const { data: workers } = useWorkers();
const deleteProvider = useDeleteModel();
const deleteRoute = useDeleteAiRoute();
// undefined = 关闭；null = 新建；对象 = 编辑。
const providerDialog = shallowRef<LlmProviderResponse | null | undefined>(
  undefined,
);
const routeDialog = shallowRef<AiRoute | null | undefined>(undefined);
const switchRoute = shallowRef<AiRoute | null>(null);
const deleteTarget = ref<null | { name: string; type: 'provider' | 'route' }>(
  null,
);

const canManage = consoleAccess.canManage;
const accessLoading = consoleAccess.isLoading;
const accessReason = consoleAccess.reason;
const providersError = providersQuery.error;
const providersLoading = providersQuery.isLoading;
const routesError = routesQuery.error;
const routesLoading = routesQuery.isLoading;

const providers = computed(() => providersQuery.data.value ?? []);
const routes = computed(() => routesQuery.data.value ?? []);
const providerNames = computed(() =>
  providers.value.map((provider) => provider.name),
);
const modelBindings = computed(() =>
  buildModelBindings(
    [...(managers.value ?? []), ...(workers.value ?? [])].map(
      (agent) => agent.model,
    ),
    routes.value,
    providers.value,
  ),
);
const providerInUse = computed(() => {
  const target = deleteTarget.value;
  return target?.type === 'provider'
    ? routes.value
        .filter((route) =>
          route.upstreams.some((upstream) => upstream.provider === target.name),
        )
        .map((route) => route.name)
    : [];
});
const deleting = computed(
  () => deleteProvider.isPending.value || deleteRoute.isPending.value,
);
const deleteFailed = computed(
  () => deleteProvider.isError.value || deleteRoute.isError.value,
);
const deleteErrorMessage = computed(
  () => (deleteProvider.error.value ?? deleteRoute.error.value)?.message,
);

function providerTypeLabel(type: string) {
  return PROVIDER_TYPES.find((item) => item.value === type)?.label || type;
}

function confirmDelete() {
  const target = deleteTarget.value;
  if (!target) return;
  const onSuccess = () => {
    deleteTarget.value = null;
  };
  const onError = () => undefined;
  if (target.type === 'provider') {
    deleteProvider.mutate(target.name, { onSuccess, onError });
  } else {
    deleteRoute.mutate(target.name, { onSuccess, onError });
  }
  // 原版点「删除」后弹窗立即关闭：Radix 在点击处理函数之后紧接着调
  // onOpenChange(false)，那一刻闭包里的 deleting 还是 false。vue-query 的
  // isPending 在 mutate() 里同步变 true，照搬判断会让弹窗停住，所以这里显式
  // 关闭，保持原版的实际表现（失败时没有即时反馈，错误文字要到下次打开删除
  // 确认框才看得到）。
  deleteTarget.value = null;
}
</script>

<template>
  <ModelsSessionFallback
    v-if="!canManage"
    :reason="accessReason"
    :is-loading="accessLoading"
  />
  <div v-else class="space-y-6">
    <SectionHeader
      title="模型管理"
      description="管理 Higress 提供商、路由、模型别名与 Consumer 凭证"
    />
    <ManagerModelSetup />
    <RuntimeStatusCard :higress="infrastructure?.higress" />
    <Card class="glass-card">
      <CardHeader
        class="flex flex-row flex-wrap items-center justify-between gap-3"
      >
        <div class="space-y-1">
          <CardTitle class="flex flex-wrap items-center gap-3 text-base">
            AI 模型提供商
            <span class="text-sm font-normal text-muted-foreground">
              共 {{ providers.length }} 个提供商
            </span>
          </CardTitle>
          <CardDescription>
            协议、Token 故障转移、模型映射与公开高级配置
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          :disabled="deleting"
          @click="providerDialog = null"
        >
          <Plus class="mr-1 size-3.5" aria-hidden="true" />添加提供商
        </Button>
      </CardHeader>
      <CardContent class="space-y-4">
        <p
          v-if="providersError"
          class="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          加载失败：{{ providersError.message }}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>协议</TableHead>
              <TableHead>Token 数</TableHead>
              <TableHead class="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-if="providersLoading">
              <TableCell colspan="5" class="text-center text-muted-foreground">
                <Loader2
                  class="mr-2 inline size-4 animate-spin"
                  aria-hidden="true"
                />加载中...
              </TableCell>
            </TableRow>
            <TableRow v-else-if="providers.length === 0">
              <TableCell
                colspan="5"
                class="py-8 text-center text-muted-foreground"
              >
                <Server
                  class="mx-auto mb-2 size-8 text-muted-foreground/50"
                  aria-hidden="true"
                />暂无 AI 提供商配置
              </TableCell>
            </TableRow>
            <template v-else>
              <TableRow v-for="provider in providers" :key="provider.name">
                <TableCell class="font-medium">
                  <div class="flex items-center gap-2">
                    <Server
                      class="size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />{{ provider.name }}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant="outline" class="text-xs">
                    {{ providerTypeLabel(provider.type) }}
                  </Badge>
                </TableCell>
                <TableCell class="font-mono text-xs text-muted-foreground">
                  {{ provider.protocol || 'openai/v1' }}
                </TableCell>
                <TableCell>
                  <span class="flex items-center gap-1 text-xs">
                    <Key
                      class="size-3 text-muted-foreground"
                      aria-hidden="true"
                    />{{ provider.tokenCount }} 个
                  </span>
                </TableCell>
                <TableCell class="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="编辑提供商"
                    :aria-label="`编辑 ${provider.name}`"
                    :disabled="deleting"
                    @click="providerDialog = provider"
                  >
                    <Pencil class="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="删除提供商"
                    :aria-label="`删除 ${provider.name}`"
                    :disabled="deleting"
                    @click="
                      deleteTarget = { type: 'provider', name: provider.name }
                    "
                  >
                    <Trash2
                      class="size-4 text-destructive"
                      aria-hidden="true"
                    />
                  </Button>
                </TableCell>
              </TableRow>
            </template>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
    <Card class="glass-card">
      <CardHeader
        class="flex flex-row flex-wrap items-center justify-between gap-3"
      >
        <div class="space-y-1">
          <CardTitle class="flex items-center gap-1 text-base">
            AI 路由
            <InfoTip label="AI 路由分发说明">
              AI 路由按 model 别名分发到不同提供商。所有 AI
              路由共享网关路径前缀（默认 /v1），网关通过请求体中的 model
              别名匹配对应路由分发到不同提供商；给不同提供商配置不同的模型映射别名即可实现多路分发。
            </InfoTip>
            <span class="ml-2 text-sm font-normal text-muted-foreground">
              共 {{ routes.length }} 条路由
            </span>
          </CardTitle>
          <CardDescription>
            多上游权重、路径与模型匹配、认证和回退策略
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          :disabled="deleting || providerNames.length === 0"
          @click="routeDialog = null"
        >
          <Plus class="mr-1 size-3.5" aria-hidden="true" />添加路由
        </Button>
      </CardHeader>
      <CardContent class="space-y-4">
        <p
          v-if="providerNames.length === 0"
          class="text-sm text-muted-foreground"
        >
          请先创建至少一个提供商后再添加路由。
        </p>
        <p
          v-if="routesError"
          class="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          加载失败：{{ routesError.message }}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>名称</TableHead>
              <TableHead>路径</TableHead>
              <TableHead>上游提供商</TableHead>
              <TableHead>认证 / 授权 Consumer</TableHead>
              <TableHead class="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-if="routesLoading">
              <TableCell colspan="5" class="text-center text-muted-foreground">
                <Loader2
                  class="mr-2 inline size-4 animate-spin"
                  aria-hidden="true"
                />加载中...
              </TableCell>
            </TableRow>
            <TableRow v-else-if="routes.length === 0">
              <TableCell
                colspan="5"
                class="py-8 text-center text-muted-foreground"
              >
                <Route
                  class="mx-auto mb-2 size-8 text-muted-foreground/50"
                  aria-hidden="true"
                />暂无 AI 路由
              </TableCell>
            </TableRow>
            <template v-else>
              <TableRow v-for="route in routes" :key="route.name">
                <TableCell class="font-medium">
                  <div class="flex items-center gap-2">
                    <Route
                      class="size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />{{ route.name }}
                  </div>
                </TableCell>
                <TableCell class="font-mono text-xs text-muted-foreground">
                  {{ route.pathPredicate.matchValue }}
                </TableCell>
                <TableCell>
                  <div class="flex flex-wrap gap-1">
                    <Badge
                      v-for="upstream in route.upstreams"
                      :key="`${route.name}-${upstream.provider}`"
                      variant="secondary"
                      class="text-xs"
                    >
                      {{ upstream.provider }} ({{ upstream.weight }}%)
                    </Badge>
                  </div>
                </TableCell>
                <TableCell>
                  <div
                    v-if="route.authConfig?.enabled"
                    class="flex flex-wrap items-center gap-1"
                  >
                    <Badge variant="outline" class="text-xs">已启用</Badge>
                    <Badge
                      v-for="consumer in route.authConfig?.allowedConsumers ??
                      []"
                      :key="`${route.name}-c-${consumer}`"
                      variant="secondary"
                      class="text-xs"
                    >
                      {{ consumer }}
                    </Badge>
                    <span
                      v-if="
                        (route.authConfig?.allowedConsumers ?? []).length === 0
                      "
                      class="text-xs text-muted-foreground"
                    >
                      未限定 Consumer
                    </span>
                  </div>
                  <span v-else class="text-xs text-muted-foreground">
                    未启用
                  </span>
                </TableCell>
                <TableCell class="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="切换提供商"
                    :aria-label="`切换 ${route.name} 提供商`"
                    :disabled="deleting"
                    @click="switchRoute = route"
                  >
                    <ArrowLeftRight
                      class="size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="编辑路由"
                    :aria-label="`编辑 ${route.name}`"
                    :disabled="deleting"
                    @click="routeDialog = route"
                  >
                    <Pencil class="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="删除路由"
                    :aria-label="`删除 ${route.name}`"
                    :disabled="deleting"
                    @click="deleteTarget = { type: 'route', name: route.name }"
                  >
                    <Trash2
                      class="size-4 text-destructive"
                      aria-hidden="true"
                    />
                  </Button>
                </TableCell>
              </TableRow>
            </template>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
    <Card class="glass-card">
      <CardHeader>
        <CardTitle class="flex items-center gap-1 text-base">
          请求模型别名绑定
          <InfoTip label="可用状态说明">
            已配置别名仅表示存在模型映射，尚未验证 Worker
            的授权和调用结果。登录后可在 Worker
            编辑页运行「已保存配置的网关验证」确认。
          </InfoTip>
        </CardTitle>
        <CardDescription>
          Manager 和 Worker 的模型别名将由 Higress 路由解析为具体提供商模型
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>请求模型别名</TableHead>
              <TableHead>路由</TableHead>
              <TableHead>提供商</TableHead>
              <TableHead>目标模型</TableHead>
              <TableHead>状态</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow v-if="modelBindings.length === 0">
              <TableCell colspan="5" class="text-center text-muted-foreground">
                暂无请求模型别名绑定
              </TableCell>
            </TableRow>
            <template v-else>
              <TableRow
                v-for="binding in modelBindings"
                :key="`${binding.requestModelAlias}-${binding.routeName}-${binding.providerName}`"
              >
                <TableCell class="font-mono text-xs">
                  {{ binding.requestModelAlias }}
                </TableCell>
                <TableCell>{{ binding.routeName || '-' }}</TableCell>
                <TableCell>{{ binding.providerName || '-' }}</TableCell>
                <TableCell class="font-mono text-xs">
                  {{ binding.targetModel || '-' }}
                </TableCell>
                <TableCell class="flex flex-wrap gap-1">
                  <Badge
                    v-if="binding.conflict"
                    variant="destructive"
                    class="text-xs"
                    title="同一别名匹配了多个路由，请删除多余路由或调整匹配规则"
                  >
                    冲突
                  </Badge>
                  <Badge
                    v-else-if="binding.available"
                    variant="default"
                    class="text-xs"
                    title="已配置别名仅表示存在模型映射，尚未验证该 Worker 的授权和调用结果。登录后可在 Worker 编辑页运行「已保存配置的网关验证」确认。"
                  >
                    可用
                  </Badge>
                  <Badge
                    v-else-if="binding.passthrough"
                    variant="secondary"
                    class="text-xs"
                    title="路由未配置模型映射和匹配规则，直接转发原始模型名。请在路由中添加模型映射规则"
                  >
                    未配置
                  </Badge>
                  <Badge
                    v-else-if="binding.providerName && !binding.targetModel"
                    variant="secondary"
                    class="text-xs"
                    title="模型映射未匹配。请检查路由的模型映射是否包含此别名"
                  >
                    未匹配
                  </Badge>
                  <Badge
                    v-else
                    variant="secondary"
                    class="text-xs"
                    title="未找到对应的路由或提供商。请创建路由并将提供商加入上游"
                  >
                    未绑定
                  </Badge>
                </TableCell>
              </TableRow>
            </template>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
    <ConsumerSection />
    <RateLimitSection :routes="routes" />
    <HigressReferencePanel />
    <ProviderDialog
      :key="`provider-${providerDialog?.name ?? 'new'}-${providerDialog !== undefined}`"
      :open="providerDialog !== undefined"
      :provider="providerDialog ?? null"
      @update:open="(next: boolean) => !next && (providerDialog = undefined)"
    />
    <RouteDialog
      :key="`route-${routeDialog?.name ?? 'new'}-${routeDialog !== undefined}`"
      :open="routeDialog !== undefined"
      :route="routeDialog ?? null"
      :provider-names="providerNames"
      :fallback-config-writable="
        routes.some((item) => item.fallbackConfigWritable)
      "
      @update:open="(next: boolean) => !next && (routeDialog = undefined)"
    />
    <RouteProviderSwitchDialog
      :key="`switch-${switchRoute?.name ?? 'none'}`"
      :open="switchRoute !== null"
      :route="switchRoute"
      :providers="providers"
      @update:open="(next: boolean) => !next && (switchRoute = null)"
    />
    <AlertDialog
      :open="Boolean(deleteTarget)"
      @update:open="
        (next: boolean) => !next && !deleting && (deleteTarget = null)
      "
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            确认删除{{ deleteTarget?.type === 'provider' ? '提供商' : '路由' }}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {{
              deleteTarget?.type === 'provider' && providerInUse.length > 0
                ? `以下路由仍引用该提供商：${providerInUse.join('、')}。删除后这些路由将失效。`
                : `将删除 ${deleteTarget?.name ?? ''}，此操作无法撤销。`
            }}
          </AlertDialogDescription>
          <p v-if="deleteFailed" class="text-sm text-destructive">
            {{ deleteErrorMessage }}
          </p>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="deleting">取消</AlertDialogCancel>
          <AlertDialogAction
            :disabled="deleting"
            class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            @click="confirmDelete"
          >
            <Loader2
              v-if="deleting"
              class="mr-1 inline size-4 animate-spin"
              aria-hidden="true"
            />删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
