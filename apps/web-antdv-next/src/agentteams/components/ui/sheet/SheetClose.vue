<script setup lang="ts">
import { useOverlay } from '../_shared/overlay/context';
import { Slot } from '../_shared/slot';

const context = useOverlay('SheetClose');
</script>

<template>
  <Slot @click="context.setOpen(false)">
    <slot></slot>
  </Slot>
</template>
