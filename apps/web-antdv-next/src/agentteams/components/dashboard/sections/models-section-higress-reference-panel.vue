<script setup lang="ts">
import { ref } from 'vue';

import { ChevronDown, ChevronRight, Info } from '@lucide/vue';

const open = ref(false);
</script>

<template>
  <div class="rounded-lg border border-border/50 bg-muted/30 overflow-hidden">
    <button
      class="w-full flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground hover:bg-muted/50 transition-colors"
      :aria-expanded="open"
      @click="open = !open"
    >
      <Info class="size-3.5 shrink-0" aria-hidden="true" />
      <span>Higress 网关对接参考</span>
      <ChevronDown v-if="open" class="size-3.5 ml-auto" aria-hidden="true" />
      <ChevronRight v-else class="size-3.5 ml-auto" aria-hidden="true" />
    </button>
    <div v-if="open" class="px-4 pb-3 text-xs text-muted-foreground space-y-2">
      <div class="grid gap-2 sm:grid-cols-2">
        <div class="space-y-1">
          <p class="font-medium text-foreground">数据面端点</p>
          <p>
            • <code class="font-mono">POST /v1/chat/completions</code> —
            对话补全（支持流式）
          </p>
          <p>
            • <code class="font-mono">POST /v1/embeddings</code> —
            向量化（memorySearch 使用）
          </p>
          <p>
            • <code class="font-mono">GET /v1/models</code> —
            仅认证/连通性探测（非完整模型列表）
          </p>
          <p>
            •
            <code class="font-mono">POST /mcp-servers/{{ '{name}' }}/mcp</code>
            — MCP Server 端点（Streamable HTTP）
          </p>
        </div>
        <div class="space-y-1">
          <p class="font-medium text-foreground">认证方式</p>
          <p>
            • LLM/MCP：key-auth Bearer，凭据为 Consumer
            <code class="font-mono">GatewayKey</code>
          </p>
          <!-- 下面三处行内 code 紧贴中文标点：oxfmt 的折行与 eslint 的 html-closing-bracket-newline 互相改写，逐段关掉格式化 -->
          <!-- prettier-ignore -->
          <p>• 授权范围：<code class="font-mono">authConfig.allowedConsumers</code></p>
          <p>• 暴露 Worker 端口：无认证（公开）</p>
          <!-- prettier-ignore -->
          <p>• OpenClaw Console：basic-auth（<code class="font-mono">AGENTTEAMS_ADMIN_USER</code>）</p>
        </div>
      </div>
      <p>
        • Gateway 健康探测使用
        <code class="font-mono">POST /v1/chat/completions</code>；仅 404
        判为不可用，401/403 仍视为数据面已服务。
      </p>
      <!-- prettier-ignore -->
      <p>• 嵌入模式默认域名：<code class="font-mono">aigw-local.agentteams.io:8080</code>（容器内）/ <code class="font-mono">:18080</code>（宿主机）。Console：<code class="font-mono">agentteams-controller:8001</code>（容器内）/ <code class="font-mono">:18001</code>（宿主机）。</p>
    </div>
  </div>
</template>
