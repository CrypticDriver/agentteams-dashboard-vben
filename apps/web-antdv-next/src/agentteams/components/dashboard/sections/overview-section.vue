<script setup lang="ts">
import { computed } from 'vue';

import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import PluginWidgetsGrid from '@/components/plugins/plugin-widgets.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { setHash } from '@/core/router-bridge';
import { useClusterStatus } from '@/hooks/use-agentteams-cluster-status';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useVersion } from '@/hooks/use-agentteams-version';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useDeploymentMode } from '@/hooks/use-deployment-mode';
import { useApiTaskBoard } from '@/hooks/use-projects';
import { useStatusColors } from '@/hooks/use-status-colors';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useNotificationStore } from '@/lib/notification-store';
import {
  Activity,
  Bot,
  Clock,
  Cpu,
  GitBranch,
  ListTodo,
  MessageCircle,
  MessageSquare,
  Plus,
  Server,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from '@lucide/vue';

import HitlInboxCard from './hitl-inbox-card.vue';
import {
  CHART_HEIGHT,
  phaseBreakdown as computePhaseBreakdown,
  phaseData as computePhaseData,
  recentActivity as computeRecentActivity,
  teamReadinessData as computeTeamReadinessData,
  countActiveTeams,
  countActiveWorkers,
  countMatrixRooms,
  phasePieOption,
  taskBoardStats,
  teamReadinessBarOption,
  teamReadinessPct,
  useRefreshCountdown,
} from './overview-section';
import ActiveWorkPanel from './overview/active-work-panel.vue';
import ActivityFeedItem from './overview/activity-feed-item.vue';
import AnimatedStat from './overview/animated-stat.vue';
import EChart from './overview/echart.vue';
import HealthCard from './overview/health-card.vue';
import InsightsBar from './overview/insights-bar.vue';
import PhaseMiniBar from './overview/phase-mini-bar.vue';
import RepoLinks from './overview/repo-links.vue';

const isConnected = useAgentTeamsStore((s) => s.isConnected);
const { data: clusterStatus } = useClusterStatus();
const { data: versionData } = useVersion();
const { data: workers } = useWorkers();
const { data: teams } = useTeams();
const { data: managers } = useManagers();
const { data: infrastructure } = useInfrastructure();
const { mode } = useDeploymentMode();
const notifications = useNotificationStore((s) => s.notifications);
const taskBoard = useApiTaskBoard();
const boardTasks = taskBoard.tasks;
const boardProjects = taskBoard.projects;
const boardLoading = taskBoard.isLoading;

// Task board stats (API primary source; shared query cache with the
// task-board section so mounting this panel costs no extra workflow fetches)
const boardStats = computed(() =>
  taskBoardStats(boardTasks.value, boardProjects.value),
);

const activeWorkers = computed(() =>
  countActiveWorkers(workers.value, isConnected.value),
);
const phaseBreakdown = computed(() => computePhaseBreakdown(workers.value));

const activeTeams = computed(() =>
  countActiveTeams(teams.value, isConnected.value),
);
const totalTeams = computed(() => teams.value?.length ?? 0);
const readinessPct = computed(() =>
  teamReadinessPct(activeTeams.value, totalTeams.value),
);

const matrixRooms = computed(() =>
  countMatrixRooms(
    workers.value,
    teams.value,
    managers.value,
    isConnected.value,
  ),
);

const statusColors = useStatusColors();

const phaseData = computed(() => computePhaseData(workers.value));
const teamReadinessData = computed(() => computeTeamReadinessData(teams.value));
const phaseOption = computed(() =>
  phasePieOption(phaseData.value, statusColors.value),
);
const teamReadinessOption = computed(() =>
  teamReadinessBarOption(teamReadinessData.value),
);

const recentActivity = computed(() =>
  computeRecentActivity(notifications.value),
);

const countdown = useRefreshCountdown(15_000);

const connectionClass = computed(
  () =>
    `gap-1 ${
      isConnected.value
        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
        : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
    }`,
);
const showKubeBadge = computed(
  () => !!(clusterStatus.value?.kubeMode || versionData.value?.kubeMode),
);
const infrastructureHint = computed(() =>
  isConnected.value
    ? '未获取到基础设施信息'
    : '连接 Controller 后查看基础设施状态',
);
</script>

<template>
  <div class="space-y-4">
    <!-- ===== Row 1: Compact Status Bar ===== -->
    <div
      class="overview-enter glass-card p-3 flex flex-wrap items-center gap-2"
    >
      <Badge :class="connectionClass" variant="outline">
        <Wifi v-if="isConnected" class="w-3 h-3" />
        <WifiOff v-else class="w-3 h-3" />
        {{ isConnected ? '已连接' : '未连接' }}
      </Badge>

      <Badge
        v-if="versionData?.controller"
        variant="outline"
        class="text-xs gap-1"
      >
        <GitBranch class="w-3 h-3" />
        v{{ versionData.controller }}
      </Badge>

      <Badge
        v-if="showKubeBadge"
        variant="outline"
        class="text-xs gap-1 border-cyan-500/30 text-cyan-600 dark:text-cyan-400"
      >
        <Cpu class="w-3 h-3" />
        K8s 模式
      </Badge>

      <RepoLinks />

      <div
        class="flex items-center gap-1 text-xs text-muted-foreground ml-auto"
      >
        <Clock class="w-3 h-3" />
        <span>自动刷新 {{ countdown }}s</span>
        <Activity class="w-3 h-3 ml-1 animate-pulse text-emerald-500" />
      </div>
    </div>

    <!-- ===== Row 2: Key Metrics (4 cards) ===== -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="overview-enter" :style="{ animationDelay: '0.05s' }">
        <AnimatedStat
          :value="activeWorkers"
          label="活跃 Workers"
          :icon="Bot"
          color="text-emerald-500"
        >
          <template v-if="workers && workers.length > 0" #sub>
            <div class="space-y-0.5">
              <PhaseMiniBar :workers="workers" />
              <div class="flex gap-2 text-xs text-muted-foreground">
                <span class="text-emerald-500">
                  运行 {{ phaseBreakdown.Running }}
                </span>
                <span class="text-green-500">
                  就绪 {{ phaseBreakdown.Ready }}
                </span>
                <span class="text-blue-500">
                  休眠 {{ phaseBreakdown.Sleeping }}
                </span>
                <span v-if="phaseBreakdown.Failed > 0" class="text-red-500">
                  失败 {{ phaseBreakdown.Failed }}
                </span>
              </div>
            </div>
          </template>
        </AnimatedStat>
      </div>

      <div class="overview-enter" :style="{ animationDelay: '0.1s' }">
        <AnimatedStat
          :value="activeTeams"
          label="活跃团队"
          :icon="Users"
          color="text-emerald-500"
        >
          <template v-if="totalTeams > 0" #sub>
            <div class="flex items-center gap-2">
              <Progress :value="readinessPct" class="h-1.5 flex-1" />
              <span class="text-xs text-muted-foreground">
                {{ readinessPct }}%
              </span>
            </div>
          </template>
        </AnimatedStat>
      </div>

      <div class="overview-enter" :style="{ animationDelay: '0.15s' }">
        <AnimatedStat
          :value="boardLoading ? null : boardStats.runningTasks"
          label="进行中任务"
          :icon="ListTodo"
          color="text-violet-500"
        >
          <template v-if="boardStats.totalTasks > 0" #sub>
            <div class="flex gap-2 text-xs text-muted-foreground">
              <span class="text-emerald-500">
                完成 {{ boardStats.completedTasks }}/{{ boardStats.totalTasks }}
              </span>
              <span class="text-violet-500">
                活跃项目 {{ boardStats.activeProjects }}
              </span>
            </div>
          </template>
        </AnimatedStat>
      </div>

      <div class="overview-enter" :style="{ animationDelay: '0.2s' }">
        <AnimatedStat
          :value="matrixRooms"
          label="Matrix 房间"
          :icon="MessageSquare"
          color="text-cyan-500"
        />
      </div>
    </div>

    <!-- ===== Insights Bar ===== -->
    <InsightsBar
      :workers="workers"
      :teams="teams"
      :managers="managers"
      :infrastructure="infrastructure"
      :is-connected="isConnected"
      :mode="mode"
    />

    <!-- ===== Active Work (project-centric) ===== -->
    <ActiveWorkPanel
      :projects="boardProjects"
      :tasks="boardTasks"
      :is-loading="boardLoading"
    />

    <HitlInboxCard />

    <!-- ===== Plugin Widgets (extension point: dashboard-widget) ===== -->
    <PluginWidgetsGrid />

    <!-- ===== Row 3: Charts (two-column) ===== -->
    <div
      v-if="isConnected && workers && workers.length > 0"
      class="grid grid-cols-1 lg:grid-cols-2 gap-4"
    >
      <div class="overview-enter" :style="{ animationDelay: '0.25s' }">
        <Card class="glass-card h-full">
          <CardHeader class="pb-2">
            <CardTitle class="text-sm font-semibold">Worker 阶段分布</CardTitle>
          </CardHeader>
          <CardContent class="p-4 pt-0">
            <EChart
              v-if="phaseData.length > 0"
              :option="phaseOption"
              :height="CHART_HEIGHT"
            />
            <div
              v-else
              class="flex items-center justify-center h-[220px] text-sm text-muted-foreground"
            >
              暂无 Worker 数据
            </div>
          </CardContent>
        </Card>
      </div>

      <div class="overview-enter" :style="{ animationDelay: '0.3s' }">
        <Card class="glass-card h-full">
          <CardHeader class="pb-2">
            <CardTitle class="text-sm font-semibold">团队就绪状态</CardTitle>
          </CardHeader>
          <CardContent class="p-4 pt-0">
            <EChart
              v-if="teamReadinessData.length > 0"
              :option="teamReadinessOption"
              :height="CHART_HEIGHT"
            />
            <div
              v-else
              class="flex items-center justify-center h-[220px] text-sm text-muted-foreground"
            >
              暂无团队数据
            </div>
          </CardContent>
        </Card>
      </div>
    </div>

    <!-- ===== Row 4: Activity Feed + Infrastructure Health ===== -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="overview-enter" :style="{ animationDelay: '0.35s' }">
        <Card class="glass-card h-full">
          <CardHeader class="pb-2">
            <CardTitle class="text-sm font-semibold flex items-center gap-2">
              <Activity class="w-4 h-4 text-emerald-500" />
              操作动态
            </CardTitle>
          </CardHeader>
          <CardContent class="p-4 pt-0 flex flex-col h-full">
            <div
              v-if="recentActivity.length > 0"
              class="flex-1 overflow-y-auto custom-scrollbar space-y-0.5 min-h-0"
            >
              <ActivityFeedItem
                v-for="n in recentActivity"
                :key="n.id"
                :notification="n"
              />
            </div>
            <SectionEmptyState
              v-else
              :icon="Activity"
              title="暂无操作动态"
              description="执行操作后将在此显示"
              class="flex-1"
            />
          </CardContent>
        </Card>
      </div>

      <div class="overview-enter" :style="{ animationDelay: '0.4s' }">
        <Card class="glass-card h-full">
          <CardHeader class="pb-2">
            <CardTitle class="text-sm font-semibold flex items-center gap-2">
              <Server class="w-4 h-4 text-cyan-500" />
              基础设施健康
            </CardTitle>
          </CardHeader>
          <CardContent class="p-4 pt-0 flex flex-col h-full">
            <div v-if="isConnected && infrastructure" class="flex-1 space-y-2">
              <!-- MinIO: embedded only -->
              <HealthCard
                v-if="mode !== 'k8s'"
                name="MinIO"
                :healthy="infrastructure.minio?.healthy"
                :icon="Server"
                :detail="infrastructure.minio?.endpoint"
              />
              <template v-if="mode !== 'embedded'">
                <HealthCard
                  name="Higress Gateway"
                  :healthy="
                    infrastructure.higress?.gateway.state === 'reachable'
                  "
                  :icon="Zap"
                  :detail="infrastructure.higress?.gateway.endpoint"
                />
                <HealthCard
                  name="Higress Console"
                  :healthy="
                    infrastructure.higress?.console.state === 'reachable'
                  "
                  :icon="Server"
                  :detail="infrastructure.higress?.console.endpoint"
                />
              </template>
              <HealthCard
                name="Matrix"
                :healthy="infrastructure.matrix?.healthy"
                :icon="MessageSquare"
                :detail="infrastructure.matrix?.homeserver"
              />
              <!-- Kubernetes: k8s only -->
              <HealthCard
                v-if="mode !== 'embedded'"
                name="Kubernetes"
                :healthy="infrastructure.kubernetes?.healthy"
                :icon="Cpu"
                :detail="infrastructure.kubernetes?.version"
              />
              <HealthCard
                name="Controller"
                :healthy="infrastructure.controller?.healthy"
                :icon="GitBranch"
                :detail="infrastructure.controller?.version"
              />
              <!-- SGLang: optional inference backend — only shown once an
                   address is configured (F1). -->
              <HealthCard
                v-if="
                  infrastructure.sglang && infrastructure.sglang.endpoint !== ''
                "
                name="SGLang"
                :healthy="infrastructure.sglang.healthy"
                :icon="Bot"
                :detail="infrastructure.sglang.endpoint"
              />
            </div>
            <div
              v-else
              class="flex-1 flex flex-col items-center justify-center text-muted-foreground"
            >
              <Server class="w-8 h-8 mb-2 opacity-30" />
              <p class="text-sm">{{ infrastructureHint }}</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>

    <!-- ===== Row 5: Quick Actions ===== -->
    <div class="overview-enter" :style="{ animationDelay: '0.45s' }">
      <Card class="glass-card">
        <CardContent class="p-4">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs text-muted-foreground mr-1">快捷操作:</span>
            <Button
              variant="outline"
              size="sm"
              class="h-8 text-xs gap-1.5"
              @click="setHash('workers')"
            >
              <Plus class="w-3.5 h-3.5" />
              创建 Worker
            </Button>
            <Button
              variant="outline"
              size="sm"
              class="h-8 text-xs gap-1.5"
              @click="setHash('teams')"
            >
              <Plus class="w-3.5 h-3.5" />
              创建团队
            </Button>
            <Button
              variant="outline"
              size="sm"
              class="h-8 text-xs gap-1.5"
              @click="setHash('humans')"
            >
              <UserPlus class="w-3.5 h-3.5" />
              创建用户
            </Button>
            <Button
              variant="outline"
              size="sm"
              class="h-8 text-xs gap-1.5"
              @click="setHash('chat')"
            >
              <MessageCircle class="w-3.5 h-3.5" />
              Matrix 聊天
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
</template>

<style scoped>
/* 原版 framer-motion 的进场：opacity 0→1、y 12→0，各块按 delay 依次出现。 */
@keyframes overview-enter {
  from {
    opacity: 0;
    transform: translateY(12px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.overview-enter {
  animation: overview-enter 0.3s ease-out backwards;
}
</style>
