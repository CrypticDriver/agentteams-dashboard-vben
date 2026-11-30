<script setup lang="ts">
import { useOverlay } from '../_shared/overlay/context';
import { Slot } from '../_shared/slot';

const context = useOverlay('DialogClose');
</script>

<template>
  <Slot @click="context.setOpen(false)">
    <slot></slot>
  </Slot>
</template>
