<script setup lang="ts">
// 团队设置的「千锻」入口卡——整卡即按钮：logo + 标题 + 一句说明
// （注入 / 自定义 / 模块更新 / 历史）+ 右侧 ›，点击打开四 tab 弹窗。
// disabled + disabledReason：与插件 MillforgeEntryCard 同语义
// （权限/数据不就绪时整卡禁用并在 title 里给原因）。
// logo 原版是 public/ 下的绝对地址；这里走打包资源，部署在子路径下也能取到。

import logoUrl from '@/shell/assets/millforge-logo.svg';
import { ChevronRight } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    disabledReason?: string;
  }>(),
  { disabled: false, disabledReason: undefined },
);

const emit = defineEmits<{
  click: [];
}>();
</script>

<template>
  <section class="min-w-0 rounded-lg border">
    <button
      type="button"
      data-testid="millforge-card"
      aria-label="千锻"
      :title="props.disabled ? props.disabledReason : undefined"
      :aria-disabled="props.disabled || undefined"
      :disabled="props.disabled"
      class="flex min-h-11 w-full items-center gap-2.5 p-2.5 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      :class="
        props.disabled
          ? 'cursor-not-allowed opacity-60'
          : 'cursor-pointer hover:bg-muted/50'
      "
      @click="emit('click')"
    >
      <img
        :src="logoUrl"
        alt=""
        width="42"
        height="30"
        data-testid="millforge-logo"
        class="h-[30px] w-auto max-w-14 shrink-0"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="truncate text-xs font-semibold">千锻</span>
        <span class="truncate text-xs text-muted-foreground">
          注入 / 自定义 / 模块更新 / 历史
        </span>
      </span>
      <ChevronRight
        class="size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  </section>
</template>
