<script setup lang="ts">
import CopyButton from '@/components/dashboard/copy-button.vue';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { UserCheck } from '@lucide/vue';

import { getAvatarColor } from './format';

const { data: humans, isLoading } = useHumans();
</script>

<template>
  <div class="space-y-3">
    <h3 class="text-sm font-semibold flex items-center gap-2">
      <UserCheck class="w-4 h-4 text-cyan-500" aria-hidden="true" />
      Human-in-the-Loop
    </h3>
    <Card v-if="isLoading" class="glass-card">
      <CardContent class="p-4 space-y-3">
        <div class="h-5 w-24 bg-muted rounded animate-pulse"></div>
        <div class="h-4 w-32 bg-muted rounded animate-pulse"></div>
      </CardContent>
    </Card>
    <template v-else-if="humans && humans.length > 0">
      <Card v-for="human in humans" :key="human.name" class="glass-card">
        <CardContent class="p-3">
          <div class="flex items-center gap-2">
            <Avatar class="w-6 h-6">
              <AvatarFallback
                class="text-xs"
                :class="getAvatarColor(human.matrixUserID || human.name)"
              >
                {{
                  (human.displayName || human.name).slice(0, 2).toUpperCase()
                }}
              </AvatarFallback>
            </Avatar>
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium truncate">
                {{ human.displayName }}
              </p>
              <p class="text-xs text-muted-foreground font-mono">
                @{{ human.name }}
              </p>
            </div>
            <Badge
              :variant="human.phase === 'Active' ? 'default' : 'secondary'"
              class="text-xs"
            >
              {{ human.phase }}
            </Badge>
          </div>
          <div v-if="human.matrixUserID" class="flex items-center gap-1 mt-2">
            <p class="text-xs text-muted-foreground font-mono truncate flex-1">
              {{ human.matrixUserID }}
            </p>
            <CopyButton :text="human.matrixUserID" class="h-5 w-5" />
          </div>
          <div v-if="human.rooms && human.rooms.length > 0" class="mt-2">
            <p class="text-xs text-muted-foreground mb-1">
              所在房间 ({{ human.rooms.length }})
            </p>
            <div class="flex flex-wrap gap-1">
              <Badge
                v-for="roomId in human.rooms.slice(0, 2)"
                :key="roomId"
                variant="outline"
                class="text-xs"
              >
                {{ roomId.slice(0, 15) }}...
              </Badge>
              <Badge
                v-if="human.rooms.length > 2"
                variant="outline"
                class="text-xs"
              >
                +{{ human.rooms.length - 2 }}
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>
    </template>
    <Card v-else class="glass-card">
      <CardContent class="p-6 text-center">
        <UserCheck
          class="w-8 h-8 text-muted-foreground mx-auto mb-2"
          aria-hidden="true"
        />
        <p class="text-xs text-muted-foreground">暂无人类用户</p>
      </CardContent>
    </Card>
  </div>
</template>
