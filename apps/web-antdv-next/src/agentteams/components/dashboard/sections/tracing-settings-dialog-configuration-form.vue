<script setup lang="ts">
import type { TraceScope } from '@/lib/tracing-types';

// 原 tracing-settings-dialog.tsx 的 ConfigurationForm。
import type { ObservabilityView } from './tracing-settings-dialog';

import { computed, ref, shallowRef } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

import { configuration } from './tracing-settings-dialog';

const props = defineProps<{
  scope: TraceScope;
  value: ObservabilityView;
}>();

const emit = defineEmits<{
  /** 原版 `onSave(value)`。 */
  save: [value: ObservabilityView];
}>();

type Draft = ObservabilityView & {
  collectorHeaders: string;
  secretKey: string;
};
interface ApplyResult {
  message: string;
  name: string;
  success: boolean;
}

const AGENTLOOP_FIELDS = [
  ['region', '地域', 'cn-hangzhou'],
  ['workspace', 'CMS Workspace', '目标 AgentSpace 关联的 CMS Workspace'],
  ['project', 'Trace SLS Project', '从 CMS Workspace 定位的 Trace Project'],
  ['logstore', 'Trace Logstore', '原始 Span 存储，不是 agent-trajectory'],
] as const;

const draft = shallowRef<Draft>({
  ...props.value,
  secretKey: '',
  collectorHeaders: '',
});
const selected = ref<string[]>([]);
const busy = ref(false);
const dirty = ref(false);
const error = ref('');
const notice = ref('');
const results = ref<ApplyResult[]>([]);

const applicableWorkers = computed(() =>
  props.scope.workers.filter((w) =>
    ['hermes', 'qwenpaw'].includes(w.runtime ?? ''),
  ),
);

// `base`：原版 update 闭包里的 draft 是发起操作那一帧的值（见 perform）。
function update(patch: Partial<Draft>, base: Draft = draft.value) {
  draft.value = { ...base, ...patch };
  dirty.value = true;
  notice.value = '';
}

async function perform(action: 'apply' | 'save' | 'test') {
  const current = draft.value;
  busy.value = true;
  error.value = '';
  notice.value = '';
  results.value = [];
  try {
    if (action === 'test') {
      const result = await configuration<{
        message: string;
        projectId: string;
        projectName: string;
      }>('POST', { action, settings: current });
      if (current.backend === 'langfuse' && !current.projectId)
        update({ projectId: result.projectId }, current);
      notice.value = `${result.projectName}：${result.message}`;
    } else if (action === 'save') {
      const result = await configuration<ObservabilityView>('PUT', current);
      emit('save', result);
    } else {
      const result = await configuration<{ results: ApplyResult[] }>('POST', {
        action,
        workers: selected.value,
        revision: props.value.revision,
      });
      results.value = result.results;
    }
  } catch (error_) {
    error.value = error_ instanceof Error ? error_.message : '可观测操作失败';
  } finally {
    busy.value = false;
  }
}

