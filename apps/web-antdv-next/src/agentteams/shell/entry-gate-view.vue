<script lang="ts">
import { shallowRef } from 'vue';

/**
 * 同一时刻可能有多份页面外壳在（keep-alive 标签页、嵌套布局），覆盖层全应用只
 * 渲染一份：排在最前面的那个持有者负责渲染。
 */
const holders = shallowRef<readonly symbol[]>([]);

function addHolder(token: symbol): void {
  if (holders.value.includes(token)) return;
  holders.value = [...holders.value, token];
}

function removeHolder(token: symbol): void {
  if (!holders.value.includes(token)) return;
  holders.value = holders.value.filter((item) => item !== token);
}
</script>

<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
} from 'vue';

import LoginPage from '@/components/auth/login-page.vue';
import StatelessLoginPage from '@/components/auth/stateless-login-page.vue';
import BackendSetupPage from '@/components/setup/backend-setup-page.vue';
import SetupWizard from '@/components/setup/setup-wizard.vue';
import { Button } from '@/components/ui/button';
import { AlertCircle, RefreshCw } from '@lucide/vue';

import { reloadEntry, useEntryGate } from './entry-gate';

import '@/styles/index.css';

/**
 * 入口鉴权门未放行时的界面（原版 `app/page.tsx` 里 `AgentTeamsDashboard` 之外的
 * 那几个分支）：后端不可达卡片 / 无状态登录页 / 登录前的后端配置页 / 登录页 /
 * 首次启动向导。原版这些界面独占整个视口；这里页面嵌在宿主布局的内容区里，所以
 * 传送到 body、做成盖住整个视口的覆盖层（宿主的侧栏、顶栏此时不可见也不可点）。
 *
 * `loading` 与 `ready` 时什么都不渲染（原版 `return null` / 渲染外壳）。
 */
const { state, view } = useEntryGate();

const token = Symbol('entry-gate-view');
onMounted(() => addHolder(token));
onActivated(() => addHolder(token));
onDeactivated(() => removeHolder(token));
onBeforeUnmount(() => removeHolder(token));

const visible = computed(
  () =>
    holders.value[0] === token &&
    view.value !== 'loading' &&
    view.value !== 'ready',
);
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="at-root at-entry-gate bg-background"
      :data-view="view"
    >
      <!--
        F7: backend unreachable with a possibly-valid stored credential — a
        retryable card, never the login page (re-login would hit the same
        dead backend and burn the user's password attempt).
      -->
      <div
        v-if="view === 'unreachable'"
        class="min-h-screen flex items-center justify-center bg-background p-4"
      >
        <div
          class="w-full max-w-md rounded-lg border p-6 text-center space-y-3"
        >
          <AlertCircle class="w-8 h-8 mx-auto text-amber-500" />
          <h2 class="text-lg font-semibold">后端不可达</h2>
          <p class="text-sm text-muted-foreground">
            无法连接 Controller
            以校验当前凭据。若你的登录凭据仍然有效，恢复后端连接后重试即可，无需重新登录。
          </p>
          <Button @click="reloadEntry">
            <RefreshCw class="w-4 h-4 mr-2" />
            重试
          </Button>
        </div>
      </div>

      <!--
        F7 stateless: the session probe already told us (reason set) — the
        addresses are browser-side, so the server preSetup gate is skipped
        and the stateless login form renders directly.
      -->
      <StatelessLoginPage
        v-else-if="view === 'stateless-login'"
        :reason="state.staticReason"
        :detail="state.staticDetail"
        :default-homeservers="state.defaultHomeservers ?? undefined"
        :from-data401="state.dataPlaneRejected"
        @login-success="reloadEntry"
      />

      <BackendSetupPage
        v-else-if="view === 'backend-setup'"
        :reconfigure="state.forceSetup"
        @done="reloadEntry"
      />

      <LoginPage
        v-else-if="view === 'login'"
        :data-plane-rejected="state.dataPlaneRejected"
        @login-success="reloadEntry"
      />

      <SetupWizard
        v-else-if="view === 'setup-wizard'"
        @complete="reloadEntry"
      />
    </div>
  </Teleport>
</template>

<style>
/*
 * 盖住宿主布局（Vben 布局各层 z-index 在 199–202），但低于传送到 body 的弹层
 * （antd 的弹层从 1000 起，宿主弹层 --popup-z-index 为 2000），登录页里的下拉、
 * 提示才能显示在上面。
 */
.at-root.at-entry-gate {
  position: fixed;
  inset: 0;
  z-index: 900;
  overflow-y: auto;
}
</style>
