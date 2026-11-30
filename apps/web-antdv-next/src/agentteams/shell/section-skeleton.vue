<template>
  <div class="animate-pulse space-y-6">
    <div class="bg-muted shimmer h-8 w-48 rounded-lg"></div>
    <div class="bg-muted shimmer h-4 w-64 rounded"></div>
    <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <div
        v-for="i in 4"
        :key="i"
        class="bg-muted shimmer h-24 rounded-xl"
      ></div>
    </div>
    <div class="bg-muted shimmer h-48 rounded-xl"></div>
  </div>
</template>
