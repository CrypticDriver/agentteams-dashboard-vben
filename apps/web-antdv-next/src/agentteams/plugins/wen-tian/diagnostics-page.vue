<script setup lang="ts">
import type {
  HumanResponse,
  InfrastructureInfo,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { DashboardPluginApi } from '@/lib/plugins/types';

import type {
  CheckResult,
  ClusterStatusSnapshot,
  Severity,
  VersionSnapshot,
} from './lib/diagnostics';

import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { atFetch } from '@/core/request';
import { toast } from '@/core/toast';
import { apiUrl } from '@/lib/api-base';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  Bot,
  CheckCircle2,
  Container,
  Copy,
  FileDown,
  FolderSearch,
  Heart,
  Loader2,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCheck,
  Users,
} from '@lucide/vue';

import DiagnosisModelSelect from './diagnosis-model-select.vue';
import DiagnosisReport from './diagnosis-report.vue';
import {
  asNumber,
  asString,
  buildReport,
  collectSSE,
  filenameFromDisposition,
  isObject,
  RANGE_OPTIONS,
} from './lib/diagnostics';
import SummaryStat from './summary-stat.vue';

// ────────────────────────────────────────────
// Standalone page (extension point: route)
// ────────────────────────────────────────────

const props = defineProps<{ api: DashboardPluginApi }>();

const cluster = shallowRef<ClusterStatusSnapshot | null>(null);
const version = shallowRef<null | VersionSnapshot>(null);
const workers = shallowRef<WorkerResponse[]>([]);
const teams = shallowRef<TeamResponse[]>([]);
const humans = shallowRef<HumanResponse[]>([]);
const infra = shallowRef<InfrastructureInfo | null>(null);
const loading = ref(false);
const fetchError = ref<null | string>(null);
const copied = ref(false);

// ── AI 日志分析诊断（merged: symptom + collection settings + model） ──
const symptom = ref('');
const range = ref('1h');
const redact = ref(true);
const container = ref('');
const room = ref('');
const model = ref('');
const diagRunning = ref(false);
const diagProgress = shallowRef<{
  message: string;
  pct: number;
  phase: string;
}>({ phase: '', pct: 0, message: '' });
const diagAnswer = ref('');
const diagError = ref<null | string>(null);
const diagMeta = shallowRef<null | { finishedAt: number; model: string }>(null);
// FUNC-05: abort channel for the SSE diagnosis stream — the old request
// must stop when the user re-runs the diagnosis or leaves the page.
let diagAbort: AbortController | null = null;

onBeforeUnmount(() => diagAbort?.abort());

const zipping = ref(false);

const matrix = useMatrixStore();
const matrixReady = computed(
  () =>
    matrix.value.isLoggedIn &&
    !!matrix.value.accessToken &&
    !!matrix.value.homeserver,
);

async function refresh(): Promise<void> {
  loading.value = true;
  fetchError.value = null;
  try {
    const [rawStatus, rawVersion, rawWorkers, rawTeams, rawHumans, rawInfra] =
      await Promise.all([
        props.api.dashboard.getClusterStatus(),
        props.api.dashboard.getVersion(),
        props.api.dashboard.listWorkers(),
        props.api.dashboard.listTeams(),
        props.api.dashboard.listHumans(),
        props.api.http.get<unknown>('/api/agentteams/infrastructure/'),
      ]);
    if (isObject(rawStatus)) {
      cluster.value = {
        totalWorkers: asNumber(rawStatus.totalWorkers) ?? 0,
        totalTeams: asNumber(rawStatus.totalTeams) ?? 0,
        totalHumans: asNumber(rawStatus.totalHumans) ?? 0,
        kubeMode: !!rawStatus.kubeMode,
      };
    }
    if (isObject(rawVersion)) {
      version.value = {
        controller: asString(rawVersion.controller),
        dashboard: asString(rawVersion.dashboard),
      };
    }
    workers.value = Array.isArray(rawWorkers)
      ? (rawWorkers as WorkerResponse[])
      : [];
    teams.value = Array.isArray(rawTeams) ? (rawTeams as TeamResponse[]) : [];
    humans.value = Array.isArray(rawHumans)
      ? (rawHumans as HumanResponse[])
      : [];
    infra.value = isObject(rawInfra) ? (rawInfra as InfrastructureInfo) : null;
  } catch (error) {
    fetchError.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void refresh();
});

const runningWorkers = computed(
  () =>
    workers.value.filter((w) => w.phase === 'Running' || w.phase === 'Ready')
      .length,
);
const activeTeams = computed(
  () => teams.value.filter((t) => t.phase === 'Active').length,
);
const activeHumans = computed(
  () => humans.value.filter((h) => h.phase === 'Active').length,
);

