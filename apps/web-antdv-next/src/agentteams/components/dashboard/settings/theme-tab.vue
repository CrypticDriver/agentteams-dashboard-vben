<script setup lang="ts">
import type { ThemeBase, ThemeDefinition } from '@/lib/theme/types';

import { computed, ref } from 'vue';

import { useTheme } from '@/components/theme/theme-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { toast } from '@/core/toast';
import {
  exportTheme,
  parseExportedTheme,
  slugifyThemeId,
  ThemeConfigError,
} from '@/lib/theme/config';
import { useThemeStore } from '@/lib/theme/theme-store';
import { SYSTEM_THEME_ID } from '@/lib/theme/types';
import {
  Download,
  Lock,
  Monitor,
  Palette,
  Plus,
  Trash2,
  Upload,
} from '@lucide/vue';

import { DARK_PRESET, LIGHT_PRESET } from './theme-tab';
import ThemeTabCard from './theme-tab-card.vue';
import ThemeTabEditor from './theme-tab-editor.vue';
import ThemeTabIcon from './theme-tab-icon.vue';

/**
 * Settings → 外观 tab.
 * Theme switching, custom theme editor (≥30 visual parameters) and
 * JSON import/export.
 */

const { theme, setTheme, themes, resolvedTheme, locked } = useTheme();
const customThemes = useThemeStore((s) => s.customThemes);
const fileInputRef = ref<HTMLInputElement | null>(null);

const editingTheme = computed(
  () =>
    themes.value.find(
      (t) => t.id === theme.value && !t.builtin && !t.enterprise,
    ) ?? null,
);

function badgesOf(t: ThemeDefinition): string[] {
  return [
    ...(t.builtin ? ['内置'] : []),
    ...(t.enterprise ? ['企业'] : []),
    ...(!t.builtin && !t.enterprise ? ['自定义'] : []),
  ];
}

function handleCreateCustom() {
  const base: ThemeBase = resolvedTheme.value.base;
  const taken = new Set(themes.value.map((t) => t.id));
  const id = slugifyThemeId(`my-theme`, taken);
  const themeDef: ThemeDefinition = {
    id,
    name: '我的主题',
    base,
    variables: { ...(base === 'dark' ? DARK_PRESET : LIGHT_PRESET) },
    radius: 0.625,
    fontSize: 16,
  };
  useThemeStore.getState().addCustomTheme(themeDef);
  setTheme(id);
  toast.success('已创建自定义主题，现在可以调整各项参数');
}

function handleDelete(id: string) {
  useThemeStore.getState().removeCustomTheme(id);
  toast.success('已删除自定义主题');
}

function handleExport() {
  const editing = editingTheme.value;
  if (!editing) return;
  const json = exportTheme(editing);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agentteams-theme-${editing.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function handleImportFile(file: File) {
  try {
    const text = await file.text();
    const imported = parseExportedTheme(text);
    useThemeStore.getState().addCustomTheme(imported);
    setTheme(imported.id);
    toast.success(`主题「${imported.name}」导入成功`);
  } catch (error) {
    const message =
      error instanceof ThemeConfigError ? error.message : '导入失败';
    toast.error(message);
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) void handleImportFile(file);
  input.value = '';
}

function updateCustomTheme(next: ThemeDefinition) {
  useThemeStore.getState().updateCustomTheme(next);
}
</script>

<template>
  <div class="space-y-6">
    <!-- ── Theme picker ─────────────────────────────── -->
    <div class="space-y-2">
      <Label class="flex items-center gap-2">
        <Palette class="w-3.5 h-3.5" aria-hidden="true" />
        主题
      </Label>
      <p
        v-if="locked"
        class="text-xs text-muted-foreground flex items-center gap-1"
      >
        <Lock class="w-3 h-3" aria-hidden="true" />
        企业配置已锁定主题切换
      </p>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <ThemeTabCard
          :active="theme === SYSTEM_THEME_ID"
          :disabled="locked"
          label="跟随系统"
          @click="setTheme(SYSTEM_THEME_ID)"
        >
          <template #icon>
            <Monitor class="w-4 h-4" aria-hidden="true" />
          </template>
        </ThemeTabCard>
        <ThemeTabCard
          v-for="t in themes"
          :key="t.id"
          :active="theme === t.id"
          :disabled="locked"
          :label="t.nameZh || t.name"
          :badges="badgesOf(t)"
          @click="setTheme(t.id)"
        >
          <template #icon>
            <ThemeTabIcon :id="t.id" :base="t.base" />
          </template>
        </ThemeTabCard>
      </div>
    </div>

    <!-- ── Custom theme management ──────────────────── -->
    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <Label>自定义主题</Label>
        <div class="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            :disabled="locked"
            @click="handleCreateCustom"
          >
            <Plus class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            新建
          </Button>
          <Button
            variant="outline"
            size="sm"
            :disabled="locked"
            @click="fileInputRef?.click()"
          >
            <Upload class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
            导入 JSON
          </Button>
          <input
            ref="fileInputRef"
            type="file"
            accept="application/json,.json"
            aria-label="导入主题配置文件"
            class="hidden"
            @change="onFileChange"
          />
        </div>
      </div>

      <p v-if="customThemes.length === 0" class="text-xs text-muted-foreground">
        暂无自定义主题。点击「新建」创建，或导入 JSON 主题配置。
      </p>

      <div
        v-for="t in customThemes"
        :key="t.id"
        class="flex items-center gap-2 rounded-lg border p-2.5 text-sm"
      >
        <ThemeTabIcon :id="t.id" :base="t.base" />
        <span class="flex-1 truncate">{{ t.nameZh || t.name }}</span>
        <Badge variant="outline" class="text-xs">
          {{ t.base === 'dark' ? '暗色底' : '亮色底' }}
        </Badge>
        <Button
          v-if="theme === t.id"
          variant="outline"
          size="sm"
          @click="handleExport"
        >
          <Download class="w-3.5 h-3.5 mr-1" aria-hidden="true" />
          导出
        </Button>
        <Button
          variant="ghost"
          size="icon"
          class="h-8 w-8 text-destructive"
          :disabled="locked"
          :aria-label="`删除主题 ${t.name}`"
          @click="handleDelete(t.id)"
        >
          <Trash2 class="w-3.5 h-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>

    <!-- ── Editor ───────────────────────────────────── -->
    <ThemeTabEditor
      v-if="editingTheme"
      :key="editingTheme.id"
      :theme="editingTheme"
      @change="updateCustomTheme"
    />
  </div>
</template>
