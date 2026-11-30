<script setup lang="ts">
import { computed } from 'vue';

import { useHash } from '@/core/router-bridge';
import { hashForSection, resolveHash } from '@/lib/nav-hash';

import SetupForm from './manager-model-setup-form.vue';

const hash = useHash();
const params = computed(
  () =>
    resolveHash(hash.value.replace(/^#/, ''), (section) => section === 'models')
      ?.params,
);
const manager = computed(() => params.value?.get('manager'));
const returnTo = computed(
  () => params.value?.get('returnTo') || hashForSection('chat'),
);
</script>

<template>
  <SetupForm
    v-if="manager"
    :key="manager"
    :manager="manager"
    :return-to="returnTo"
  />
</template>