function toggleWorker(name: string, checked: boolean) {
  selected.value = checked
    ? [...selected.value, name]
    : selected.value.filter((item) => item !== name);
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex items-center justify-between rounded-lg border p-3">
      <div>
        <p class="text-sm font-medium">启用 Worker Tracing</p>
        <p class="text-xs text-muted-foreground">
          默认关闭；保存后新建容器自动生效，已有容器需应用配置。
        </p>
      </div>
      <Switch
        aria-label="启用 Worker Tracing"
        :checked="draft.enabled"
        @update:checked="(enabled: boolean) => update({ enabled })"
      />
    </div>
    <label class="block space-y-1 text-xs">
      查询后端
      <Select
        :value="draft.backend"
        @update:value="
          (backend: string) =>
            update({ backend: backend as 'agentloop' | 'langfuse' })
        "
      >
        <SelectTrigger aria-label="查询后端" class="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="langfuse">{{ 'Langfuse' }}</SelectItem>
          <SelectItem value="agentloop">{{ '阿里云 AgentLoop' }}</SelectItem>
        </SelectContent>
      </Select>
    </label>
    <div v-if="draft.backend === 'langfuse'" class="grid gap-3 sm:grid-cols-2">
      <label class="space-y-1 text-xs">
        Langfuse 服务端地址
        <Input
          aria-label="Langfuse 服务端地址"
          placeholder="https://langfuse.example.com"
          :value="draft.langfuseUrl"
          @update:value="(v: string) => update({ langfuseUrl: v })"
        />
      </label>
      <label class="space-y-1 text-xs">
        浏览器访问地址
        <Input
          aria-label="浏览器访问地址"
          placeholder="留空使用服务端地址"
          :value="draft.publicUrl"
          @update:value="(v: string) => update({ publicUrl: v })"
        />
      </label>
      <label class="space-y-1 text-xs">
        Public Key
        <Input
          aria-label="Public Key"
          autocomplete="off"
          :value="draft.publicKey"
          @update:value="(v: string) => update({ publicKey: v })"
        />
      </label>
      <label class="space-y-1 text-xs">
        Secret Key
        <Input
          aria-label="Secret Key"
          type="password"
          autocomplete="new-password"
          :placeholder="
            props.value.secretKeyConfigured ? '已配置，留空保留' : 'sk-lf-…'
          "
          :value="draft.secretKey"
          @update:value="(v: string) => update({ secretKey: v })"
        />
      </label>
      <label class="space-y-1 text-xs">
        Project ID
        <Input
          aria-label="Project ID"
          placeholder="可通过测试连接自动获取"
          :value="draft.projectId"
          @update:value="(v: string) => update({ projectId: v })"
        />
      </label>
    </div>
    <div v-else class="grid gap-3 sm:grid-cols-2">
      <label
        v-for="[key, label, placeholder] in AGENTLOOP_FIELDS"
        :key="key"
        class="space-y-1 text-xs"
      >
        {{ label }}
        <Input
          :aria-label="label"
          :placeholder="placeholder"
          :value="draft.agentloop[key]"
          @update:value="
            (v: string) =>
              update({ agentloop: { ...draft.agentloop, [key]: v } })
          "
        />
      </label>
      <p class="text-xs text-muted-foreground sm:col-span-2">
        查询使用 Dashboard 服务端的阿里云身份，仅需目标 Trace
        数据源的只读权限。请确认此数据源属于所选
        Workspace，并为不同组织隔离数据源。
      </p>
    </div>
    <div class="space-y-3">
      <label class="block space-y-1 text-xs">
        Collector OTLP/HTTP 地址
        <Input
          aria-label="Collector OTLP/HTTP 地址"
          placeholder="http://otel-collector:4318"
          :value="draft.collectorEndpoint"
          @update:value="(v: string) => update({ collectorEndpoint: v })"
        />
      </label>
      <label class="block space-y-1 text-xs">
        Collector Headers
        <Input
          aria-label="Collector Headers"
          type="password"
          autocomplete="new-password"
          :placeholder="
            props.value.collectorHeadersConfigured
              ? '已配置，留空保留'
              : '可选：key=value，多项用逗号分隔'
          "
          :value="draft.collectorHeaders"
          @update:value="(v: string) => update({ collectorHeaders: v })"
        />
      </label>
      <p class="text-xs text-muted-foreground">
        配置统一保存在 Controller。需预先部署已配置目标平台出口的
        Collector，地址需从 Worker 网络可达。Collector Headers
        仅填写采集凭证，查询凭证保留在 Controller。
      </p>
    </div>
    <label class="flex items-center justify-between gap-3 text-sm">
      采集模型和工具的输入输出
      <Switch
        aria-label="采集模型和工具的输入输出"
        :checked="draft.captureContent"
        @update:checked="
          (captureContent: boolean) => update({ captureContent })
        "
      />
    </label>
    <div class="flex flex-wrap gap-2">
      <Button variant="outline" :disabled="busy" @click="perform('test')">
        测试连接
      </Button>
      <Button :disabled="busy" @click="perform('save')">保存配置</Button>
      <span class="self-center text-xs text-muted-foreground">
        {{
          dirty
            ? '有未保存的修改'
            : props.value.revision === 'environment'
              ? '尚未保存配置'
              : '配置已保存'
        }}
      </span>
    </div>
    <p v-if="notice" role="status" class="text-xs text-muted-foreground">
      {{ notice }}
    </p>
    <div class="space-y-3 border-t pt-4">
      <h3 class="text-sm font-medium">应用到 Worker</h3>
      <p class="text-xs text-muted-foreground">
        应用会更新环境变量；运行中的托管容器将重建，可能中断当前任务，休眠中的
        Worker 下次启动生效。仅支持已包含采集适配器的 QwenPaw、Hermes 镜像。
      </p>
      <div class="flex flex-wrap gap-3">
        <label
          v-for="worker in applicableWorkers"
          :key="worker.name"
          class="flex items-center gap-2 text-sm"
        >
          <input
            type="checkbox"
            :checked="selected.includes(worker.name)"
            @change="
              toggleWorker(
                worker.name,
                ($event.target as HTMLInputElement).checked,
              )
            "
          />
          {{ worker.name }}
        </label>
      </div>
      <Button
        variant="outline"
        :disabled="
          busy ||
          dirty ||
          props.value.revision === 'environment' ||
          !selected.length
        "
        @click="perform('apply')"
      >
        应用到所选 Worker（重建生效）
      </Button>
      <p
        v-for="result in results"
        :key="result.name"
        :role="result.success ? 'status' : 'alert'"
        :class="`text-xs ${result.success ? 'text-muted-foreground' : 'text-destructive'}`"
      >
        {{ `${result.name}：${result.message}` }}
      </p>
    </div>
    <p v-if="error" role="alert" class="text-sm text-destructive">
      {{ error }}
    </p>
  </div>
</template>
