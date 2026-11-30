<script setup lang="ts">
import { useShallow } from '@/core/zstore';
import { selectTasksByRooms, useTaskStore } from '@/lib/task-store';
import { ListTodo } from '@lucide/vue';

import RoomTaskCard from './RoomTasksPanel-card.vue';

/**
 * 房间「任务」tab：只聚合本房间真实产生的工作流消息（TaskStore 由全局
 * /sync 写入）。底座没有「按房间查任务」的服务端接口，因此不按项目/团队
 * 反查，避免把别的房间的任务塞进来；空态明确说明数据来源。
 */
const props = defineProps<{ roomId: string }>();

const tasks = useTaskStore(
  useShallow((state) =>
    selectTasksByRooms(state.tasks, new Set([props.roomId])),
  ),
);
</script>

<template>
  <div
    v-if="tasks.length === 0"
    class="flex h-full flex-col items-center justify-center gap-2 p-6 text-center"
  >
    <ListTodo class="h-8 w-8 text-muted-foreground/50" aria-hidden="true" />
    <p class="text-xs font-medium">本空间还没有任务消息</p>
    <p class="text-xs leading-relaxed text-muted-foreground">
      Agent 在空间内发布工作流后，任务节点会按空间聚合在这里；状态来自
      Controller 项目正源。
    </p>
  </div>
  <div v-else class="h-full space-y-2 overflow-y-auto custom-scrollbar p-2">
    <RoomTaskCard v-for="task in tasks" :key="task.runId" :task="task" />
  </div>
</template>
