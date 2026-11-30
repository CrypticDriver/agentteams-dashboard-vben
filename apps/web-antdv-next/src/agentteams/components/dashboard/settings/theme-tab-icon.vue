<script setup lang="ts">
// 原版 `theme-tab.tsx` 里的 `themeIcon(id, base)`。
import type { ThemeBase } from '@/lib/theme/types';

import { Contrast, Moon, Sun } from '@lucide/vue';

defineProps<{ base: ThemeBase; id: string }>();
</script>

<template>
  <Contrast v-if="id === 'high-contrast'" class="w-4 h-4" aria-hidden="true" />
  <Moon v-else-if="base === 'dark'" class="w-4 h-4" aria-hidden="true" />
  <Sun v-else class="w-4 h-4" aria-hidden="true" />
</template>
