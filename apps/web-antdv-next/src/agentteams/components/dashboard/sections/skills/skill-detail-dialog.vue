<script setup lang="ts">
import type { SkillEntry } from '@/lib/skill-center-types';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const props = defineProps<{
  open: boolean;
  skill: null | SkillEntry;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();
</script>

<template>
  <Dialog
    v-if="props.skill"
    :open="props.open"
    @update:open="emit('update:open', $event)"
  >
    <DialogContent class="sm:max-w-lg max-w-[95vw]">
      <DialogHeader>
        <DialogTitle class="font-mono">{{ props.skill.name }}</DialogTitle>
      </DialogHeader>
      <div class="space-y-3 py-4">
        <div class="space-y-1">
          <span class="text-xs font-medium text-muted-foreground">描述</span>
          <p class="text-sm">{{ props.skill.description || '无' }}</p>
        </div>
        <div class="grid grid-cols-2 gap-3 text-sm">
          <div>
            <span class="text-xs font-medium text-muted-foreground">来源</span>
            <p>
              {{
                props.skill.source === 'nacos'
                  ? `Nacos (${props.skill.sourceAlias || '—'})`
                  : props.skill.source === 'builtin'
                    ? '内置'
                    : '自定义'
              }}
            </p>
          </div>
          <div>
            <span class="text-xs font-medium text-muted-foreground">版本</span>
            <p>{{ props.skill.version || '—' }}</p>
          </div>
          <div>
            <span class="text-xs font-medium text-muted-foreground">
              文件数
            </span>
            <p>{{ props.skill.fileCount }}</p>
          </div>
          <div>
            <span class="text-xs font-medium text-muted-foreground">
              创建时间
            </span>
            <p>{{ new Date(props.skill.createdAt).toLocaleString('zh-CN') }}</p>
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          关闭
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
