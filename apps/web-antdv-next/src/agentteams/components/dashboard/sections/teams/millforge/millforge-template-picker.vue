<script setup lang="ts">
// 千锻模板选择——industry 单选 + domains 多选 + 可选整队组合（INDEX teams，
// 选中自动填 members 比例/domains）+ members 成员数 + lang；附紧凑浏览：
// 四组 INDEX 条目点选 → 单文件只读预览（GET /millforge/packs/{pack}/file）。

import type { MillforgePackEntry } from '@/lib/agentteams-api';

import type { MillforgeCore } from './use-millforge-core';

import { computed, ref, shallowRef, watch } from 'vue';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { agentteamsApi } from '@/lib/agentteams-api';
import { AlertCircle, ChevronDown, Loader2 } from '@lucide/vue';

const props = defineProps<{
  core: MillforgeCore;
}>();

type BrowseSectionKey = 'domain' | 'fragments' | 'industry' | 'skeletons';
type MemberKey = 'critic' | 'leader' | 'workers';

const BROWSE_SECTIONS: { key: BrowseSectionKey; label: string }[] = [
  { key: 'skeletons', label: 'skeletons（骨架）' },
  { key: 'industry', label: 'industry（行业）' },
  { key: 'domain', label: 'domain（领域）' },
  { key: 'fragments', label: 'fragments（片段）' },
];

const MEMBER_FIELDS: readonly (readonly [MemberKey, string])[] = [
  ['leader', 'Leader'],
  ['workers', 'Worker'],
  ['critic', 'Critic'],
];

const LANGS: readonly (readonly ['en' | 'zh', string])[] = [
  ['zh', '中文'],
  ['en', 'EN'],
];

const browseOpen = ref(false);
const browseSection = ref<string>('industry');
const browseFile = ref('');
const preview = shallowRef<null | { content: string; path: string }>(null);
const previewLoading = ref(false);
const previewError = ref('');

// pack/INDEX 变化 → 复位浏览选择。
watch([() => props.core.pack, () => props.core.index], () => {
  browseFile.value = '';
  preview.value = null;
  previewError.value = '';
});

const sectionEntries = computed<MillforgePackEntry[]>(() => {
  const index = props.core.index;
  return index ? index[browseSection.value as BrowseSectionKey] || [] : [];
});
const selectedEntry = computed(
  () =>
    sectionEntries.value.find((entry) => entry.file === browseFile.value) ||
    null,
);

watch(
  [() => props.core.pack, () => selectedEntry.value?.file],
  ([pack, file], _previous, onCleanup) => {
    if (!pack || !file) {
      preview.value = null;
      previewError.value = '';
      return;
    }
    let alive = true;
    previewLoading.value = true;
    previewError.value = '';
    agentteamsApi
      .getMillforgePackFile(pack, file)
      .then((data) => {
        if (alive) preview.value = { path: data.path, content: data.content };
      })
      .catch((error: unknown) => {
        if (alive)
          previewError.value =
            error instanceof Error ? error.message : String(error);
      })
      .finally(() => {
        if (alive) previewLoading.value = false;
      });
    onCleanup(() => {
      alive = false;
    });
  },
  { immediate: true },
);

const members = computed(
  () => props.core.spec.members || { leader: 1, workers: 2, critic: 0 },
);
const total = computed(
  () =>
    (members.value.leader || 0) +
    (members.value.workers || 0) +
    (members.value.critic || 0),
);
const totalOk = computed(() => total.value >= 2 && total.value <= 8);

function setMember(key: MemberKey, value: string) {
  const parsed = Number.parseInt(value, 10);
  props.core.setSpec((previous) => ({
    ...previous,
    members: {
      leader: 1,
      workers: 2,
      critic: 0,
      ...previous.members,
      [key]: Number.isFinite(parsed) ? Math.max(0, Math.min(8, parsed)) : 0,
    },
  }));
}

// 行业 → 领域级联：已选 industry 时 domains 只显示该行业下的域；
// 未选 industry 或 INDEX 无 industry 字段（旧包）→ 全显（诚实降级）。
const domainEntries = computed(() =>
  (props.core.index?.domain || []).filter((entry) => entry.id),
);
const hasIndustryInfo = computed(() =>
  domainEntries.value.some((entry) => entry.industry),
);
const cascadedDomains = computed(() =>
  props.core.spec.industry && hasIndustryInfo.value
    ? domainEntries.value.filter(
        (entry) => entry.industry === props.core.spec.industry,
      )
    : domainEntries.value,
);
const industryEntries = computed(() =>
  (props.core.index?.industry || []).filter((entry) => entry.id),
);
const fileEntries = computed(() =>
  sectionEntries.value.filter((entry) => entry.file),
);

