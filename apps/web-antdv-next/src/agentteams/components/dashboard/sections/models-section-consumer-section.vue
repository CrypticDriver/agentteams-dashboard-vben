<script setup lang="ts">
import { ref } from 'vue';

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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/core/toast';
import { useConsumers } from '@/hooks/use-agentteams-consumers';
import {
  useBindConsumer,
  useCreateConsumer,
  useDeleteConsumer,
} from '@/hooks/use-agentteams-mutations';
import { formatErrorMessage } from '@/lib/api-error';
import {
  AlertTriangle,
  Key,
  Link2,
  Loader2,
  Plus,
  Trash2,
  Users,
} from '@lucide/vue';

const {
  data: consumers,
  isLoading: consumersLoading,
  error: consumersError,
  listUnsupported: consumerListUnsupported,
} = useConsumers();
const createConsumer = useCreateConsumer();
const deleteConsumer = useDeleteConsumer();
const bindConsumer = useBindConsumer();
const showAdd = ref(false);
const consumerName = ref('');
const consumerKey = ref('');
const consumerPendingDeletion = ref<null | string>(null);
const createdKey = ref<null | { key: string; name: string }>(null);

async function copyCreatedKey() {
  if (!createdKey.value) return;
  try {
    await navigator.clipboard.writeText(createdKey.value.key);
    toast.success('API Key 已复制');
  } catch {
    toast.error('复制失败，请手动选中复制');
  }
}

async function handleCreate() {
  // 原版回调闭包里的 consumerName / consumerKey 是点击那一刻的值，
  // 后面清空输入框不影响提示文案与绑定请求——这里先取出来。
  const name = consumerName.value;
  const key = consumerKey.value;
  if (!name.trim()) return;
  try {
    const created = await createConsumer.mutateAsync({
      name: name.trim(),
      credential_key: key.trim() || undefined,
    });
    if (created?.api_key) {
      // The full key lives in memory only and is shown until dismissed;
      // it is never written to localStorage or the notification store.
      createdKey.value = { name: name.trim(), key: created.api_key };
      toast.success(`Consumer "${name}" 已创建，请及时复制 API Key`);
    } else {
      toast.success(`Consumer "${name}" 已创建`);
    }
    consumerName.value = '';
    consumerKey.value = '';
    showAdd.value = false;
    try {
      await bindConsumer.mutateAsync(name.trim());
      toast.success(`Consumer "${name}" 已自动绑定到 AI 路由`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `自动绑定失败：${error.message}`
          : '自动绑定失败',
      );
    }
  } catch (error: unknown) {
    toast.error(error instanceof Error ? error.message : '创建失败');
  }
}

async function handleBind(name: string) {
  try {
    await bindConsumer.mutateAsync(name);
    toast.success(`Consumer "${name}" 已绑定到 AI 路由`);
  } catch (error: unknown) {
    toast.error(error instanceof Error ? error.message : '绑定失败');
  }
}

async function handleDelete() {
  if (!consumerPendingDeletion.value) return;
  try {
    await deleteConsumer.mutateAsync(consumerPendingDeletion.value);
    toast.success('Consumer 已删除');
    consumerPendingDeletion.value = null;
  } catch (error: unknown) {
    toast.error(error instanceof Error ? error.message : '删除失败');
  }
}

