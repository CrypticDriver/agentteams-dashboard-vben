<script setup lang="ts">
import type { QuotaUnit, QuotaView } from '@/lib/files-model';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  bytesToQuotaInput,
  filesErrorText,
  quotaExactText,
  quotaFormValid,
  quotaValueToBytes,
} from '@/lib/files-model';
import { Loader2 } from '@lucide/vue';

import ErrorLine from './files-dialogs-error-line.vue';
import DialogShell from './files-dialogs-shell.vue';

const props = defineProps<{
  canAdmin: boolean;
  onSave: (_bytes: null | number) => Promise<void>;
  open: boolean;
  quota: null | QuotaView;
}>();

const emit = defineEmits<{
  'update:open': [open: boolean];
}>();

const raw = ref('');
const unit = ref<QuotaUnit>('MB');
const error = ref('');
const busy = ref(false);

watch(
  [() => props.open, () => props.quota?.quotaBytes],
  ([open, quotaBytes]) => {
    if (!open) return;
    const hit = bytesToQuotaInput(quotaBytes ?? null);
    raw.value = hit.value === null ? '' : String(hit.value);
    unit.value = hit.unit;
    error.value = '';
    busy.value = false;
  },
  { immediate: true },
);

const parsed = computed(() =>
  raw.value.trim() === '' ? null : Number(raw.value),
);
const invalid = computed(
  () =>
    parsed.value !== null &&
    (!Number.isFinite(parsed.value) || parsed.value < 0),
);

async function submit() {
  if (invalid.value) {
    error.value = '请输入 ≥0 的数值，留空表示不限';
    return;
  }
  const form = { value: parsed.value, unit: unit.value, files: null };
  if (!quotaFormValid(form)) {
    error.value = '配额值非法';
    return;
  }
  busy.value = true;
  try {
    await props.onSave(quotaValueToBytes(parsed.value, unit.value));
    emit('update:open', false);
  } catch (error_) {
    error.value = filesErrorText(error_);
  } finally {
    busy.value = false;
  }
}

function onInput(value: string) {
  raw.value = value;
  error.value = '';
}

function onUnitChange(event: Event) {
  unit.value = (event.target as HTMLSelectElement).value === 'GB' ? 'GB' : 'MB';
}
</script>

<template>
  <DialogShell
    :open="props.open"
    title="编辑配额"
    :description="
      props.canAdmin
        ? '留空 = 不限；0 = 零额度（十进制：1 MB = 1,000,000 bytes）'
        : '仅管理员可修改'
    "
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-3">
      <div class="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
        <div class="space-y-2">
          <Label for="hf-quota">容量</Label>
          <Input
            id="hf-quota"
            inputmode="decimal"
            :value="raw"
            :disabled="!props.canAdmin"
            placeholder="留空 = 不限"
            @update:value="onInput"
          />
        </div>
        <div class="space-y-2">
          <Label for="hf-quota-unit">单位</Label>
          <select
            id="hf-quota-unit"
            :value="unit"
            :disabled="!props.canAdmin"
            class="min-h-11 w-full rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-9"
            @change="onUnitChange"
          >
            <option value="MB">MB</option>
            <option value="GB">GB</option>
          </select>
        </div>
      </div>
      <p class="text-xs text-muted-foreground">
        {{ raw.trim() === '' ? '不限' : quotaExactText(parsed, unit) }}
      </p>
      <ErrorLine :text="error" />
    </div>
    <template #footer>
      <Button
        variant="ghost"
        :disabled="busy"
        @click="emit('update:open', false)"
      >
        取消
      </Button>
      <Button :disabled="busy || !props.canAdmin" @click="submit()">
        <Loader2 v-if="busy" class="size-4 animate-spin" aria-hidden="true" />
        保存
      </Button>
    </template>
  </DialogShell>
</template>