function onIndustryChange(value: string) {
  const next = value === '__none__' ? '' : value;
  const entries = domainEntries.value;
  const cascade = hasIndustryInfo.value;
  props.core.setSpec((previous) => {
    // 级联：切换行业清掉不属于新行业的已选 domains。
    let domains = previous.domains || [];
    if (next && cascade) {
      const belonging = new Set(
        entries
          .filter((entry) => entry.industry === next)
          .map((entry) => entry.id),
      );
      domains = domains.filter((domain) => belonging.has(domain));
    }
    return { ...previous, industry: next, domains };
  });
  if (props.core.comboWarning) props.core.setComboWarning('');
}

function toggleDomain(domain: string, checked: boolean) {
  props.core.setSpec((previous) => {
    const current = previous.domains || [];
    const next = checked
      ? [...new Set([...current, domain])]
      : current.filter((entry) => entry !== domain);
    return { ...previous, domains: next };
  });
  if (props.core.comboWarning) props.core.setComboWarning('');
}

function onBrowseSectionChange(value: string) {
  browseSection.value = value;
  browseFile.value = '';
}

function onBrowseFileChange(value: string) {
  browseFile.value = value === '__none__' ? '' : value;
}
</script>

<template>
  <div class="space-y-2">
    <div
      v-if="props.core.index && props.core.index.teams.length > 0"
      class="space-y-1"
    >
      <Label
        for="millforge-combo"
        class="text-xs font-semibold text-muted-foreground"
      >
        整队组合（可选，选中自动填成员比例/领域）
      </Label>
      <Select
        :value="props.core.spec.team_combo || undefined"
        @update:value="(value: string) => props.core.pickCombo(value)"
      >
        <SelectTrigger id="millforge-combo" class="h-9 w-full text-xs">
          <SelectValue
            placeholder="不选 = 按下方 industry/domains/members 组装"
          />
        </SelectTrigger>
        <SelectContent>
          <SelectItem
            v-for="combo in props.core.index.teams"
            :key="combo.id"
            :value="combo.id"
            class="text-xs"
          >
            {{
              `${combo.name || combo.id}（${combo.industry || '—'} · L${combo.members.leader || '?'}/W${combo.members.workers || '?'}/C${combo.members.critic || '?'}${
                combo.experimental === 'true' || combo.source === 'llm'
                  ? ' · 实验'
                  : ''
              }）`
            }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Alert v-if="props.core.comboWarning" class="py-2">
        <AlertCircle class="size-4" aria-hidden="true" />
        <AlertDescription class="text-xs">
          {{ props.core.comboWarning }}
        </AlertDescription>
      </Alert>
    </div>

    <div class="grid gap-2 sm:grid-cols-2">
      <div class="space-y-1">
        <Label
          for="millforge-industry"
          class="text-xs font-semibold text-muted-foreground"
        >
          行业（industry，单选）
        </Label>
        <Select
          :value="props.core.spec.industry || '__none__'"
          @update:value="onIndustryChange"
        >
          <SelectTrigger id="millforge-industry" class="h-9 w-full text-xs">
            <SelectValue placeholder="不选 = 通用" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__" class="text-xs">
              不选 = 通用
            </SelectItem>
            <SelectItem
              v-for="entry in industryEntries"
              :key="entry.id"
              :value="entry.id"
              class="text-xs"
            >
              {{ entry.id }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="space-y-1">
        <span class="text-xs font-semibold text-muted-foreground">
          领域（domains，多选）
        </span>
        <div
          class="max-h-24 overflow-y-auto rounded-md border p-1.5"
          role="group"
          aria-label="领域（domains，多选）"
        >
          <p
            v-if="cascadedDomains.length === 0"
            class="px-1 py-0.5 text-xs text-muted-foreground"
          >
            {{
              props.core.index ? '该行业下暂无领域条目' : '选择模板包后可选领域'
            }}
          </p>
          <template v-else>
            <label
              v-for="entry in cascadedDomains"
              :key="entry.id"
              class="flex min-h-7 cursor-pointer items-center gap-1.5 rounded px-1 text-xs hover:bg-muted/50"
            >
              <input
                type="checkbox"
                class="size-3.5"
                :checked="(props.core.spec.domains || []).includes(entry.id)"
                @change="
                  toggleDomain(
                    entry.id,
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
              <span class="truncate font-mono">{{ entry.id }}</span>
            </label>
          </template>
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <span class="text-xs font-semibold text-muted-foreground">
        成员（leader/workers/critic）
      </span>
      <div
        v-for="[key, label] in MEMBER_FIELDS"
        :key="key"
        class="flex items-center gap-1"
      >
        <Label
          :for="`millforge-member-${key}`"
          class="text-xs text-muted-foreground"
        >
          {{ label }}
        </Label>
        <Input
          :id="`millforge-member-${key}`"
          type="number"
          :min="key === 'leader' ? 1 : 0"
          :max="8"
          class="h-8 w-16 text-xs"
          :value="members[key] ?? 0"
          @update:value="(value: string) => setMember(key, value)"
        />
      </div>
      <span
        class="text-xs"
        :class="totalOk ? 'text-muted-foreground' : 'text-destructive'"
      >
        {{ totalOk ? `合计 ${total} 个角色` : '角色总数须 2-8' }}
      </span>
      <div
        class="ml-auto inline-flex overflow-hidden rounded-md border"
        role="group"
        aria-label="SOUL 语言"
      >
        <button
          v-for="[value, label] in LANGS"
          :key="value"
          type="button"
          :aria-pressed="props.core.lang === value"
          class="min-h-8 px-2 text-xs"
          :class="
            props.core.lang === value
              ? 'bg-primary text-primary-foreground'
              : 'hover:bg-muted'
          "
          @click="props.core.setLang(value)"
        >
          {{ label }}
        </button>
      </div>
    </div>

    <div class="rounded-md border">
      <button
        type="button"
        :aria-expanded="browseOpen"
        class="flex min-h-9 w-full items-center gap-2 px-2 text-left text-xs font-medium hover:bg-muted/50"
        @click="browseOpen = !browseOpen"
      >
        浏览模板条目（只读预览）
        <ChevronDown
          class="ml-auto size-3.5 transition-transform"
          :class="browseOpen ? 'rotate-180' : ''"
          aria-hidden="true"
        />
      </button>
      <div v-if="browseOpen" class="space-y-2 border-t p-2">
        <div class="flex flex-wrap gap-2">
          <Select :value="browseSection" @update:value="onBrowseSectionChange">
            <SelectTrigger class="h-8 w-44 text-xs" aria-label="模板条目分组">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="section in BROWSE_SECTIONS"
                :key="section.key"
                :value="section.key"
                class="text-xs"
              >
                {{ section.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <Select
            :value="browseFile || '__none__'"
            @update:value="onBrowseFileChange"
          >
            <SelectTrigger
              class="h-8 min-w-0 flex-1 text-xs"
              aria-label="模板条目"
            >
              <SelectValue placeholder="选择条目查看文件预览" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__" class="text-xs">
                选择条目查看文件预览
              </SelectItem>
              <SelectItem
                v-for="entry in fileEntries"
                :key="entry.file"
                :value="entry.file"
                class="text-xs"
              >
                {{ entry.id || entry.file }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Alert v-if="previewError" variant="destructive" class="py-2">
          <AlertCircle class="size-4" aria-hidden="true" />
          <AlertDescription class="break-all font-mono text-xs">
            读取模板文件失败：{{ previewError }}
          </AlertDescription>
        </Alert>
        <p
          v-else-if="previewLoading"
          class="flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Loader2 class="size-3 animate-spin" aria-hidden="true" />
          读取中…
        </p>
        <!-- 这一行不交给格式化：自动折行会把 pre 的闭合标签拆开，与 vue/html-closing-bracket-newline 互相改写。 -->
        <!-- prettier-ignore -->
        <pre v-else-if="preview" class="max-h-80 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{{ preview.content }}</pre>
        <p v-else class="text-xs text-muted-foreground">
          选择上方条目查看文件预览（只读）。
        </p>
      </div>
    </div>
  </div>
</template>
