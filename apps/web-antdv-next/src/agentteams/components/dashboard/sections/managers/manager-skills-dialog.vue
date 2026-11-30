<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Plus, X } from '@lucide/vue';

import { normalizeSkillTags } from './manager-skills-dialog';

const props = defineProps<{
  managerName: string;
  open: boolean;
  saving: boolean;
  /** 技能中心目录（快捷添加；不在目录里的存量条目照常保留）。 */
  suggestions?: string[];
  value: string[];
}>();

const emit = defineEmits<{
  cancel: [];
  submit: [skills: string[]];
}>();

const draft = ref<string[]>(props.value);
const input = ref('');

watch(
  () => `${props.managerName}\u0000${props.value.join('\u0001')}`,
  () => {
    draft.value = props.value;
  },
);

// 每次打开都从当前 spec 重新起稿（取消后重开不留上次未保存的改动）。
watch(
  () => props.open,
  (open) => {
    if (open) {
      draft.value = props.value;
      input.value = '';
    }
  },
);

function add(raw: string) {
  draft.value = normalizeSkillTags([...draft.value, raw]);
  input.value = '';
}

function remove(skill: string) {
  draft.value = draft.value.filter((row) => row !== skill);
}

function handleAddSubmit() {
  if (input.value.trim()) add(input.value);
}

const catalogOnly = computed(() =>
  (props.suggestions ?? []).filter((name) => !draft.value.includes(name)),
);
const changed = computed(
  () =>
    normalizeSkillTags(draft.value).join('\u0001') !==
    normalizeSkillTags(props.value).join('\u0001'),
);
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !next && emit('cancel')"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Skills 配置 - {{ props.managerName }}</DialogTitle>
        <DialogDescription>
          保存为整表替换（清空全部 =
          提交空表）。不在技能中心目录里的存量条目会原样保留。
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-3 py-2">
        <form class="flex items-center gap-2" @submit.prevent="handleAddSubmit">
          <Input
            aria-label="添加技能名"
            :value="input"
            placeholder="输入技能名后回车（如 nacos://team/skills 或本地技能名）"
            @update:value="(v: string) => (input = v)"
          />
          <Button type="submit" variant="outline" :disabled="!input.trim()">
            <Plus class="mr-1 size-3.5" aria-hidden="true" />
            添加
          </Button>
        </form>

        <div class="flex min-h-8 flex-wrap gap-1.5">
          <span v-if="draft.length === 0" class="text-xs text-muted-foreground">
            暂未配置技能
          </span>
          <template v-else>
            <Badge
              v-for="skill in draft"
              :key="skill"
              variant="secondary"
              class="gap-1 pr-1"
            >
              {{ skill }}
              <button
                type="button"
                :aria-label="`移除技能 ${skill}`"
                class="rounded-full p-0.5 hover:bg-muted"
                @click="remove(skill)"
              >
                <X class="size-3" aria-hidden="true" />
              </button>
            </Badge>
          </template>
        </div>

        <div v-if="catalogOnly.length > 0" class="space-y-1.5">
          <p class="text-xs text-muted-foreground">技能中心目录（点击添加）</p>
          <div class="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            <button
              v-for="name in catalogOnly.slice(0, 100)"
              :key="name"
              type="button"
              class="rounded-full border px-2 py-0.5 text-xs hover:bg-muted"
              @click="add(name)"
            >
              + {{ name }}
            </button>
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" @click="emit('cancel')">取消</Button>
        <Button
          :disabled="props.saving"
          @click="emit('submit', normalizeSkillTags(draft))"
        >
          {{ props.saving ? '保存中…' : changed ? '保存' : '保存（无改动）' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
