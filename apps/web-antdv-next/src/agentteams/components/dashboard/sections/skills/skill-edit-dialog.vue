<script setup lang="ts">
import type { SkillEntry } from '@/lib/skill-center-types';

import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useUpdateSkill } from '@/hooks/use-skill-center';
import { Loader2 } from '@lucide/vue';

const props = defineProps<{
  open: boolean;
  skill: null | SkillEntry;
}>();

const emit = defineEmits<{
  success: [];
  'update:open': [open: boolean];
}>();

const description = ref(props.skill?.description || '');
const version = ref(props.skill?.version || '');
const error = ref('');

const { mutateAsync, isPending } = useUpdateSkill();

async function handleSave() {
  const skill = props.skill;
  if (!skill) return;
  error.value = '';
  // Only include fields the user actually touched so the server can
  // distinguish "explicitly cleared" (empty string) from "untouched"
  // (omitted). Sending the raw value when the input is non-empty lets
  // intentional edits through; sending undefined when empty avoids
  // clobbering the server-side value with an empty string.
  const data: { description?: string; version?: string } = {};
  if (description.value !== (skill.description ?? ''))
    data.description = description.value;
  if (version.value !== (skill.version ?? ''))
    data.version = version.value || undefined;
  if (Object.keys(data).length === 0) {
    emit('update:open', false);
    emit('success');
    return;
  }
  try {
    await mutateAsync({ name: skill.name, data });
    emit('update:open', false);
    emit('success');
  } catch (error_) {
    error.value = error_ instanceof Error ? error_.message : '保存失败';
  }
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      :key="props.skill?.name ?? 'new'"
      class="w-full min-w-0 max-w-[95vw] sm:max-w-md"
    >
      <DialogHeader>
        <DialogTitle>编辑技能</DialogTitle>
      </DialogHeader>

      <div class="min-w-0 space-y-4 overflow-x-hidden py-3">
        <div class="space-y-2">
          <label class="text-sm font-medium">技能名称</label>
          <Input
            :value="props.skill?.name || ''"
            disabled
            class="bg-muted cursor-not-allowed"
          />
        </div>

        <div class="space-y-2">
          <label class="text-sm font-medium">描述</label>
          <Input v-model:value="description" placeholder="输入技能描述..." />
        </div>

        <div class="space-y-2">
          <label class="text-sm font-medium">版本</label>
          <Input v-model:value="version" placeholder="例如: 1.0.0" />
        </div>

        <p v-if="error" class="text-sm text-destructive">{{ error }}</p>
      </div>

      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          取消
        </Button>
        <Button :disabled="isPending" @click="handleSave">
          <Loader2
            v-if="isPending"
            class="h-4 w-4 mr-1 animate-spin"
            aria-hidden="true"
          />
          保存
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
