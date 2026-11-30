<script setup lang="ts">
import type {
  PanelGroup,
  PanelTab,
  RuntimeConfigPanelProps,
} from './runtime-config-panel';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { faceLabel, SUB_SECTION_LABELS } from '@/lib/runtime-labels';
import {
  advancedFields,
  buildSections,
  diffDraft,
  filterByBucket,
  filterSection,
} from '@/lib/runtime-section-model';
import { Search } from '@lucide/vue';

import { countHits, fieldsFor } from './runtime-config-panel';
import FieldRow from './runtime-config-panel-field-row.vue';

const props = withDefaults(defineProps<RuntimeConfigPanelProps>(), {
  bucket: 'config',
  errors: undefined,
  runtime: '',
  values: undefined,
});

const emit = defineEmits<{ change: [key: string, value: unknown] }>();

const query = ref('');
const showAdvanced = ref(false);

const changed = computed(() => diffDraft(props.draft, props.initialDraft));
const changedSet = computed(() => new Set(changed.value));

const faceMode = computed(
  () => (props.surface.faces ?? []).length > 0 && props.runtime !== 'qwenpaw',
);
const allSections = computed(() => buildSections(props.surface));
const advancedKeys = computed(() => {
  const set = new Set<string>();
  for (const section of allSections.value) {
    for (const field of advancedFields(section)) set.add(field.key);
  }
  return set;
});

const faceTabs = computed<PanelTab[]>(() => {
  if (!faceMode.value) return [];
  return filterByBucket(props.runtime, props.surface, props.bucket)
    .map((face) => {
      const subSections = face.subSections
        .map((sub) => ({
          id: sub.id,
          label: sub.label,
          fields: fieldsFor(
            sub.fields,
            query.value,
            advancedKeys.value,
            showAdvanced.value,
          ),
        }))
        .filter((sub) => sub.fields.length > 0);
      const flat = fieldsFor(
        face.fields,
        query.value,
        advancedKeys.value,
        showAdvanced.value,
      );
      return {
        key: face.id,
        label: faceLabel(props.runtime, face.id, face.label),
        fields: flat,
        subs: subSections,
      };
    })
    .filter((tab) => tab.fields.length > 0 || tab.subs.length > 0);
});

const sectionTabs = computed<PanelTab[]>(() => {
  if (faceMode.value) return [];
  const configSection = allSections.value.find(
    (section) => section.id === 'config',
  );
  if (!configSection) return [];
  return filterSection(configSection, query.value)
    .subSections.map((sub) => ({
      key: sub.id || 'default',
      label: SUB_SECTION_LABELS[sub.id] ?? sub.id,
      fields: fieldsFor(sub.fields, '', advancedKeys.value, showAdvanced.value),
      subs: [],
    }))
    .filter((tab) => tab.fields.length > 0);
});

const groups = computed<PanelGroup[]>(() => {
  if (!faceMode.value || props.bucket === 'config') return [];
  return filterByBucket(props.runtime, props.surface, props.bucket)
    .map((face) => {
      const section = allSections.value.find((item) => item.id === face.id);
      const filtered = section ? filterSection(section, query.value) : null;
      return {
        id: face.id,
        title: faceLabel(props.runtime, face.id, face.label),
        fields: fieldsFor(
          filtered ? filtered.fields : face.fields,
          '',
          advancedKeys.value,
          showAdvanced.value,
        ),
      };
    })
    .filter((group) => group.fields.length > 0);
});

const tabs = computed(() =>
  faceMode.value ? faceTabs.value : sectionTabs.value,
);
const hitCount = computed(() => countHits(groups.value, tabs.value));

function change(key: string, value: unknown) {
  emit('change', key, value);
}

function resetAll() {
  for (const key of changed.value) emit('change', key, props.initialDraft[key]);
}
</script>

<template>
  <p
    v-if="faceMode && groups.length === 0 && tabs.length === 0"
    class="p-3 text-xs text-muted-foreground"
  >
    该运行时没有这部分配置面
  </p>
  <p
    v-else-if="!faceMode && tabs.length === 0"
    class="p-3 text-xs text-muted-foreground"
  >
    暂无可配置字段
  </p>
  <div v-else class="space-y-3">
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative min-w-[160px] flex-1">
        <Search
          class="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model:value="query"
          class="h-9 pl-7 text-sm"
          placeholder="搜索字段…"
          aria-label="搜索字段"
        />
      </div>
      <span class="text-xs text-muted-foreground">{{ hitCount }} 个命中</span>
      <label class="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Switch v-model:checked="showAdvanced" aria-label="显示高级字段" />
        显示高级
      </label>
      <div class="flex-1"></div>
      <Badge
        v-if="changed.length > 0"
        variant="outline"
        class="border-amber-500/50 text-xs text-amber-700 dark:text-amber-400"
      >
        已改 {{ changed.length }} 项
      </Badge>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="h-9 text-xs"
        :disabled="props.disabled || changed.length === 0"
        @click="resetAll"
      >
        重置
      </Button>
    </div>

    <div v-if="groups.length > 0" class="space-y-4">
      <section v-for="group in groups" :key="group.id" class="space-y-1">
        <h4 class="text-xs font-semibold">{{ group.title }}</h4>
        <div>
          <FieldRow
            v-for="field in group.fields"
            :key="field.key"
            :field="field"
            :draft="props.draft"
            :initial-draft="props.initialDraft"
            :values="props.values"
            :changed-set="changedSet"
            :disabled="props.disabled"
            :errors="props.errors"
            @change="change"
          />
        </div>
      </section>
    </div>
    <Tabs
      v-else
      :key="tabs.map((tab) => tab.key).join('|')"
      :default-value="tabs[0]?.key"
    >
      <TabsList class="h-auto w-full justify-start overflow-x-auto">
        <TabsTrigger
          v-for="tab in tabs"
          :key="tab.key"
          :value="tab.key"
          class="shrink-0 px-3 text-xs"
        >
          {{ tab.label }}
        </TabsTrigger>
      </TabsList>
      <TabsContent
        v-for="tab in tabs"
        :key="tab.key"
        :value="tab.key"
        class="space-y-2"
      >
        <template v-if="tab.subs.length > 0">
          <div v-for="sub in tab.subs" :key="sub.id" class="space-y-1">
            <h4 v-if="sub.id" class="pt-1 text-xs text-muted-foreground">
              {{ sub.label }}
            </h4>
            <div>
              <FieldRow
                v-for="field in sub.fields"
                :key="field.key"
                :field="field"
                :draft="props.draft"
                :initial-draft="props.initialDraft"
                :values="props.values"
                :changed-set="changedSet"
                :disabled="props.disabled"
                :errors="props.errors"
                @change="change"
              />
            </div>
          </div>
        </template>
        <template v-else>
          <FieldRow
            v-for="field in tab.fields"
            :key="field.key"
            :field="field"
            :draft="props.draft"
            :initial-draft="props.initialDraft"
            :values="props.values"
            :changed-set="changedSet"
            :disabled="props.disabled"
            :errors="props.errors"
            @change="change"
          />
        </template>
      </TabsContent>
    </Tabs>
  </div>
</template>
