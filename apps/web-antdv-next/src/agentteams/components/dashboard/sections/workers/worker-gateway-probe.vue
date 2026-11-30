<script setup lang="ts">
import { ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import { agentteamsApi } from '@/lib/agentteams-api';
import { apiUrl } from '@/lib/api-base';

const props = defineProps<{
  workerName: string;
}>();

const pending = ref(false);
const results = ref<string[]>([]);

async function verify(kind: 'mcp' | 'model') {
  pending.value = true;
  results.value = [];
  try {
    const saved = await agentteamsApi.getWorker(props.workerName);
    const targets =
      kind === 'model'
        ? [undefined]
        : (saved.mcpServers || []).map((server) => server.name);
    if (targets.length === 0) {
      results.value = ['尚未保存 MCP 配置。'];
      return;
    }
    for (const server of targets) {
      const response = await atFetch(
        apiUrl(
          `/api/agentteams/workers/${encodeURIComponent(props.workerName)}/gateway-probe`,
        ),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind, server }),
        },
      );
      const body = (await response.json().catch(() => null)) as null | {
        error?: string;
        message?: string;
        success?: boolean;
      };
      const message =
        response.status === 404 || response.status === 405
          ? 'Controller 暂不支持此验证，请升级后重试。'
          : body?.message || body?.error || `HTTP ${response.status}`;
      results.value = [
        ...results.value,
        `${server || saved.model || '模型'}：${response.ok && body?.success ? '验证通过' : '未通过'} · ${message}`,
      ];
    }
  } catch {
    results.value = ['验证请求失败，请检查连接与权限。'];
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <div class="space-y-2 rounded border p-3 text-xs">
    <div class="flex items-center gap-1">
      <p class="font-medium">已保存配置的网关验证</p>
      <InfoTip label="网关验证说明">
        <span class="block">
          验证使用该 Worker 的 Consumer 身份，不使用上游 API
          Key。请先保存修改；表单中尚未保存的模型与 MCP 不参与验证。
        </span>
        <span class="mt-1 block">
          请求由 Controller 发出。模型验证会产生一次最多 8 个输出 token
          的推理调用；MCP 验证仅初始化并读取工具列表，不执行工具。
        </span>
        <span class="mt-1 block">
          未授权时，请管理员在「模型管理 → Consumers」检查 AI 路由绑定范围；MCP
          需通过 Manager 或 Higress 授权。这里不会自动扩大权限。
        </span>
        <span class="mt-1 block">
          验证成功表示当前 Consumer 能完成该探测，不代表业务链路端到端可用。
        </span>
      </InfoTip>
    </div>
    <div class="flex gap-2">
      <Button
        type="button"
        variant="outline"
        :disabled="pending"
        @click="verify('model')"
      >
        验证已保存模型
      </Button>
      <Button
        type="button"
        variant="outline"
        :disabled="pending"
        @click="verify('mcp')"
      >
        验证已保存 MCP
      </Button>
    </div>
    <div role="status">
      <p v-if="pending">正在验证…</p>
      <p v-for="(result, index) in results" :key="index" class="break-words">
        {{ result }}
      </p>
    </div>
  </div>
</template>
