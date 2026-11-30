<script setup lang="ts">
import { computed } from 'vue';

import { useLatestVersions } from '@/hooks/use-latest-versions';
import { ExternalLink } from '@lucide/vue';

import { repoLinks } from '../overview-section';

const { data: latestVersions } = useLatestVersions();
const repos = computed(() => repoLinks(latestVersions.value));
</script>

<template>
  <div class="hidden sm:flex items-center gap-2">
    <a
      v-for="repo in repos"
      :key="repo.name"
      class="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-primary transition-colors"
      :href="repo.href"
      target="_blank"
      rel="noreferrer"
      :title="repo.href"
    >
      {{ repo.name }}
      <ExternalLink class="size-3 opacity-60" />
    </a>
  </div>
</template>