function confirmDeletion() {
  void handleDelete();
  // 原版点「删除」后弹窗立即关闭：Radix 在点击处理函数之后紧接着调
  // onOpenChange(false)，那一刻闭包里的 isPending 还是 false。vue-query 的
  // isPending 在 mutateAsync() 里同步变 true，照搬判断会让弹窗停住，所以这里
  // 显式关闭，保持原版的实际表现（结果只通过 toast 反馈）。
  consumerPendingDeletion.value = null;
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-semibold flex items-center gap-2">
        <Users
          class="size-4 text-violet-500"
          aria-hidden="true"
        />Consumers（认证凭证）
      </h3>
      <Button variant="outline" size="sm" @click="showAdd = !showAdd">
        <Plus class="mr-1 size-3.5" aria-hidden="true" />添加 Consumer
      </Button>
    </div>
    <div
      v-if="createdKey"
      class="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3"
    >
      <AlertTriangle
        class="mt-0.5 size-4 shrink-0 text-amber-500"
        aria-hidden="true"
      />
      <div class="flex-1 text-xs">
        <p class="font-medium">Consumer "{{ createdKey.name }}" 已创建</p>
        <p class="mt-1 break-all font-mono text-sm">{{ createdKey.key }}</p>
        <p class="mt-1 text-muted-foreground">
          API Key 仅在本次显示，关闭后将无法再次查看，请立即复制保存。
        </p>
      </div>
      <div class="flex shrink-0 gap-2">
        <Button
          variant="outline"
          size="sm"
          aria-label="复制 API Key"
          @click="copyCreatedKey"
        >
          复制
        </Button>
        <Button variant="ghost" size="sm" @click="createdKey = null">
          关闭
        </Button>
      </div>
    </div>
    <div
      v-if="showAdd"
      class="flex items-end gap-2 p-3 border border-border rounded-lg bg-card/50"
    >
      <div class="flex-1">
        <Label class="text-xs">名称</Label>
        <Input
          v-model:value="consumerName"
          placeholder="consumer-name"
          class="h-8 text-sm"
        />
      </div>
      <div class="flex-1">
        <Label class="text-xs">API Key (可选)</Label>
        <Input
          v-model:value="consumerKey"
          placeholder="留空自动生成"
          type="password"
          class="h-8 text-sm"
        />
      </div>
      <Button
        size="sm"
        :disabled="!consumerName.trim() || createConsumer.isPending.value"
        @click="handleCreate"
      >
        <Loader2
          v-if="createConsumer.isPending.value"
          class="mr-1 size-3.5 animate-spin"
          aria-hidden="true"
        />
        <template v-else>创建</template>
      </Button>
      <Button variant="ghost" size="sm" @click="showAdd = false">取消</Button>
    </div>
    <div
      v-if="consumerListUnsupported"
      class="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-muted-foreground"
    >
      <AlertTriangle
        class="size-4 text-amber-500 shrink-0 mt-0.5"
        aria-hidden="true"
      />
      <p>
        当前 Controller 版本缺少 GET /api/v1/gateway/consumers 接口，无法获取
        Consumer 列表，仍可创建新 Consumer。
      </p>
    </div>
    <div
      v-if="consumersError"
      class="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
    >
      <AlertTriangle class="size-4 shrink-0 mt-0.5" aria-hidden="true" />
      <p>Consumer 列表加载失败: {{ formatErrorMessage(consumersError) }}</p>
    </div>
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>名称</TableHead>
          <TableHead>凭证</TableHead>
          <TableHead class="text-right">操作</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-if="consumersLoading">
          <TableCell colspan="3" class="text-center text-muted-foreground">
            <Loader2
              class="mr-2 inline size-4 animate-spin"
              aria-hidden="true"
            />加载中...
          </TableCell>
        </TableRow>
        <TableRow v-else-if="consumers?.length === 0">
          <TableCell colspan="3" class="text-center text-muted-foreground">
            暂无 Consumer
          </TableCell>
        </TableRow>
        <template v-else>
          <TableRow v-for="consumer in consumers" :key="consumer.name">
            <TableCell class="font-medium">
              <div class="flex items-center gap-2">
                <Key
                  class="size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />{{ consumer.name }}
              </div>
            </TableCell>
            <TableCell>
              <Badge v-if="consumer.status" variant="outline" class="text-xs">
                {{ consumer.status }}
              </Badge>
            </TableCell>
            <TableCell class="text-right">
              <Button
                variant="ghost"
                size="sm"
                title="绑定到 AI 路由"
                :aria-label="`绑定 ${consumer.name}`"
                :disabled="
                  bindConsumer.isPending.value || deleteConsumer.isPending.value
                "
                @click="handleBind(consumer.name)"
              >
                <Link2
                  class="size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :aria-label="`删除 ${consumer.name}`"
                :disabled="
                  bindConsumer.isPending.value || deleteConsumer.isPending.value
                "
                @click="consumerPendingDeletion = consumer.name"
              >
                <Trash2 class="size-4 text-destructive" aria-hidden="true" />
              </Button>
            </TableCell>
          </TableRow>
        </template>
      </TableBody>
    </Table>
    <AlertDialog
      :open="Boolean(consumerPendingDeletion)"
      @update:open="
        (next: boolean) =>
          !next &&
          !deleteConsumer.isPending.value &&
          (consumerPendingDeletion = null)
      "
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认删除 Consumer</AlertDialogTitle>
          <AlertDialogDescription>
            将删除 {{ consumerPendingDeletion ?? '' }}
            的认证凭证。依赖该凭证的调用将无法通过 Higress 认证。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="deleteConsumer.isPending.value">
            取消
          </AlertDialogCancel>
          <AlertDialogAction
            :disabled="deleteConsumer.isPending.value"
            class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            @click="confirmDeletion"
          >
            <Loader2
              v-if="deleteConsumer.isPending.value"
              class="mr-1 inline size-4 animate-spin"
              aria-hidden="true"
            />删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