// ── Rich health checks (feed the snapshot injected into the AI prompt) ──

const checks = computed(() => {
  const result: CheckResult[] = [];

  // 1. Deployment mode
  result.push({
    id: 'deployment-mode',
    label: '部署模式',
    severity: cluster.value ? 'ok' : 'warn',
    detail: cluster.value
      ? `${cluster.value.kubeMode ? 'Kubernetes (incluster)' : 'Embedded (standalone)'}`
      : '尚未获取到集群状态',
  });

  // 2. Controller / Dashboard version
  const ctrlVer = version.value?.controller ?? '未知';
  const dashVer = version.value?.dashboard ?? '未知';
  const verOk = version.value?.controller && version.value?.dashboard;
  result.push({
    id: 'version-consistency',
    label: '版本信息',
    severity: verOk ? 'ok' : 'warn',
    detail: verOk
      ? `Controller ${ctrlVer} · Dashboard ${dashVer}`
      : `Controller ${ctrlVer} · Dashboard ${dashVer}（无法读取完整版本）`,
  });

  // 3. Workers — rich analysis
  const totalW = workers.value.length;
  const runningW = workers.value.filter(
    (w) => w.phase === 'Running' || w.phase === 'Ready',
  ).length;
  const failedW = workers.value.filter((w) => w.phase === 'Failed').length;
  const pendingW = workers.value.filter((w) => w.phase === 'Pending').length;
  const updatingW = workers.value.filter((w) => w.phase === 'Updating').length;
  const sleepingW = workers.value.filter((w) => w.phase === 'Sleeping').length;
  const workerMsgs = workers.value
    .filter((w) => w.message)
    .slice(0, 3)
    .map((w) => `${w.name}: ${w.message}`)
    .join('；');
  result.push({
    id: 'workers',
    label: 'Workers',
    severity:
      failedW > 0 ? 'error' : pendingW > 0 && totalW > 0 ? 'warn' : 'ok',
    detail: `${runningW}/${totalW} 运行中${failedW > 0 ? ` · ${failedW} Failed` : ''}${pendingW > 0 ? ` · ${pendingW} Pending` : ''}${updatingW > 0 ? ` · ${updatingW} Updating` : ''}${sleepingW > 0 ? ` · ${sleepingW} Sleeping` : ''}${workerMsgs ? ` · ${workerMsgs}` : ''}`,
  });

  // 4. Teams — rich analysis
  const totalT = teams.value.length;
  const activeT = teams.value.filter((t) => t.phase === 'Active').length;
  const degradedT = teams.value.filter((t) => t.phase === 'Degraded').length;
  const failedT = teams.value.filter((t) => t.phase === 'Failed').length;
  const workerMismatch = teams.value.filter(
    (t) => t.totalWorkers > 0 && t.readyWorkers < t.totalWorkers,
  ).length;
  result.push({
    id: 'teams',
    label: '团队',
    severity:
      failedT > 0
        ? 'error'
        : degradedT > 0 || workerMismatch > 0
          ? 'warn'
          : 'ok',
    detail: `${activeT}/${totalT} 活跃${degradedT > 0 ? ` · ${degradedT} Degraded` : ''}${failedT > 0 ? ` · ${failedT} Failed` : ''}${workerMismatch > 0 ? ` · ${workerMismatch}  Workers不足` : ''}`,
  });

  // 5. Humans
  const totalH = humans.value.length;
  const activeH = humans.value.filter((h) => h.phase === 'Active').length;
  const failedH = humans.value.filter((h) => h.phase === 'Failed').length;
  result.push({
    id: 'humans',
    label: 'Humans',
    severity:
      failedH > 0 ? 'error' : totalH > 0 && activeH === 0 ? 'warn' : 'ok',
    detail: `${activeH}/${totalH} 活跃${failedH > 0 ? ` · ${failedH} Failed` : ''}`,
  });

  // 6. Infrastructure — richer
  const minioOk = !!infra.value?.minio?.healthy;
  const matrixOk = !!infra.value?.matrix?.healthy;
  const higressOk = !!infra.value?.higress?.healthy;
  const k8sOk = !!infra.value?.kubernetes?.healthy;
  const ctrlOk = !!infra.value?.controller?.healthy;
  const infraSev: Severity = infra.value
    ? minioOk && matrixOk && higressOk && k8sOk && ctrlOk
      ? 'ok'
      : minioOk || matrixOk || higressOk
        ? 'warn'
        : 'error'
    : 'warn';
  result.push({
    id: 'infra',
    label: '基础设施',
    severity: infraSev,
    detail: [
      `MinIO ${minioOk ? '✓' : '✗'}`,
      `Matrix ${matrixOk ? '✓' : '✗'}`,
      `Higress ${higressOk ? '✓' : '✗'}`,
      k8sOk ? `K8s ✓` : null,
      ctrlOk ? `Controller ✓` : null,
    ]
      .filter(Boolean)
      .join(' · '),
  });

  // 7. Aggregate severity
  const errorCount = result.filter((c) => c.severity === 'error').length;
  const warnCount = result.filter((c) => c.severity === 'warn').length;
  result.push({
    id: 'severity-rollup',
    label: '健康汇总',
    severity: errorCount > 0 ? 'error' : warnCount > 0 ? 'warn' : 'ok',
    detail:
      errorCount > 0
        ? `${errorCount} 项异常、${warnCount} 项警告，建议立即处理`
        : warnCount > 0
          ? `${warnCount} 项警告，建议排查`
          : '全部正常，系统健康',
  });

  return result;
});

