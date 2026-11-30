<template>
  <div class="space-y-6 animate-pulse">
    <div class="h-8 w-48 bg-muted rounded-lg shimmer"></div>
    <div class="h-4 w-64 bg-muted rounded shimmer"></div>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div
        v-for="i in 4"
        :key="i"
        class="h-24 bg-muted rounded-xl shimmer"
      ></div>
    </div>
    <div class="h-48 bg-muted rounded-xl shimmer"></div>
  </div>
</template>
