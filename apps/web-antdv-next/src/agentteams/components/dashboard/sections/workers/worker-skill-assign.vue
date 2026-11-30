<script setup lang="ts">
// 技能分配（worker × skill 矩阵）：Worker 详情内 spec.skills 勾选。
// 语义 = 全量覆盖（以本页为准）：PUT /workers skills 非 nil 即整表替换
// （controller resource_handler.go `if req.Skills != nil { worker.Spec.Skills = req.Skills }`），
// 保存提交勾选全集，取消勾选 = 移除该技能。保存前不做重读合并：本组件是
// spec.skills 的全量管理面，期间其他入口（上传/分发）写入的技能会被覆盖——
// 文案已注明「以本页为准」。
// 目录 = GET /skills（技能中心同源，MinIO skills bucket）；勾选基线 =
// 最近一次保存成功的集合（本地基线 savedBase），初始 = worker.skills
// （CR spec.skills）。不在目录中的存量条目单列（琥珀标记）——真实
// 场景 = 目录里的技能条目被删除/改名后 spec.skills 的残留（目录技能名
// 是纯 SkillEntry.name；nacos:// 在仓库里只作注册中心 URL，不是技能名
// 形态）。全量覆盖会清掉残留，必须让用户看得见。
// 保存成功后显式 restartWorker：controller 的 spec hash 不含 skills，
// reconcile 不会重建容器，reconcileMemberSkills 只补文件不重启——与
// useUploadWorkerSkill 同款：restart 失败 = 软失败（spec 已持久化）。
import type { WorkerResponse } from '@/lib/agentteams-api';