function handleCopyReport(): void {
  navigator.clipboard
    .writeText(
      [
        '# 问天诊断报告',
        `生成时间：${new Date().toISOString()}`,
        '',
        `Workers: ${workers.value.length} (运行中 ${workers.value.filter((w) => w.phase === 'Running' || w.phase === 'Ready').length})`,
        `团队: ${teams.value.length} (活跃 ${teams.value.filter((t) => t.phase === 'Active').length})`,
        `Humans: ${humans.value.length} (活跃 ${humans.value.filter((h) => h.phase === 'Active').length})`,
        `部署模式: ${cluster.value?.kubeMode ? 'K8s' : 'Embedded'}`,
        `Controller: ${version.value?.controller ?? '未知'}`,
        `Dashboard: ${version.value?.dashboard ?? '未知'}`,
      ].join('\n'),
    )
    .then(
      () => {
        copied.value = true;
        toast.success('诊断报告已复制到剪贴板');
        setTimeout(() => {
          copied.value = false;
        }, 2000);
      },
      () => toast.error('复制失败，请手动复制'),
    );
}

async function handleDiagnose(): Promise<void> {
  if (!symptom.value.trim()) {
    toast.warning('请填写症状描述');
    return;
  }
  // FUNC-05: abort any in-flight stream before starting a new one.
  diagAbort?.abort();
  const controller = new AbortController();
  diagAbort = controller;
  diagRunning.value = true;
  diagError.value = null;
  diagAnswer.value = '';
  diagMeta.value = null;
  diagProgress.value = { phase: 'init', pct: 0, message: '准备中…' };
  try {
    const headers: Record<string, string> = {};
    if (matrixReady.value) {
      headers.Authorization = `Bearer ${matrix.value.accessToken}`;
    }
    const snapshot = buildReport({
      cluster: cluster.value,
      version: version.value,
      workers: workers.value,
      teams: teams.value,
      humans: humans.value,
      infra: infra.value,
      checks: checks.value,
    });
    const body = {
      range: range.value,
      redact: redact.value,
      container: container.value.trim() || undefined,
      room: room.value.trim() || undefined,
      homeserver: matrixReady.value ? matrix.value.homeserver : undefined,
      symptom: symptom.value.trim(),
      model: model.value.trim() || undefined,
      snapshot,
    };
    const modelLabel = model.value.trim() || '默认模型';
    for await (const { event, data } of collectSSE(
      apiUrl('/api/agentteams/wen-tian/logs'),
      body,
      headers,
      controller.signal,
    )) {
      if (event === 'progress' && isObject(data)) {
        const d = data as Record<string, unknown>;
        diagProgress.value = {
          phase: String(d.phase ?? ''),
          pct: typeof d.pct === 'number' ? d.pct : 0,
          message: String(d.message ?? ''),
        };
      } else if (event === 'chunk' && isObject(data)) {
        const d = data as Record<string, unknown>;
        if (typeof d.content === 'string') {
          diagAnswer.value += d.content;
        }
      } else if (event === 'result' && isObject(data)) {
        const d = data as Record<string, unknown>;
        if (typeof d.answer === 'string') {
          diagAnswer.value = d.answer;
          diagMeta.value = { model: modelLabel, finishedAt: Date.now() };
          toast.success('AI 日志分析诊断完成');
        }
      } else if (event === 'error' && isObject(data)) {
        const d = data as Record<string, unknown>;
        if (typeof d.error === 'string') {
          // oxlint-disable-next-line unicorn/prefer-type-error -- 抛的是服务端回传的业务错误，不是类型错误（与原版一致）
          throw new Error(d.error);
        }
      }
    }
  } catch (error) {
    // FUNC-05: an abort is an intentional stop (unmount / re-run), not a
    // diagnostic failure — leave the partial answer in place quietly.
    if (controller.signal.aborted) return;
    diagError.value =
      error instanceof Error ? error.message : 'AI 日志分析诊断失败';
    toast.error('AI 日志分析诊断失败');
  } finally {
    if (!controller.signal.aborted) {
      diagRunning.value = false;
    }
    if (diagAbort === controller) {
      diagAbort = null;
    }
  }
}

