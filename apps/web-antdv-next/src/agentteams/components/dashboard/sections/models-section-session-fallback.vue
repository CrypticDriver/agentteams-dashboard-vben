<script setup lang="ts">
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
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
import { useGatewayRouteCatalog } from '@/hooks/use-gateway-route-catalog';
import { Loader2 } from '@lucide/vue';

// Console 会话不可用时的降级视图：保留原因说明 + 追加只读模型网关路由目录
// （Controller #1242，token 鉴权，L1 可读）——治「Console 会话反复失效 → 模型
// 面整块不可用」的实痛：即使 Console 会话挂了，L1 仍能看到已配置的路由/
// 提供商/授权 consumer（编辑仍需有效 Console 会话）。旧 Controller 404 → 隐藏；
// L2 403 → 权限提示。
const props = defineProps<{
  isLoading: boolean;
  reason?: string;
}>();

const catalog = useGatewayRouteCatalog();
</script>

<template>
  <div class="space-y-4">
    <SectionHeader
      title="Higress Console 管理"
      description="模型提供商和 AI 路由由外部 Higress Console 管理"
    />
    <div
      class="rounded-lg border border-border/50 bg-muted/30 p-4 text-sm text-muted-foreground"
    >
      {{
        props.isLoading
          ? '正在检查 Higress Console 状态...'
          : props.reason || '需要有效的 Higress Console 会话'
      }}
    </div>
    <template v-if="!catalog.off">
      <div
        v-if="catalog.noAccess"
        class="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-600"
      >
        仅 L1 管理员可查看只读路由目录（当前会话无权限）。恢复 Console
        会话后即可管理。
      </div>
      <Card v-else class="glass-card">
        <CardHeader>
          <CardTitle class="text-base">模型网关路由（只读降级视图）</CardTitle>
          <CardDescription>
            来自 Controller 只读路由目录（Console
            会话不可用时的降级展示；路由名=网关 /v1 入口，非模型
            ID。编辑仍需有效 Console 会话）
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p v-if="catalog.loading" class="text-sm text-muted-foreground">
            <Loader2
              class="mr-2 inline size-4 animate-spin"
              aria-hidden="true"
            />加载中...
          </p>
          <p
            v-else-if="catalog.routes.length === 0"
            class="text-sm text-muted-foreground"
          >
            暂无 AI 路由（网关未配置路由）
          </p>
          <Table v-else>
            <TableHeader>
              <TableRow>
                <TableHead>路由名</TableHead>
                <TableHead>上游提供商</TableHead>
                <TableHead>授权 Consumer</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="route in catalog.routes" :key="route.name">
                <TableCell class="font-mono text-xs">
                  {{ route.name }}
                </TableCell>
                <TableCell>
                  <div class="flex flex-wrap gap-1">
                    <Badge
                      v-for="(upstream, index) in route.upstreams ?? []"
                      :key="`${route.name}-${upstream.provider}-${index}`"
                      variant="secondary"
                      class="text-xs"
                    >
                      {{ upstream.provider
                      }}{{
                        typeof upstream.weight === 'number'
                          ? ` (${upstream.weight}%)`
                          : ''
                      }}
                    </Badge>
                  </div>
                </TableCell>
                <TableCell>
                  <div class="flex flex-wrap gap-1">
                    <Badge
                      v-for="consumer in route.allowedConsumers ?? []"
                      :key="`${route.name}-c-${consumer}`"
                      variant="outline"
                      class="text-xs"
                    >
                      {{ consumer }}
                    </Badge>
                  </div>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </template>
  </div>
</template>
