<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useOverlay } from '../_shared/overlay/context';

const props = defineProps<{ class?: ClassProp }>();
const context = useOverlay('AlertDialogDescription');
</script>

<template>
  <p
    :id="context.descriptionId"
    data-slot="alert-dialog-description"
    :class="cn('text-muted-foreground text-sm break-words', props.class)"
  >
    <slot></slot>
  </p>
</template>
