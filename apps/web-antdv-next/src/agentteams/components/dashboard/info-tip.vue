<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { Info } from '@lucide/vue';

/**
 * Compact ⓘ affordance for explanations that used to occupy a full paragraph
 * of the form. Keeps the default view focused on labels and controls while
 * preserving discoverability via hover and keyboard focus.
 */
const props = defineProps<{
  class?: ClassProp;
  iconClassName?: ClassProp;
  /** Accessible name for the trigger (the visible glyph is decorative). */
  label: string;
}>();
</script>

<template>
  <Tooltip>
    <TooltipTrigger>
      <button
        type="button"
        :aria-label="props.label"
        :class="
          cn(
            'inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            props.class,
          )
        "
      >
        <Info
          :class="cn('h-3.5 w-3.5', props.iconClassName)"
          aria-hidden="true"
        />
      </button>
    </TooltipTrigger>
    <!-- Hover/focus explanation. Keep it short: one concept, 1-2 sentences. -->
    <TooltipContent class="max-w-sm text-xs leading-relaxed">
      <slot></slot>
    </TooltipContent>
  </Tooltip>
</template>