// Offline ZIP export — the log-collection capability migrated from Settings.
async function handleDownloadZip(): Promise<void> {
  zipping.value = true;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (matrixReady.value) {
      headers.Authorization = `Bearer ${matrix.value.accessToken}`;
    }
    const res = await atFetch(apiUrl('/api/agentteams/debug-log'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        range: range.value,
        redact: redact.value,
        container: container.value.trim() || undefined,
        room: room.value.trim() || undefined,
        homeserver: matrixReady.value ? matrix.value.homeserver : undefined,
      }),
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try {
        const data = await res.json();
        if (data?.error) message = data.error;
      } catch {
        // Non-JSON error body — keep the HTTP status message.
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const filename =
      filenameFromDisposition(res.headers.get('content-disposition')) ??
      `agentteams-debug-log-${Date.now()}.zip`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`日志包已下载：${filename}`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '收集日志失败');
  } finally {
    zipping.value = false;
  }
}

function handleCopyDiagAnswer(): void {
  if (!diagAnswer.value) return;
  navigator.clipboard.writeText(diagAnswer.value).then(
    () => toast.success('诊断报告已复制到剪贴板'),
    () => toast.error('复制失败，请手动复制'),
  );
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between flex-wrap gap-2">
      <div class="flex items-center gap-2">
        <Stethoscope class="w-5 h-5 text-primary" />
        <h2 class="text-lg font-semibold">问天诊断</h2>
        <Badge variant="outline" class="text-xs">内置插件</Badge>
      </div>
      <div class="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          :disabled="loading"
          @click="() => void refresh()"
        >
          <RefreshCw
            :class="`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`"
          />
          刷新
        </Button>
        <Button size="sm" :disabled="loading" @click="handleCopyReport">
          <CheckCircle2 v-if="copied" class="w-3.5 h-3.5 mr-1" />
          <Copy v-else class="w-3.5 h-3.5 mr-1" />
          复制报告
        </Button>
      </div>
    </div>

    <div
      v-if="fetchError"
      class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
    >
      数据加载失败：{{ fetchError }}
    </div>

    <!-- Cluster overview stats -->
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
      <SummaryStat
        :icon="Bot"
        label="Workers"
        :value="workers.length"
        :sub="`${runningWorkers} 运行中`"
      />
      <SummaryStat
        :icon="Users"
        label="团队"
        :value="teams.length"
        :sub="`${activeTeams} 活跃`"
      />
      <SummaryStat
        :icon="UserCheck"
        label="Humans"
        :value="humans.length"
        :sub="`${activeHumans} 活跃`"
      />
      <SummaryStat
        :icon="Container"
        label="部署模式"
        :value="cluster ? (cluster.kubeMode ? 'K8s' : 'Embedded') : '--'"
        text-mode
      />
    </div>

    <!-- AI 日志分析诊断 — merged: symptom + log collection settings + model -->
    <Card>
      <CardHeader class="pb-3">
        <CardTitle class="text-sm flex items-center gap-1.5">
          <Sparkles class="w-4 h-4 text-primary" />
          AI 日志分析诊断
          <Badge
            v-if="diagRunning"
            variant="outline"
            class="text-xs ml-auto animate-pulse"
          >
            {{ diagProgress.pct }}%
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent class="space-y-4">
        <!-- 1. Symptom -->
        <div class="space-y-1.5">
          <Label class="text-xs text-muted-foreground">
            症状描述 <span class="text-destructive">*</span>
          </Label>
          <Textarea
            v-model:value="symptom"
            placeholder="例如：Worker 一直 Pending · 团队创建失败 · Matrix 房间没生成 · 模型调用报 429…"
            :rows="3"
            :disabled="diagRunning"
          />
        </div>

        <!-- 2. Log collection settings (migrated from the Settings dialog) -->
        <div
          class="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-3"
        >
          <div
            class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
          >
            <FolderSearch class="w-3.5 h-3.5" />
            日志收集配置
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="space-y-1.5">
              <Label class="text-xs">时间范围</Label>
              <Select v-model:value="range" :disabled="diagRunning">
                <SelectTrigger class="w-full" aria-label="日志时间范围">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="o in RANGE_OPTIONS"
                    :key="o.value"
                    :value="o.value"
                  >
                    {{ o.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-1.5">
              <Label class="text-xs">容器过滤（可选）</Label>
              <Input
                v-model:value="container"
                placeholder="例如 agentteams-worker"
                :disabled="diagRunning"
              />
            </div>
            <div class="space-y-1.5">
              <Label class="text-xs">房间过滤（可选）</Label>
              <Input
                v-model:value="room"
                placeholder="例如 Worker"
                :disabled="diagRunning"
              />
            </div>
          </div>
          <div class="flex items-center justify-between gap-3">
            <div>
              <Label class="flex items-center gap-1.5 text-xs">
                <ShieldCheck class="w-3.5 h-3.5" />
                PII 脱敏
              </Label>
              <p class="text-xs text-muted-foreground">
                自动屏蔽手机号、邮箱、API Key、Token 等敏感信息（建议保持开启）
              </p>
            </div>
            <Switch v-model:checked="redact" :disabled="diagRunning" />
          </div>
          <div
            class="flex items-center gap-2 text-xs rounded-md border bg-muted/50 px-2 py-1.5"
          >
            <MessageSquareText class="w-3.5 h-3.5 shrink-0" />
            <span v-if="matrixReady">
              已登录 Matrix，诊断与日志包将包含房间消息。
            </span>
            <span v-else class="text-muted-foreground">
              未登录 Matrix，将跳过房间消息（仅收集容器日志与 Agent 会话）。
            </span>
          </div>
          <div class="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              :disabled="zipping || diagRunning"
              @click="() => void handleDownloadZip()"
            >
              <Loader2 v-if="zipping" class="w-3.5 h-3.5 mr-1 animate-spin" />
              <FileDown v-else class="w-3.5 h-3.5 mr-1" />
              {{ zipping ? '正在收集，请稍候…' : '仅收集日志 ZIP' }}
            </Button>
          </div>
        </div>

        <!-- 3. Model -->
        <div class="space-y-1.5">
          <Label class="text-xs text-muted-foreground">诊断模型</Label>
          <DiagnosisModelSelect v-model:value="model" :disabled="diagRunning" />
        </div>

        <!-- 4. Action -->
        <div class="flex items-center gap-3 flex-wrap">
          <Button
            :disabled="diagRunning || !symptom.trim()"
            @click="() => void handleDiagnose()"
          >
            <Loader2 v-if="diagRunning" class="w-4 h-4 mr-1 animate-spin" />
            <Sparkles v-else class="w-4 h-4 mr-1" />
            {{ diagRunning ? '诊断中…' : 'AI 日志分析诊断' }}
          </Button>
          <span class="text-xs text-muted-foreground">
            按上方配置实时采集容器日志 / Agent 会话 / Matrix
            消息，结合症状与环境快照生成结构化诊断报告
          </span>
        </div>

        <!-- 5. Progress -->
        <div v-if="diagRunning" class="space-y-1.5">
          <Progress :value="diagProgress.pct" />
          <p class="text-xs text-muted-foreground">
            {{ diagProgress.message || '正在收集日志并分析…' }}
          </p>
        </div>

        <!-- 6. Error -->
        <p v-if="diagError" class="text-xs text-destructive">{{ diagError }}</p>

        <!-- 7. Report -->
        <div v-if="diagAnswer" class="rounded-lg border overflow-hidden">
          <div
            class="flex items-center justify-between px-3 py-2 border-b bg-muted/40"
          >
            <div class="flex items-center gap-2 text-xs min-w-0">
              <Heart class="w-3.5 h-3.5 text-primary shrink-0" />
              <span class="font-medium shrink-0">AI 诊断报告</span>
              <span v-if="diagMeta" class="text-muted-foreground truncate">
                · {{ diagMeta.model }} ·
                {{ new Date(diagMeta.finishedAt).toLocaleString('zh-CN') }}
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              class="h-7 shrink-0"
              :disabled="!diagAnswer"
              @click="handleCopyDiagAnswer"
            >
              <Copy class="w-3 h-3 mr-1" />
              复制报告
            </Button>
          </div>
          <div class="p-4 max-h-[32rem] overflow-auto bg-background">
            <DiagnosisReport :content="diagAnswer" :streaming="diagRunning" />
          </div>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
