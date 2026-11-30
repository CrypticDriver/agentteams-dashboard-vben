<script setup lang="ts">
import { useOverlay } from '../_shared/overlay/context';
import { Slot } from '../_shared/slot';

const context = useOverlay('DialogTrigger');
</script>

<template>
  <Slot
    aria-haspopup="dialog"
    :aria-expanded="context.open.value"
    :aria-controls="context.open.value ? context.contentId : undefined"
    :data-state="context.open.value ? 'open' : 'closed'"
    @click="context.setOpen(true)"
  >
    <slot></slot>
  </Slot>
</template>
