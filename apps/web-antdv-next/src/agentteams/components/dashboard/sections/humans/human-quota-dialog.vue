<script setup lang="ts">
import type { HumanQuotaResponse } from '@/lib/agentteams-api';
import type { QuotaUnit } from '@/lib/quota-edit';

import { computed, ref } from 'vue';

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
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  formatQuotaValue,
  quotaExactText,
  quotaFormToPayload,
  quotaFormValid,
  quotaInputNumber,
  quotaToForm,
} from '@/lib/quota-edit';
import { HardDrive } from '@lucide/vue';

const props = defineProps<{
  canManage: boolean;
  humanName: string;
  open: boolean;
  quota: HumanQuotaResponse | null;
}>();

const emit = defineEmits<{
  saved: [];
  'update:open': [open: boolean];
}>();

function parseNumberInput(raw: string): null | number {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return quotaInputNumber(Number(trimmed));
}

const initial = quotaToForm(props.quota);
const value = ref<null | number>(initial.value);
const unit = ref<QuotaUnit>(initial.unit);
const files = ref<null | number>(initial.files);
const busy = ref(false);
const error = ref('');

const form = computed(() => ({
  value: value.value,
  unit: unit.value,
  files: files.value,
}));
const exact = computed(() => quotaExactText(value.value, unit.value));

async function submit(payload: {
  quotaBytes: null | number;
  quotaFiles: null | number;
}) {
  if (!props.canManage || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await agentteamsApi.setHumanQuota(props.humanName, payload);
    toast.success('配额已保存');
    emit('saved');
    emit('update:open', false);
  } catch (error_) {
    const prefix =
      error_ instanceof ApiError && error_.status === 403
        ? '403 无权限：'
        : '保存失败：';
    error.value = `${prefix}${formatErrorMessage(error_)}`;
  } finally {
    busy.value = false;
  }
}

function save() {
  if (!quotaFormValid(form.value)) {
    error.value = '请输入有效配额（容量与文件数须 ≥ 0，文件数为整数）';
    return;
  }
  void submit(quotaFormToPayload(form.value));
}

function clear() {
  if (!props.canManage || busy.value) return;
  void submit({ quotaBytes: null, quotaFiles: null });
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !busy && emit('update:open', next)"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-[520px]">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <HardDrive class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          编辑配额 · {{ props.humanName }}
        </DialogTitle>
        <DialogDescription>
          十进制：1 MB = 1,000,000 bytes，1 GB = 1,000,000,000 bytes；留空 =
          不限，0 = 零额度。
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-4 py-1">
        <p
          v-if="!props.canManage"
          role="status"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          只读（403）：需要 L1 管理员权限才能修改配额。
        </p>
        <p
          v-if="error"
          role="alert"
          class="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
        >
          {{ error }}
        </p>

        <div class="space-y-2">
          <Label for="human-quota-value">容量</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Input
              id="human-quota-value"
              type="number"
              :min="0"
              :step="0.1"
              inputmode="decimal"
              :value="value ?? ''"
              placeholder="留空 = 不限"
              :disabled="!props.canManage || busy"
              class="min-w-[140px] flex-1"
              @update:value="(raw: string) => (value = parseNumberInput(raw))"
            />
            <Select
              :value="unit"
              :disabled="!props.canManage || busy"
              @update:value="
                (next: string) => (unit = next === 'GB' ? 'GB' : 'MB')
              "
            >
              <SelectTrigger class="w-[96px]" aria-label="配额单位">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MB">MB</SelectItem>
                <SelectItem value="GB">GB</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p class="text-xs text-muted-foreground">
            {{ exact || '留空 = 不限；0 = 零额度' }}
          </p>
        </div>

        <div class="space-y-2">
          <Label for="human-quota-files">文件数（可选）</Label>
          <Input
            id="human-quota-files"
            type="number"
            :min="0"
            :step="1"
            inputmode="numeric"
            :value="files ?? ''"
            placeholder="留空 = 不限"
            :disabled="!props.canManage || busy"
            @update:value="(raw: string) => (files = parseNumberInput(raw))"
          />
          <p class="text-xs text-muted-foreground">
            {{ files === null ? '留空 = 不限；0 = 零额度' : `${files} 个文件` }}
          </p>
        </div>

        <p v-if="props.quota" class="text-xs text-muted-foreground">
          当前已用 {{ formatQuotaValue(props.quota.usedBytes) }}
        </p>
      </div>

      <DialogFooter class="flex-wrap gap-2 sm:justify-between">
        <Button
          variant="ghost"
          class="min-h-11 text-destructive hover:text-destructive"
          :disabled="!props.canManage || busy"
          @click="clear"
        >
          清除配额
        </Button>
        <div class="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            class="min-h-11"
            :disabled="busy"
            @click="emit('update:open', false)"
          >
            取消
          </Button>
          <Button
            class="min-h-11"
            :disabled="!props.canManage || busy"
            @click="save"
          >
            {{ busy ? '保存中…' : '保存' }}
          </Button>
        </div>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
