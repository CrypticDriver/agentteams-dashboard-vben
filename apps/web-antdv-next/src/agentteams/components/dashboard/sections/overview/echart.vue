<script setup lang="ts">
import type { EChartsType } from 'echarts/core';

import type { OverviewChartOption } from '../overview-section';

import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue';

import { BarChart, PieChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components';
import { init, use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';

const props = defineProps<{
  height: number;
  option: OverviewChartOption;
}>();

use([
  PieChart,
  BarChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  SVGRenderer,
]);

const container = shallowRef<HTMLDivElement | null>(null);
let chart: EChartsType | undefined;
let observer: ResizeObserver | undefined;

onMounted(() => {
  const el = container.value;
  if (!el) return;
  chart = init(el, undefined, { renderer: 'svg' });
  chart.setOption(props.option);
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => chart?.resize());
    observer.observe(el);
  }
});

watch(
  () => props.option,
  (option) => chart?.setOption(option, { notMerge: true }),
);

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = undefined;
  chart?.dispose();
  chart = undefined;
});
</script>

<template>
  <div
    ref="container"
    class="overview-echart w-full"
    :style="{ height: `${height}px` }"
  ></div>
</template>