import { computed, ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';
import { useSkills } from '@/hooks/use-skill-center';
import { agentteamsApi } from '@/lib/agentteams-api';
import { Check, Loader2 } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';

const props = defineProps<{
  worker: WorkerResponse;
}>();

const emit = defineEmits<{
  saved: [];
}>();

// 目录必须全量：stray 判定依赖完整集合。useSkills 默认 pageSize=200，
// 超过 200 条的技能会全部落进 strays 被标「不在目录」，全量覆盖语义下
// 可能被用户误判清掉——skills route 无硬上限（内存 slice），传大值一次取全。
const { data: catalogData } = useSkills(undefined, undefined, 1, 10_000);
const catalog = computed(() => catalogData.value ?? { skills: [], total: 0 });
const qc = useQueryClient();
// 仓库既有 worker 更新单一入口：统一失效集合（workers / worker-detail /
// cluster-status）+ toast + 通知，不再自建 useMutation。
const updateWorker = useUpdateWorker();
const checked = ref<Set<string>>(new Set());
// 本地基线 = 最近一次保存成功的集合。保存成功后父级 detailWorker 快照
// 不会刷新（onSaved 只 refetch 列表），若仍拿 worker.skills 当基线，
// dirty 恒为 true、「已保存」徽章在继续改选时也不消失。
const savedBase = ref<null | string[]>(null);
// 成功提示的计数在保存成功瞬间锁定——checked 随后随用户操作继续变化，
// 直接渲染 [...checked].length 会把「未保存的当前勾选集」当已保存数。
const savedCount = ref<null | number>(null);
const restartNote = ref<null | string>(null);
const restarting = ref(false);

// 勾选基线 = CR spec.skills。按 name 重置（换 Worker / 重开详情时生效；保存
// 成功后 prop 未变 → 不重置，避免把用户勾选冲掉）。
watch(
  () => props.worker.name,
  () => {
    checked.value = new Set(props.worker.skills);
    savedBase.value = null;
  },
  { flush: 'sync', immediate: true },
);

const catalogNames = computed(
  () => new Set(catalog.value.skills.map((s) => s.name)),
);
const strays = computed(() =>
  [...(props.worker.skills ?? [])].filter((s) => !catalogNames.value.has(s)),
);
const baseSkills = computed(
  () => new Set(savedBase.value ?? props.worker.skills),
);

const dirty = computed(() => {
  if (checked.value.size !== baseSkills.value.size) return true;
  for (const s of checked.value) if (!baseSkills.value.has(s)) return true;
  return false;
});

const saving = computed(() => updateWorker.isPending.value || restarting.value);

async function handleSave() {
  const name = props.worker.name;
  const skills = [...checked.value];
  savedCount.value = null;
  restartNote.value = null;
  try {
    // PUT /workers skills 非 nil = 全表替换（controller 语义）
    await updateWorker.mutateAsync({ name, data: { skills } });
  } catch {
    // 失败 toast 已由 useUpdateWorker.onSuccess 之外的 onError 统一给出
    return;
  }
  // spec.skills 变更不触发 controller 重建容器（qwenpaw spec hash 不含
  // skills），必须显式 restart 才能让运行中的 Worker 加载新技能集合。
  // restart 失败 = 软失败：spec 已持久化，下次重启/重建即生效
  // （同 useUploadWorkerSkill 的软失败处理）。
  restarting.value = true;
  let note: null | string = null;
  try {
    const reload = await agentteamsApi.restartWorker(name);
    if (reload?.success === false) note = reload?.note || 'Worker 重启未确认';
  } catch (error) {
    note = error instanceof Error ? error.message : 'Worker 重启失败';
  } finally {
    restarting.value = false;
  }
  // 基线切到刚提交的集合 → dirty 归零，「已保存」徽章在继续改选时
  // 随 savedCount = null 消失
  savedBase.value = skills;
  savedCount.value = skills.length;
  restartNote.value = note;
  // chips（磁盘已分发文件）同步失效——useUpdateWorker 的失效集合不含此查询
  void qc.invalidateQueries({ queryKey: ['agentteams-worker-skills', name] });
  emit('saved');
}

function clearSavedBadge() {
  savedCount.value = null;
  restartNote.value = null;
}

function toggle(name: string) {
  clearSavedBadge();
  const next = new Set(checked.value);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  checked.value = next;
}

const allNames = computed(() => [
  ...new Set([...catalog.value.skills.map((s) => s.name), ...strays.value]),
]);

function selectAll() {
  checked.value = new Set(allNames.value);
  clearSavedBadge();
}

function clearAll() {
  checked.value = new Set();
  clearSavedBadge();
}
</script>

<template>
  <div v-if="allNames.length === 0 && baseSkills.size === 0" class="pt-2">
    <p class="mb-1 text-muted-foreground">技能分配</p>
    <p class="text-xs text-muted-foreground">
      技能目录为空——先在「资源中心 → 技能」上传技能包，或直接在上方上传。
    </p>
    <p class="text-xs text-muted-foreground">
      此处改动不影响上方「已分发技能（磁盘文件）」列表。
    </p>
  </div>
  <div v-else class="pt-2">
    <div class="mb-1 flex items-center justify-between">
      <p class="text-muted-foreground">技能分配（保存 = 以本页为准全量覆盖）</p>
      <div class="flex gap-1">
        <Button
          variant="ghost"
          size="sm"
          class="h-6 px-2 text-xs"
          @click="selectAll"
        >
          全选
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="h-6 px-2 text-xs"
          @click="clearAll"
        >
          清空
        </Button>
      </div>
    </div>
    <p class="mb-2 text-xs text-muted-foreground">
      勾选要分配给该 Worker 的技能；取消勾选即移除。保存将按勾选全集覆盖
      spec.skills 并重启 Worker——期间由其他入口（上传/分发）写入的技能会被覆盖。
      此处改动不影响上方「已分发技能（磁盘文件）」列表。
      <span v-if="strays.length > 0" class="text-amber-600 dark:text-amber-400">
        有 {{ strays.length }} 个已分配技能不在目录中，保存前请确认是否保留。
      </span>
    </p>
    <div
      class="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border/60 p-2"
    >
      <label
        v-for="s in catalog.skills"
        :key="s.name"
        class="flex cursor-pointer items-center gap-2 py-0.5 text-xs"
      >
        <input
          type="checkbox"
          class="accent-primary"
          :checked="checked.has(s.name)"
          @change="toggle(s.name)"
        />
        <span class="font-mono">{{ s.name }}</span>
        <Badge
          v-if="s.source === 'nacos'"
          variant="secondary"
          class="h-4 px-1 text-xs"
        >
          nacos
        </Badge>
        <span
          v-if="s.description"
          class="flex-1 truncate text-muted-foreground"
        >
          {{ s.description }}
        </span>
      </label>
      <label
        v-for="s in strays"
        :key="s"
        class="flex cursor-pointer items-center gap-2 py-0.5 text-xs"
      >
        <input
          type="checkbox"
          class="accent-amber-500"
          :checked="checked.has(s)"
          @change="toggle(s)"
        />
        <span class="font-mono">{{ s }}</span>
        <Badge
          variant="outline"
          class="h-4 px-1 text-xs text-amber-600 dark:text-amber-400"
        >
          不在目录
        </Badge>
      </label>
    </div>
    <div class="mt-2 flex items-center gap-2">
      <Button size="sm" :disabled="!dirty || saving" @click="handleSave()">
        <Loader2
          v-if="saving"
          class="mr-1 h-3 w-3 animate-spin"
          aria-hidden="true"
        />
        <Check v-else class="mr-1 h-3 w-3" aria-hidden="true" />
        保存分配
      </Button>
      <span
        v-if="savedCount !== null"
        class="text-xs text-green-600 dark:text-green-400"
      >
        已保存（{{ savedCount }} 个技能）
      </span>
      <span
        v-if="savedCount !== null && restartNote"
        class="text-xs text-amber-600 dark:text-amber-400"
      >
        {{ restartNote }}（技能分配已保存，重启后生效）
      </span>
    </div>
  </div>
</template>
