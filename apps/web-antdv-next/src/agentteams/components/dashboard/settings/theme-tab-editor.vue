<script setup lang="ts">
// 原版 `theme-tab.tsx` 里的 `ThemeEditor`。`onChange` 改为 `change` 事件。
import type {
  ThemeAnimationSpeed,
  ThemeBackgroundType,
  ThemeBase,
  ThemeDefinition,
  ThemeFontFamily,
  ThemeGradientDirection,
} from '@/lib/theme/types';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import {
  EDITABLE_COLOR_GROUPS,
  EDITABLE_COLOR_LABELS,
  FONT_FAMILY_LABELS,
  FONT_SIZE_BOUNDS,
  RADIUS_BOUNDS,
  SPACING_BOUNDS,
} from '@/lib/theme/types';
import {
  Blend,
  Droplets,
  Feather,
  Layers,
  Palette,
  Sparkles,
  Zap,
} from '@lucide/vue';

import { COLOR_SCHEMES } from './theme-tab';

const props = defineProps<{ theme: ThemeDefinition }>();

const emit = defineEmits<{ change: [next: ThemeDefinition] }>();

const variables = computed(() => props.theme.variables ?? {});

const BACKGROUND_TYPES = [
  { value: 'solid', label: '纯色', icon: Zap },
  { value: 'gradient', label: '渐变', icon: Blend },
  { value: 'mesh', label: '网格', icon: Layers },
  { value: 'noise', label: '噪点', icon: Feather },
  { value: 'particles', label: '粒子', icon: Sparkles },
] as const;

const GRADIENT_FALLBACKS = ['#10b981', '#3b82f6', '#8b5cf6'] as const;

/** 分组颜色参数：每项带变量名、当前值与取色器可用的 6 位 hex。 */
const colorGroups = computed(() =>
  EDITABLE_COLOR_GROUPS.map((group) => ({
    label: group.label,
    items: group.keys.map((key) => {
      const cssVar = `--${key}`;
      const value = variables.value[cssVar] ?? '#888888';
      const safeHex = /^#[0-9a-f]{6}$/i.test(value) ? value : '#888888';
      return { key, cssVar, value, safeHex, label: EDITABLE_COLOR_LABELS[key] };
    }),
  })),
);

function onChange(next: ThemeDefinition) {
  emit('change', next);
}

function setColor(key: string, value: string) {
  onChange({ ...props.theme, variables: { ...variables.value, [key]: value } });
}

function applyPreset(presetVars: Record<string, string>) {
  onChange({
    ...props.theme,
    variables: { ...variables.value, ...presetVars },
  });
  toast.success('已应用配色方案');
}

function updateNumber(key: keyof ThemeDefinition, value: number) {
  onChange({ ...props.theme, [key]: value });
}

function setGradientColor(index: number, value: string) {
  const colors = [...(props.theme.gradientColors ?? [''])];
  colors[index] = value;
  onChange({ ...props.theme, gradientColors: colors });
}

function inputValue(event: Event): string {
  return (event.target as HTMLInputElement).value;
}

function inputNumber(event: Event): number {
  return Number(inputValue(event));
}
</script>

