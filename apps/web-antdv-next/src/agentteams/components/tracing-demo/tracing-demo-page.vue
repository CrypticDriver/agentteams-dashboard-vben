<script setup lang="ts">
/** 对应原版 `app/tracing-demo/page.tsx`：不带外壳的链路追踪演示页。 */
import TracingSection from '@/components/dashboard/sections/tracing-section.vue';
</script>

<template>
  <main class="mx-auto max-w-[1600px] p-5 md:p-8">
    <div class="mb-7 flex items-center justify-between border-b pb-5">
      <div>
        <p
          class="text-xs font-medium uppercase tracking-widest text-muted-foreground"
        >
          AgentTeams / Observability
        </p>
        <h1 class="mt-1 text-xl font-semibold">多运行时 Worker 链路追踪</h1>
      </div>
      <p class="max-w-60 text-right text-xs text-muted-foreground">
        本机隔离演示<br />fixture 标签表示使用测试模型响应
      </p>
    </div>
    <TracingSection />
  </main>
</template>
