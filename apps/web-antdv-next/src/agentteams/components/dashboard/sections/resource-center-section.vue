<script setup lang="ts">
import SectionHeader from '@/components/dashboard/section-header.vue';
import SkillCenter from '@/components/dashboard/sections/skills/skill-center.vue';
import { useMcpServers } from '@/hooks/use-agentteams-mcps';

const {
  data: mcpServers,
  refetch: refetchMcpServers,
  isRefetching,
} = useMcpServers();

function handleRefresh() {
  refetchMcpServers();
}
</script>

<template>
  <div class="space-y-6">
    <SectionHeader
      title="技能"
      description="浏览、管理和分配团队可用的技能"
      :on-refresh="handleRefresh"
      :is-refreshing="isRefetching"
    />

    <SkillCenter :mcp-servers="mcpServers" @refresh="handleRefresh" />
  </div>
</template>