<template>
  <div class="space-y-4 rounded-lg border p-4" data-testid="theme-editor">
    <Label class="flex items-center gap-2">
      <Palette class="w-3.5 h-3.5" aria-hidden="true" />
      编辑「{{ theme.nameZh || theme.name }}」（改动实时预览并自动保存）
    </Label>

    <!-- Name and base -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">主题名称</Label>
        <Input
          :value="theme.nameZh || theme.name"
          @update:value="onChange({ ...theme, nameZh: $event })"
        />
      </div>
      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">基础模式</Label>
        <Select
          :value="theme.base"
          @update:value="onChange({ ...theme, base: $event as ThemeBase })"
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="light">亮色底</SelectItem>
            <SelectItem value="dark">暗色底</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>

    <!-- Quick color scheme presets -->
    <div class="space-y-2">
      <Label class="text-xs text-muted-foreground">快速配色方案</Label>
      <div class="flex flex-wrap gap-2">
        <Button
          v-for="(preset, id) in COLOR_SCHEMES"
          :key="id"
          variant="outline"
          size="sm"
          class="text-xs"
          @click="applyPreset(preset.variables)"
        >
          {{ preset.label }}
        </Button>
      </div>
    </div>

    <!-- Grouped color parameters -->
    <div v-for="group in colorGroups" :key="group.label" class="space-y-2">
      <Label class="text-xs text-muted-foreground">{{ group.label }}</Label>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div v-for="item in group.items" :key="item.key" class="space-y-1">
          <Label class="text-xs text-muted-foreground">
            {{ item.label }}
          </Label>
          <div class="flex items-center gap-1.5">
            <input
              type="color"
              :aria-label="item.label"
              :value="item.safeHex"
              class="h-8 w-9 rounded border border-border bg-transparent p-0.5 cursor-pointer"
              @input="setColor(item.cssVar, inputValue($event))"
            />
            <Input
              :value="item.value"
              class="h-8 text-xs font-mono"
              @update:value="setColor(item.cssVar, $event)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- ── Visual Effects Section ──────────────────── -->
    <div class="border-t pt-4 space-y-4">
      <Label class="flex items-center gap-2">
        <Sparkles class="w-3.5 h-3.5" aria-hidden="true" />
        视觉效果
      </Label>

      <!-- Animation Speed -->
      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">动画速度</Label>
        <Select
          :value="theme.animationSpeed ?? 'normal'"
          @update:value="
            onChange({
              ...theme,
              animationSpeed: $event as ThemeAnimationSpeed,
            })
          "
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">无动画</SelectItem>
            <SelectItem value="slow">缓慢</SelectItem>
            <SelectItem value="normal">正常</SelectItem>
            <SelectItem value="fast">快速</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <!-- Background Type -->
      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">背景效果</Label>
        <div class="grid grid-cols-5 gap-2">
          <button
            v-for="option in BACKGROUND_TYPES"
            :key="option.value"
            :class="`flex flex-col items-center gap-1 p-2 rounded-md border text-xs transition-colors ${
              theme.backgroundType === option.value
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border hover:border-primary/50'
            }`"
            @click="
              onChange({
                ...theme,
                backgroundType: option.value as ThemeBackgroundType,
              })
            "
          >
            <component
              :is="option.icon"
              class="w-3.5 h-3.5"
              aria-hidden="true"
            />
            <span>{{ option.label }}</span>
          </button>
        </div>
      </div>

      <!-- Gradient Controls (shown when gradient/mesh selected) -->
      <div
        v-if="
          theme.backgroundType === 'gradient' || theme.backgroundType === 'mesh'
        "
        class="space-y-2"
      >
        <Label class="text-xs text-muted-foreground">渐变方向</Label>
        <Select
          :value="theme.gradientDirection ?? 'to-br'"
          @update:value="
            onChange({
              ...theme,
              gradientDirection: $event as ThemeGradientDirection,
            })
          "
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="to-t">至上</SelectItem>
            <SelectItem value="to-tr">至右上</SelectItem>
            <SelectItem value="to-r">至右</SelectItem>
            <SelectItem value="to-br">至右下</SelectItem>
            <SelectItem value="to-b">至下</SelectItem>
            <SelectItem value="to-bl">至左下</SelectItem>
            <SelectItem value="to-l">至左</SelectItem>
            <SelectItem value="to-tl">至左上</SelectItem>
            <SelectItem value="radial">径向</SelectItem>
            <SelectItem value="conic">锥形</SelectItem>
          </SelectContent>
        </Select>

        <Label class="text-xs text-muted-foreground">
          渐变颜色（至少 2 个）
        </Label>
        <div class="flex flex-wrap gap-2">
          <div
            v-for="(fallback, i) in GRADIENT_FALLBACKS"
            :key="i"
            class="flex items-center gap-1.5"
          >
            <input
              type="color"
              :aria-label="`渐变颜色 ${i + 1}`"
              :value="theme.gradientColors?.[i] ?? fallback"
              class="h-8 w-9 rounded border border-border bg-transparent p-0.5 cursor-pointer"
              @input="setGradientColor(i, inputValue($event))"
            />
            <Input
              :value="theme.gradientColors?.[i] ?? ''"
              :placeholder="`颜色 ${i + 1}`"
              class="h-8 text-xs font-mono w-28"
              @update:value="setGradientColor(i, $event)"
            />
          </div>
        </div>
      </div>

      <!-- Noise opacity (shown when noise selected) -->
      <div v-if="theme.backgroundType === 'noise'" class="space-y-1">
        <Label class="text-xs text-muted-foreground">
          噪点透明度（{{ theme.noiseOpacity ?? 0.03 }}）
        </Label>
        <input
          type="range"
          aria-label="噪点透明度"
          :min="0"
          :max="0.15"
          :step="0.005"
          :value="theme.noiseOpacity ?? 0.03"
          class="w-full accent-[hsl(var(--primary))]"
          @input="updateNumber('noiseOpacity', inputNumber($event))"
        />
      </div>

      <!-- Particle density (shown when particles selected) -->
      <div v-if="theme.backgroundType === 'particles'" class="space-y-1">
        <Label class="text-xs text-muted-foreground">
          粒子密度（{{ theme.particleDensity ?? 30 }}）
        </Label>
        <input
          type="range"
          aria-label="粒子密度"
          :min="0"
          :max="100"
          :step="5"
          :value="theme.particleDensity ?? 30"
          class="w-full accent-[hsl(var(--primary))]"
          @input="updateNumber('particleDensity', inputNumber($event))"
        />
      </div>
    </div>

    <!-- ── Surface Transparency Section ────────────── -->
    <div class="border-t pt-4 space-y-4">
      <Label class="flex items-center gap-2">
        <Droplets class="w-3.5 h-3.5" aria-hidden="true" />
        表面透明度与毛玻璃
      </Label>

      <!-- Surface transparency -->
      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">
          表面透明度（{{
            typeof theme.surfaceTransparency === 'number'
              ? theme.surfaceTransparency.toFixed(2)
              : '1.00'
          }}，1=不透明)
        </Label>
        <input
          type="range"
          aria-label="表面透明度"
          :min="0"
          :max="1"
          :step="0.01"
          :value="theme.surfaceTransparency ?? 1"
          class="w-full accent-[hsl(var(--primary))]"
          @input="updateNumber('surfaceTransparency', inputNumber($event))"
        />
      </div>

      <!-- Backdrop blur -->
      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">
          毛玻璃模糊（{{
            typeof theme.backdropBlur === 'number' ? theme.backdropBlur : 0
          }}px）
        </Label>
        <input
          type="range"
          aria-label="毛玻璃模糊"
          :min="0"
          :max="40"
          :step="1"
          :value="theme.backdropBlur ?? 0"
          class="w-full accent-[hsl(var(--primary))]"
          @input="updateNumber('backdropBlur', inputNumber($event))"
        />
      </div>
    </div>

    <!-- ── Typography Section ──────────────────────── -->
    <div class="border-t pt-4 space-y-4">
      <Label class="flex items-center gap-2">
        <Feather class="w-3.5 h-3.5" aria-hidden="true" />
        排版设置
      </Label>

      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">字体风格</Label>
        <Select
          :value="theme.fontFamily"
          @update:value="
            onChange({ ...theme, fontFamily: $event as ThemeFontFamily })
          "
        >
          <SelectTrigger>
            <SelectValue placeholder="选择字体风格" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="(label, value) in FONT_FAMILY_LABELS"
              :key="value"
              :value="value"
            >
              {{ label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>

    <!-- ── Layout Section ─────────────────────────── -->
    <div class="border-t pt-4 space-y-4">
      <Label class="flex items-center gap-2">
        <Layers class="w-3.5 h-3.5" aria-hidden="true" />
        布局参数
      </Label>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="space-y-1">
          <Label class="text-xs text-muted-foreground">
            圆角大小（{{ theme.radius ?? 0.625 }} rem）
          </Label>
          <input
            type="range"
            aria-label="圆角大小"
            :min="RADIUS_BOUNDS.min"
            :max="RADIUS_BOUNDS.max"
            :step="RADIUS_BOUNDS.step"
            :value="theme.radius ?? 0.625"
            class="w-full accent-[hsl(var(--primary))]"
            @input="onChange({ ...theme, radius: inputNumber($event) })"
          />
        </div>
        <div class="space-y-1">
          <Label class="text-xs text-muted-foreground">
            字号（{{ theme.fontSize ?? 16 }} px，缩放整体界面）
          </Label>
          <input
            type="range"
            aria-label="字号"
            :min="FONT_SIZE_BOUNDS.min"
            :max="FONT_SIZE_BOUNDS.max"
            :step="FONT_SIZE_BOUNDS.step"
            :value="theme.fontSize ?? 16"
            class="w-full accent-[hsl(var(--primary))]"
            @input="onChange({ ...theme, fontSize: inputNumber($event) })"
          />
        </div>
        <div class="space-y-1">
          <Label class="text-xs text-muted-foreground">
            间距基准（{{ theme.spacing ?? 0.25 }} rem）
          </Label>
          <input
            type="range"
            aria-label="间距基准"
            :min="SPACING_BOUNDS.min"
            :max="SPACING_BOUNDS.max"
            :step="SPACING_BOUNDS.step"
            :value="theme.spacing ?? 0.25"
            class="w-full accent-[hsl(var(--primary))]"
            @input="onChange({ ...theme, spacing: inputNumber($event) })"
          />
        </div>
      </div>
    </div>

    <!-- ── Advanced CSS ────────────────────────────── -->
    <div class="border-t pt-4 space-y-4">
      <Label class="flex items-center gap-2">
        <Zap class="w-3.5 h-3.5" aria-hidden="true" />
        高级选项
      </Label>

      <div class="space-y-1">
        <Label class="text-xs text-muted-foreground">自定义 Body 类名</Label>
        <Input
          placeholder="可选，用于添加额外 CSS 类"
          :value="theme.bodyClass ?? ''"
          @update:value="onChange({ ...theme, bodyClass: $event || undefined })"
        />
      </div>
    </div>
  </div>
</template>
