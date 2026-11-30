<script setup lang="ts">
import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { LogIn, LogOut, Unlock } from '@lucide/vue';

import MatrixLoginForm from './matrix-login-form.vue';

const props = withDefaults(
  defineProps<{
    /** One-line variant for the room sidebar footer. */
    compact?: boolean;
    isLoggedIn: boolean;
    /** `v-model:show-login-dialog`。 */
    showLoginDialog: boolean;
    userId: null | string;
  }>(),
  { compact: false },
);

const emit = defineEmits<{
  loginClick: [];
  logout: [];
  'update:showLoginDialog': [open: boolean];
}>();

const shortId = computed(() => props.userId?.split(':')[0]?.slice(1));
</script>

<template>
  <div
    v-if="props.isLoggedIn && props.compact"
    class="flex min-w-0 items-center gap-1.5"
  >
    <Badge
      variant="outline"
      class="shrink-0 gap-1 border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400"
    >
      <Unlock class="w-3 h-3" aria-hidden="true" />
      对话已连接
    </Badge>
    <span
      class="min-w-0 flex-1 truncate text-xs text-muted-foreground"
      :title="shortId ?? ''"
    >
      {{ shortId }}
    </span>
    <Button
      variant="ghost"
      size="sm"
      class="h-6 w-6 shrink-0 p-0 text-muted-foreground"
      title="断开对话连接"
      aria-label="断开对话连接"
      @click="emit('logout')"
    >
      <LogOut class="w-3.5 h-3.5" aria-hidden="true" />
    </Button>
  </div>
  <div v-else-if="props.isLoggedIn" class="flex items-center gap-2">
    <Badge
      variant="outline"
      class="text-xs gap-1 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
    >
      <Unlock class="w-3 h-3" aria-hidden="true" />
      对话已连接
    </Badge>
    <Badge variant="outline" class="text-xs font-mono max-w-[120px] truncate">
      {{ shortId }}
    </Badge>
    <Button
      variant="ghost"
      size="sm"
      class="h-7 text-xs text-muted-foreground"
      @click="emit('logout')"
    >
      <LogOut class="w-3 h-3 mr-1" aria-hidden="true" />
      登出
    </Button>
  </div>
  <Dialog
    v-else
    :open="props.showLoginDialog"
    @update:open="emit('update:showLoginDialog', $event)"
  >
    <DialogTrigger>
      <Button
        variant="outline"
        size="sm"
        class="h-7 text-xs gap-1"
        @click="emit('loginClick')"
      >
        <LogIn class="w-3 h-3" aria-hidden="true" />
        连接对话
      </Button>
    </DialogTrigger>
    <DialogContent class="max-w-[95vw] sm:max-w-sm">
      <DialogHeader>
        <DialogTitle>连接你的 Agent</DialogTitle>
      </DialogHeader>
      <MatrixLoginForm @login-success="emit('update:showLoginDialog', false)" />
    </DialogContent>
  </Dialog>
</template>
