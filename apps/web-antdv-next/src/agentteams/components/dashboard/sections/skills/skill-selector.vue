<script setup lang="ts">
import type { SkillEntry } from '@/lib/skill-center-types';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useSkills } from '@/hooks/use-skill-center';
import { Plus, Search, X } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    placeholder?: string;
    value: string[];
  }>(),
  { placeholder: '' },
);

const emit = defineEmits<{ 'update:value': [skills: string[]] }>();

const search = ref('');
const filter = ref<'all' | 'custom' | 'nacos'>('all');
const open = ref(false);

const {
  data: result,
  isLoading,
  isError,
  error,
} = useSkills(
  () => search.value || undefined,
  () => (filter.value === 'all' ? null : filter.value),
);
const skills = computed(() => result.value?.skills ?? []);

const selectedSkills = computed(() =>
  skills.value.filter((s) => props.value.includes(s.name)),
);

const availableSkills = computed(() =>
  skills.value.filter((s) => !props.value.includes(s.name)),
);

function handleSelect(skill: SkillEntry) {
  if (props.value.includes(skill.name)) {
    emit(
      'update:value',
      props.value.filter((v) => v !== skill.name),
    );
  } else {
    emit('update:value', [...props.value, skill.name]);
  }
}

function handleRemove(name: string) {
  emit(
    'update:value',
    props.value.filter((v) => v !== name),
  );
}

function handleOpenChange(next: boolean) {
  open.value = next;
  if (!next) {
    search.value = '';
    filter.value = 'all';
  }
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap gap-1 min-h-[2rem]">
      <Badge
        v-for="skill in selectedSkills"
        :key="skill.name"
        variant="secondary"
        class="cursor-pointer hover:bg-destructive hover:text-destructive-foreground group pr-1"
      >
        <span class="max-w-[160px] truncate">{{ skill.name }}</span>
        <X
          class="ml-1 h-3 w-3 shrink-0 opacity-50 group-hover:opacity-100"
          aria-hidden="true"
          @click="
            (event: MouseEvent) => {
              event.stopPropagation();
              handleRemove(skill.name);
            }
          "
        />
      </Badge>
      <span
        v-if="props.value.length === 0 && props.placeholder"
        class="text-sm text-muted-foreground"
      >
        {{ props.placeholder }}
      </span>
    </div>

    <Dialog :open="open" @update:open="handleOpenChange">
      <Button
        variant="outline"
        size="sm"
        class="w-full justify-start"
        @click="open = true"
      >
        <Search class="h-4 w-4 mr-2" aria-hidden="true" />
        {{
          props.value.length > 0
            ? `${props.value.length} 个技能已选择，点击查看更多...`
            : '选择技能...'
        }}
      </Button>

      <DialogContent
        class="w-full min-w-0 max-w-[95vw] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>选择技能</DialogTitle>
        </DialogHeader>

        <div class="min-w-0 space-y-3 overflow-x-hidden py-3">
          <div class="flex gap-2">
            <div class="relative flex-1 min-w-0">
              <Search
                class="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10"
                aria-hidden="true"
              />
              <Input
                v-model:value="search"
                placeholder="搜索技能..."
                class="pl-9"
              />
            </div>
            <select
              :value="filter"
              class="rounded-md border border-input bg-background px-2 py-1 text-sm shrink-0"
              @change="
                (event: Event) =>
                  (filter = (event.target as HTMLSelectElement).value as
                    | 'all'
                    | 'custom'
                    | 'nacos')
              "
            >
              <option value="all">全部</option>
              <option value="custom">自定义</option>
              <option value="nacos">Nacos</option>
            </select>
          </div>

          <div class="max-h-60 min-h-0 overflow-y-auto space-y-1">
            <p
              v-if="isLoading"
              class="text-center text-sm text-muted-foreground py-4"
            >
              加载中...
            </p>
            <p
              v-else-if="isError"
              class="text-center text-sm text-red-500 py-4"
            >
              加载失败:
              {{ error instanceof Error ? error.message : '未知错误' }}
            </p>
            <p
              v-else-if="availableSkills.length === 0"
              class="text-center text-sm text-muted-foreground py-4"
            >
              {{ skills.length === 0 ? '暂无可用技能' : '没有匹配的技能' }}
            </p>
            <template v-else>
              <!-- 原版没写 type（浏览器默认 submit）；弹窗内容不在任何 form 里，不产生提交。 -->
              <!-- eslint-disable-next-line vue/html-button-has-type -->
              <button
                v-for="skill in availableSkills"
                :key="skill.name"
                class="w-full flex items-center gap-2 p-2 rounded-md hover:bg-muted text-left min-w-0"
                @click="handleSelect(skill)"
              >
                <Plus
                  class="h-4 w-4 text-muted-foreground shrink-0"
                  aria-hidden="true"
                />
                <div class="flex-1 min-w-0">
                  <div class="flex items-center gap-2">
                    <span
                      class="font-mono text-sm font-medium truncate max-w-[180px]"
                    >
                      {{ skill.name }}
                    </span>
                    <Badge
                      v-if="skill.source === 'nacos'"
                      variant="outline"
                      class="text-xs shrink-0"
                    >
                      Nacos
                    </Badge>
                    <Badge v-else variant="secondary" class="text-xs shrink-0">
                      自定义
                    </Badge>
                  </div>
                  <p
                    class="text-xs text-muted-foreground truncate max-w-[280px]"
                  >
                    {{ skill.description }}
                  </p>
                </div>
              </button>
            </template>
          </div>

          <div v-if="selectedSkills.length > 0" class="pt-2 border-t">
            <!-- 原版「):」与按钮之间没有空白；交给格式化会换行，渲染时多出一个空格。 -->
            <!-- prettier-ignore -->
            <p class="text-xs text-muted-foreground mb-2">
              已选择 ({{ selectedSkills.length }}):<Button
                variant="ghost"
                size="sm"
                class="h-5 px-1 text-xs text-destructive hover:text-destructive ml-2"
                @click="emit('update:value', [])"
              >
                全部取消
              </Button>
            </p>
            <div class="flex flex-wrap gap-1">
              <Badge
                v-for="skill in selectedSkills"
                :key="skill.name"
                variant="secondary"
                class="cursor-pointer hover:bg-destructive hover:text-destructive-foreground text-xs pr-1"
                @click="handleRemove(skill.name)"
              >
                <span class="max-w-[140px] truncate">{{ skill.name }}</span>
                <X class="ml-1 h-3 w-3 shrink-0" aria-hidden="true" />
              </Badge>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" @click="open = false">取消</Button>
          <Button @click="open = false">
            确定（{{ props.value.length }} 个）
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
