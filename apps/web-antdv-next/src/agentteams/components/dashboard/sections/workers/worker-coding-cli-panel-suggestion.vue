<script setup lang="ts">
import type { CodingCliPreset } from '@/lib/coding-cli-presets';

import { localizedText } from '@/lib/coding-cli-presets';

const props = defineProps<{ suggestion: CodingCliPreset }>();
</script>

<template>
  <div class="space-y-1 rounded-md border border-border/60 p-2 text-xs">
    <p class="text-muted-foreground">
      建议清单（需人工确认，未写入 Worker CR）
    </p>
    <p v-if="props.suggestion.toolchain.shared_volume">
      共享卷：{{ props.suggestion.toolchain.shared_volume }}
    </p>
    <p v-if="props.suggestion.toolchain.install">
      工具链：{{ localizedText(props.suggestion.toolchain.install) }}
    </p>
    <p
      v-if="
        props.suggestion.toolchain.env &&
        Object.keys(props.suggestion.toolchain.env).length > 0
      "
    >
      环境变量：{{ Object.keys(props.suggestion.toolchain.env).join(', ') }}
    </p>
    <p v-if="props.suggestion.toolchain.note">
      工具链说明：{{ localizedText(props.suggestion.toolchain.note) }}
    </p>
    <p v-if="props.suggestion.mcp.suggested.length > 0">
      MCP：{{ props.suggestion.mcp.suggested.join('；') }}
    </p>
    <p v-if="props.suggestion.artifacts?.note">
      产物：{{ props.suggestion.artifacts.note }}
    </p>
    <p v-if="props.suggestion.arch_note">
      架构注意：{{ localizedText(props.suggestion.arch_note) }}
    </p>
  </div>
</template>
