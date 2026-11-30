<script setup lang="ts">
// 千锻编译预览——SOUL tabs（role/kind、行数/预算，超支红标、sha256、SOUL
// 全文）+ fragments/spawn-specs 清单 + provenance（SOUL 头注释解析）。
// 数据 = POST /millforge/compile 响应（SOUL 全文仅在编译响应内）。

import type { MillforgeBuildResult } from '@/lib/agentteams-api';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/core/toast';
import { CheckCircle2, Copy, XCircle } from '@lucide/vue';

const props = defineProps<{
  build: MillforgeBuildResult;
}>();

function copyText(text: string) {
  try {
    void navigator.clipboard?.writeText(text).then(
      () => toast.success('已复制'),
      () => toast.info('复制失败，请手动选择'),
    );
  } catch {
    toast.info('复制失败，请手动选择');
  }
}

const hasProvenance = computed(
  () => Object.keys(props.build.provenance || {}).length > 0,
);
</script>

<template>
  <div class="space-y-2">
    <Tabs :default-value="props.build.roles[0]?.role" class="w-full">
      <TabsList class="h-auto w-full flex-wrap justify-start gap-1">
        <TabsTrigger
          v-for="role in props.build.roles"
          :key="role.role"
          :value="role.role"
          class="h-8 px-2 text-xs"
        >
          <span class="font-mono">{{ role.role }}</span>
          <span class="text-muted-foreground">（{{ role.kind }}）</span>
        </TabsTrigger>
      </TabsList>
      <TabsContent
        v-for="role in props.build.roles"
        :key="role.role"
        :value="role.role"
        class="space-y-2 pt-2"
      >
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span
            :class="role.budget_ok ? 'font-bold' : 'font-bold text-destructive'"
          >
            {{ role.lines }} / {{ role.budget }} 行
          </span>
          <span
            v-if="role.budget_ok"
            class="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"
          >
            <CheckCircle2 class="size-3" aria-hidden="true" />
            预算内
          </span>
          <span
            v-else
            class="inline-flex items-center gap-1 text-destructive"
            title="超支：行数超出预算（须回模板层减片段或提预算走人审，否则不可注入）"
          >
            <XCircle class="size-3" aria-hidden="true" />
            超支
          </span>
          <button
            type="button"
            class="inline-flex items-center gap-1 font-mono text-muted-foreground hover:text-foreground"
            title="点击复制完整 sha256"
            @click="copyText(role.soul_sha256)"
          >
            <Copy class="size-3" aria-hidden="true" />
            {{ role.soul_sha256.slice(0, 12) }}…
          </button>
        </div>
        <div v-if="hasProvenance" class="flex flex-wrap gap-1">
          <Badge
            v-for="(value, key) in props.build.provenance"
            :key="key"
            variant="outline"
            class="font-mono text-xs"
          >
            {{ key }}={{ String(value) }}
          </Badge>
        </div>
        <!-- 这一行不交给格式化：自动折行会把 pre 的闭合标签拆开，与 vue/html-closing-bracket-newline 互相改写。 -->
        <!-- prettier-ignore -->
        <pre class="max-h-96 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{{ role.soul }}</pre>
      </TabsContent>
    </Tabs>

    <div class="space-y-1">
      <p class="text-xs font-semibold text-muted-foreground">
        fragments 清单（{{ props.build.fragments.length }}）
      </p>
      <div v-if="props.build.fragments.length > 0" class="flex flex-wrap gap-1">
        <Badge
          v-for="fragment in props.build.fragments"
          :key="fragment"
          variant="outline"
          class="font-mono text-xs"
        >
          {{ fragment }}
        </Badge>
      </div>
      <p v-else class="text-xs text-muted-foreground">（无）</p>
      <p class="text-xs font-semibold text-muted-foreground">
        spawn-specs 清单（{{ props.build.spawn_specs.length }}）
      </p>
      <div
        v-if="props.build.spawn_specs.length > 0"
        class="flex flex-wrap gap-1"
      >
        <Badge
          v-for="spec in props.build.spawn_specs"
          :key="spec"
          variant="outline"
          class="font-mono text-xs"
        >
          {{ spec }}
        </Badge>
      </div>
      <p v-else class="text-xs text-muted-foreground">（无）</p>
    </div>
  </div>
</template>
