<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { useMatrixLogin } from '@/hooks/use-matrix';
import { AlertCircle, Lock, LogIn, RefreshCw } from '@lucide/vue';

const emit = defineEmits<{ loginSuccess: [] }>();

const username = ref('');
const password = ref('');
const homeserverUrl = ref('');
const loginMutation = useMatrixLogin();
const { data: infrastructure } = useInfrastructure();

const effectiveHomeserverUrl = computed(
  () => homeserverUrl.value || infrastructure.value?.matrix?.homeserver || '',
);

function handleLogin() {
  if (!username.value || !password.value || !effectiveHomeserverUrl.value) {
    return;
  }
  loginMutation.mutate(
    {
      homeserver: effectiveHomeserverUrl.value,
      username: username.value,
      password: password.value,
    },
    { onSuccess: () => emit('loginSuccess') },
  );
}

function onEnter(event: KeyboardEvent) {
  if (event.key === 'Enter') handleLogin();
}
</script>

<template>
  <Card class="border-border shadow-none">
    <CardContent class="p-6">
      <div class="flex items-center gap-3 mb-4">
        <div
          class="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center"
        >
          <Lock class="w-5 h-5 text-primary" aria-hidden="true" />
        </div>
        <div>
          <h3 class="font-semibold">连接对话</h3>
          <p class="text-xs text-muted-foreground">
            使用你的 AgentTeams 账号继续协作
          </p>
        </div>
      </div>

      <div class="space-y-3">
        <details>
          <summary class="cursor-pointer text-xs text-muted-foreground">
            高级连接设置
          </summary>
          <label class="text-xs text-muted-foreground mb-1 mt-3 block">
            消息服务地址
          </label>
          <Input
            placeholder="http://agentteams-controller:6167"
            :value="effectiveHomeserverUrl"
            class="h-9 text-sm bg-background/50"
            @update:value="homeserverUrl = $event"
          />
          <p
            v-if="infrastructure?.matrix?.homeserver"
            class="text-xs text-muted-foreground mt-1"
          >
            从基础设施自动获取: {{ infrastructure.matrix.homeserver }}
          </p>
        </details>
        <div>
          <label class="text-xs text-muted-foreground mb-1 block">用户名</label>
          <Input
            v-model:value="username"
            placeholder="admin"
            class="h-9 text-sm bg-background/50"
            @keydown="onEnter"
          />
        </div>
        <div>
          <label class="text-xs text-muted-foreground mb-1 block">密码</label>
          <Input
            v-model:value="password"
            type="password"
            placeholder="••••••••"
            class="h-9 text-sm bg-background/50"
            @keydown="onEnter"
          />
        </div>
        <div
          v-if="loginMutation.isError.value"
          class="flex items-center gap-2 text-red-500 text-xs"
        >
          <AlertCircle class="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{{ loginMutation.error.value?.message || '登录失败' }}</span>
        </div>
        <Button
          :disabled="
            loginMutation.isPending.value ||
            !username ||
            !password ||
            !effectiveHomeserverUrl
          "
          class="w-full h-9"
          @click="handleLogin"
        >
          <template v-if="loginMutation.isPending.value">
            <RefreshCw class="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />
            登录中...
          </template>
          <template v-else>
            <LogIn class="w-4 h-4 mr-2" aria-hidden="true" />
            登录
          </template>
        </Button>
      </div>

      <div class="mt-4 p-3 rounded-lg bg-muted/50">
        <p class="text-xs text-muted-foreground">
          使用管理员提供的账号和密码。正常登录工作区后，对话会自动连接。
        </p>
      </div>
    </CardContent>
  </Card>
</template>
