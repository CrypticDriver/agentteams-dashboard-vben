<script setup lang="ts">
import type { HumanConfigRecord } from '@/lib/agentteams-api';
import type {
  ModelAccessDraft,
  ModelAccessScopeDraft,
} from '@/lib/model-access';

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/core/toast';
import { useModelSelection } from '@/hooks/use-model-selection';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  allSurfacesLocked,
  buildModelAccessPayload,
  capabilitiesFromHumanRecord,
  draftFromHumanRecord,
  emptyScope,
  findPairIssues,
} from '@/lib/model-access';
import { buildModelCandidateCatalog } from '@/lib/model-catalog';
import { Brain, Plus } from '@lucide/vue';

import ScopeEditor from './human-model-access-dialog-scope-editor.vue';

const props = defineProps<{
  canManage: boolean;
  humanName: string;
  open: boolean;
  record: HumanConfigRecord | null;
}>();

const emit = defineEmits<{
  saved: [];
  'update:open': [open: boolean];
}>();

const draft = ref<ModelAccessDraft>(draftFromHumanRecord(props.record));
const dirty = ref(false);
const tables = ref<string[]>([]);
const busy = ref(false);
const error = ref('');

let alive = true;
onMounted(() => {
  agentteamsApi
    .listModelAccessTables()
    .then((result) => {
      if (alive) tables.value = result.tables;
    })
    .catch(() => {
      if (alive) tables.value = [];
    });
});
onBeforeUnmount(() => {
  alive = false;
});

const locked = computed(() =>
  allSurfacesLocked(capabilitiesFromHumanRecord(props.record)),
);
const readOnly = computed(() => !props.canManage || locked.value);
const issues = computed(() => findPairIssues(draft.value));
// provider / model 候选与其它模型编辑入口同源（use-model-selection）。
// 候选为空（Console 会话失效 / 未配路由）时 Combobox 仍可自由输入。
const modelSelection = useModelSelection();
const catalog = computed(() =>
  buildModelCandidateCatalog(modelSelection.options.value),
);

function updateScope(index: number, next: ModelAccessScopeDraft) {
  dirty.value = true;
  draft.value = {
    scopes: draft.value.scopes.map((scope, i) => (i === index ? next : scope)),
  };
}

function removeScope(index: number) {
  dirty.value = true;
  draft.value = {
    scopes: draft.value.scopes.filter((_, i) => i !== index),
  };
}

function addScope() {
  dirty.value = true;
  draft.value = { scopes: [...draft.value.scopes, emptyScope()] };
}

async function save() {
  if (readOnly.value || busy.value || issues.value.length > 0) return;
  busy.value = true;
  error.value = '';
  try {
    await agentteamsApi.saveHumanModelAccess(
      props.humanName,
      buildModelAccessPayload(draft.value),
    );
    toast.success('模型授权已保存');
    emit('saved');
    emit('update:open', false);
  } catch (error_) {
    const prefix =
      error_ instanceof ApiError && error_.status === 403 ? '403 无权限：' : '';
    error.value = `${prefix}${formatErrorMessage(error_)}`;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !busy && emit('update:open', next)"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <Brain class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          模型授权 · {{ props.humanName }}
        </DialogTitle>
        <DialogDescription>
          读-改-写只更新 spec.modelAccess；无有效作用域 =
          fail-closed（该人员名下 Worker 默认全部模型锁定）。
        </DialogDescription>
      </DialogHeader>

      <div class="max-h-[62vh] space-y-3 overflow-y-auto py-1">
        <p
          v-if="readOnly"
          role="status"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          只读（403）：{{
            locked
              ? '当前授权由上游继承或策略限制。'
              : '需要 L1 管理员权限才能修改模型授权。'
          }}
        </p>
        <p
          v-if="error"
          role="alert"
          class="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
        >
          {{ error }}
        </p>
        <p
          v-if="draft.scopes.length === 0"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          未配置模型授权（fail-closed）：添加作用域并授权 (provider, model)
          对后保存。
        </p>
        <p
          v-if="issues.length > 0"
          role="alert"
          class="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
        >
          有 {{ issues.length }} 行 (provider, model)
          不完整——补全或删除后再保存。
        </p>

        <ScopeEditor
          v-for="(scope, index) in draft.scopes"
          :key="index"
          :scope="scope"
          :index="index"
          :tables="tables"
          :catalog="catalog"
          :disabled="readOnly || busy"
          @change="(next: ModelAccessScopeDraft) => updateScope(index, next)"
          @remove="removeScope(index)"
        />

        <Button
          variant="outline"
          class="min-h-11"
          :disabled="readOnly || busy"
          @click="addScope"
        >
          <Plus class="mr-1 h-4 w-4" aria-hidden="true" />
          添加作用域
        </Button>
      </div>

      <DialogFooter>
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
          :disabled="readOnly || busy || issues.length > 0 || !dirty"
          @click="void save()"
        >
          {{ busy ? '保存中…' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
