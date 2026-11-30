<script setup lang="ts">
import type { FileRef } from '@/lib/file-refs';

import type {
  ComposerEditSession,
  ComposerMember,
  MentionEntry,
  SlashCommand,
} from './chat-composer';

import { computed, onMounted, ref, watch } from 'vue';

import { useControlledSync } from '@/components/ui/_shared/use-text-field';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { FolderOpen, Paperclip, Pencil, RefreshCw, Send, X } from '@lucide/vue';

import { SLASH_COMMANDS } from './chat-composer';
import FileRefPickerDialog from './components/FileRefPickerDialog.vue';
import { filterEmoji } from './composer-commands';
import { getAvatarColor } from './format';
import { CHAT_COLUMN_CLASS } from './layout';
import { useImeGuard } from './use-ime-guard';
import VoiceInput from './voice-input.vue';

const props = withDefaults(
  defineProps<{
    disabled: boolean;
    /** Active edit session (ArrowUp on an empty composer); Enter submits, Esc cancels */
    editSession?: ComposerEditSession | null;
    /** Optional workspace space for references; personal files remain available through uploads. */
    fileRefTarget?: { kind: 'team' | 'worker'; ownerName: string };
    isSending: boolean;
    isUploading?: boolean;
    members?: ComposerMember[];
    /** 是否传入决定「选择文件」按钮、粘贴上传是否可用，所以保持函数 prop。 */
    onFileUpload?: (_file: File) => Promise<void> | void;
    placeholder: string;
    roomId?: string;
    sendError: null | string;
    value: string;
  }>(),
  {
    editSession: null,
    fileRefTarget: undefined,
    isUploading: false,
    members: () => [],
    onFileUpload: undefined,
    roomId: undefined,
  },
);

const emit = defineEmits<{
  cancelEdit: [];
  /** Called when mentions list changes (for the parent to build m.mentions on send) */
  mentionsChange: [mentions: MentionEntry[]];
  /** Called when ArrowUp is pressed on an empty composer (edit my last message) */
  requestEditLast: [];
  /** Sends the message; receives the currently attached file references (#87). */
  send: [refs: FileRef[]];
  slashCommand: [command: string, args: string];
  submitEdit: [text: string];
  'update:value': [value: string];
}>();

const voiceBusy = ref(false);
// Track @mentions that were inserted
const mentions = ref<MentionEntry[]>([]);
// Expose mentions to parent whenever they change
onMounted(() => emit('mentionsChange', mentions.value));
watch(mentions, (next) => emit('mentionsChange', next));
const inputRef = ref<HTMLTextAreaElement | null>(null);
const ime = useImeGuard();
const fileInputRef = ref<HTMLInputElement | null>(null);
const dropdownRef = ref<HTMLDivElement | null>(null);
const syncAfterEmit = useControlledSync(
  inputRef,
  () => props.value,
  () => false,
);

// Workspace file references attached to the next message (#87)
const fileRefs = ref<FileRef[]>([]);
const pickerOpen = ref(false);

// Menu state
const menuDismissed = ref(false);
const menuSelectedIdx = ref(0);
// Cursor position tracked via events
const cursorPos = ref<null | number>(null);

function change(next: string) {
  emit('update:value', next);
  syncAfterEmit();
}

// @ mention: detect @ trigger
const mentionTrigger = computed(() => {
  const pos = cursorPos.value ?? props.value.length;
  const textBefore = props.value.slice(0, pos);
  // Find last @ that's either at start or after whitespace
  const atIndex = textBefore.lastIndexOf('@');
  if (atIndex === -1) return null;
  // Check that @ is at start or preceded by whitespace
  if (atIndex > 0 && !/\s/.test(textBefore[atIndex - 1] ?? '')) return null;
  const query = textBefore.slice(atIndex + 1);
  // Don't trigger if there's a space right after @ with no query
  return { atIndex, query };
});

// / command: detect / trigger at line start
const commandTrigger = computed(() => {
  if (!props.value.startsWith('/')) return null;
  const query = props.value.slice(1);
  // Don't trigger if there's already a space-separated command with args
  return { query };
});

// :emoji: trigger — last ':' preceded by whitespace/line start, short-code-ish query
const emojiTrigger = computed(() => {
  const pos = cursorPos.value ?? props.value.length;
  const textBefore = props.value.slice(0, pos);
  const colonIndex = textBefore.lastIndexOf(':');
  if (colonIndex <= 0) return null;
  if (!/\s/.test(textBefore[colonIndex - 1] ?? '')) return null;
  const query = textBefore.slice(colonIndex + 1);
  if (!/^[\w+-]*$/.test(query)) return null;
  return { colonIndex, query };
});

// Filtered emoji for : trigger
const filteredEmoji = computed(() => {
  if (!emojiTrigger.value) return [];
  return filterEmoji(emojiTrigger.value.query);
});

// Filtered members for @ mention
const filteredMembers = computed(() => {
  if (!mentionTrigger.value) return [];
  const q = mentionTrigger.value.query.toLowerCase();
  return props.members
    .filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.userId.toLowerCase().includes(q),
    )
    .slice(0, 8);
});

// Filtered commands for / trigger
const filteredCommands = computed(() => {
  if (!commandTrigger.value) return [];
  const q = commandTrigger.value.query.toLowerCase();
  if (!q) return SLASH_COMMANDS;
  return SLASH_COMMANDS.filter(
    (c) =>
      c.label.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q),
  );
});

// Derive the active menu from the current triggers; once dismissed it stays
// hidden until the user types again (see the textarea input handler)
const derivedMenuType = computed<'command' | 'emoji' | 'mention' | null>(() => {
  if (mentionTrigger.value && filteredMembers.value.length > 0) {
    return 'mention';
  }
  if (emojiTrigger.value && filteredEmoji.value.length > 0) return 'emoji';
  if (
    commandTrigger.value &&
    filteredCommands.value.length > 0 &&
    props.value.startsWith('/')
  ) {
    return 'command';
  }
  return null;
});
const menuType = computed(() =>
  menuDismissed.value ? null : derivedMenuType.value,
);
const menuItems = computed(() => {
  if (menuType.value === 'mention') return filteredMembers.value.length;
  if (menuType.value === 'emoji') return filteredEmoji.value.length;
  return filteredCommands.value.length;
});

// Close menu on click outside
watch(
  menuType,
  (type, _previous, onCleanup) => {
    if (!type) return;
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.value && !dropdownRef.value.contains(e.target as Node)) {
        menuDismissed.value = true;
      }
    };
    document.addEventListener('mousedown', handleClick);
    onCleanup(() => document.removeEventListener('mousedown', handleClick));
  },
  { immediate: true },
);

function handleSend() {
  if (props.isSending || voiceBusy.value) return;
  if (!props.value.trim() && fileRefs.value.length === 0) return;
  emit('send', fileRefs.value);
  // The parent owns `value` and clears it through update:value; refs are local
  // state so they are cleared here once handed to the parent.
  fileRefs.value = [];
}

function handleKeyDown(e: KeyboardEvent) {
  if (ime.isImeKey(e)) return;

  if (voiceBusy.value && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    return;
  }
  // Menu navigation
  if (menuType.value) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      menuSelectedIdx.value = (menuSelectedIdx.value + 1) % menuItems.value;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      menuSelectedIdx.value =
        (menuSelectedIdx.value - 1 + menuItems.value) % menuItems.value;
      return;
    }
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault();
      if (menuType.value === 'mention') {
        const member = filteredMembers.value[menuSelectedIdx.value];
        if (member) insertMention(member);
      } else if (menuType.value === 'emoji') {
        const entry = filteredEmoji.value[menuSelectedIdx.value];
        if (entry) insertEmoji(entry.char);
      } else {
        const command = filteredCommands.value[menuSelectedIdx.value];
        if (command) selectCommand(command);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      menuDismissed.value = true;
      return;
    }
  }

  // Edit session (element-web ArrowUp flow): Esc cancels, Enter saves
  if (props.editSession) {
    if (e.key === 'Escape') {
      e.preventDefault();
      emit('cancelEdit');
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (props.value.trim()) emit('submitEdit', props.value);
      return;
    }
  } else if (
    e.key === 'ArrowUp' &&
    !props.value &&
    e.currentTarget === e.target
  ) {
    // Empty composer + ArrowUp → start editing my latest message
    e.preventDefault();
    emit('requestEditLast');
    return;
  }

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
}

// Paste images/files straight to upload (AI-chat convention)
function handlePaste(e: ClipboardEvent) {
  const files = [...(e.clipboardData?.files ?? [])];
  if (files.length > 0 && props.onFileUpload && !props.disabled) {
    e.preventDefault();
    for (const file of files) void props.onFileUpload(file);
  }
}

// Insert a :short_code: emoji at the detected ':' position
function insertEmoji(char: string) {
  const value = props.value;
  const pos = inputRef.value?.selectionStart ?? value.length;
  const textBefore = value.slice(0, pos);
  const colonIndex = textBefore.lastIndexOf(':');
  if (colonIndex === -1) return;
  const before = value.slice(0, colonIndex);
  const after = value.slice(pos);
  change(`${before}${char} ${after}`);
  menuDismissed.value = true;
  requestAnimationFrame(() => {
    if (inputRef.value) {
      const newPos = colonIndex + char.length + 1;
      inputRef.value.focus();
      inputRef.value.setSelectionRange(newPos, newPos);
    }
  });
}

function insertMention(member: ComposerMember) {
  const value = props.value;
  const pos = inputRef.value?.selectionStart ?? value.length;
  const textBefore = value.slice(0, pos);
  const atIndex = textBefore.lastIndexOf('@');
  if (atIndex === -1) return;
  const before = value.slice(0, atIndex);
  const after = value.slice(pos);
  const placeholder = `@${member.displayName}`;
  change(`${before}${placeholder} ${after}`);
  // Track this mention for Matrix m.mentions protocol
  mentions.value = [
    ...mentions.value,
    { userId: member.userId, displayName: member.displayName, placeholder },
  ];
  menuDismissed.value = true;
  // Focus and set cursor after the mention
  requestAnimationFrame(() => {
    if (inputRef.value) {
      const newPos = atIndex + placeholder.length + 1;
      inputRef.value.focus();
      inputRef.value.setSelectionRange(newPos, newPos);
    }
  });
}

function selectCommand(command: SlashCommand) {
  if (command.id === 'clear') {
    change('');
    menuDismissed.value = true;
    return;
  }
  if (command.id === 'members' || command.id === 'help') {
    // Execute immediately
    emit('slashCommand', command.id, '');
    change('');
    menuDismissed.value = true;
    return;
  }
  // For commands with args (like /topic), fill in the command prefix
  change(`${command.label} `);
  menuDismissed.value = true;
  requestAnimationFrame(() => {
    if (inputRef.value) {
      inputRef.value.focus();
      const pos = `${command.label} `.length;
      inputRef.value.setSelectionRange(pos, pos);
    }
  });
}

function resize() {
  const target = inputRef.value;
  if (!target) return;
  target.style.height = 'auto';
  target.style.height = `${Math.min(target.scrollHeight, 120)}px`;
  target.style.overflowY = target.scrollHeight > 120 ? 'auto' : 'hidden';
}
onMounted(resize);
watch(() => props.value, resize, { flush: 'post' });

function handleFileClick() {
  fileInputRef.value?.click();
}

function handleFileChange(e: Event) {
  const files = [...((e.target as HTMLInputElement).files ?? [])];
  if (files.length > 0 && props.onFileUpload) {
    for (const file of files) void props.onFileUpload(file);
  }
  // Reset input so the same files can be selected again
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

function handleInput(e: Event) {
  const target = e.target as HTMLTextAreaElement;
  cursorPos.value = target.selectionStart;
  menuDismissed.value = false;
  menuSelectedIdx.value = 0;
  change(target.value);
}

function trackCursor(e: Event) {
  cursorPos.value = (e.currentTarget as HTMLTextAreaElement).selectionStart;
}

function handleTranscript(text: string) {
  const value = props.value;
  change(`${value}${value && !/\s$/.test(value) ? ' ' : ''}${text}`);
  requestAnimationFrame(() => {
    const input = inputRef.value;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  });
}

function submitEdit() {
  if (props.value.trim()) emit('submitEdit', props.value);
}

function removeRef(key: string) {
  fileRefs.value = fileRefs.value.filter((r) => r.key !== key);
}

function addRefs(refs: FileRef[]) {
  const prev = fileRefs.value;
  fileRefs.value = [
    ...prev,
    ...refs.filter((r) => !prev.some((p) => p.key === r.key)),
  ];
}
</script>

<template>
  <div
    data-chat-composer="true"
    class="relative shrink-0 border-t border-border bg-card/20 px-3 py-2.5 sm:px-6 sm:py-3"
  >
    <div class="mx-auto w-full" :class="CHAT_COLUMN_CLASS">
      <!-- Edit session bar (element-web style) -->
      <div
        v-if="editSession"
        class="flex items-center gap-2 px-3 py-1.5 mb-1.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-400"
      >
        <Pencil class="w-3 h-3 shrink-0" aria-hidden="true" />
        <span class="shrink-0 font-medium">编辑消息:</span>
        <span class="truncate flex-1">{{
          editSession.initialText.slice(0, 60)
        }}</span>
        <Button
          variant="ghost"
          size="sm"
          class="h-5 w-5 p-0 shrink-0 text-amber-600 hover:text-amber-700"
          title="取消编辑 (Esc)"
          @click="emit('cancelEdit')"
        >
          <X class="w-3 h-3" aria-hidden="true" />
        </Button>
      </div>

      <!-- Autocomplete dropdown -->
      <div
        v-if="menuType"
        ref="dropdownRef"
        class="absolute bottom-full left-1/2 z-50 mb-1 w-[min(calc(100%-1.5rem),780px)] -translate-x-1/2 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg max-h-48 custom-scrollbar"
      >
        <template v-if="menuType === 'mention'">
          <button
            v-for="(member, idx) in filteredMembers"
            :key="member.userId"
            class="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
            :class="idx === menuSelectedIdx ? 'bg-accent' : ''"
            @mousedown.prevent="insertMention(member)"
            @mouseenter="menuSelectedIdx = idx"
          >
            <Avatar class="w-5 h-5 shrink-0">
              <AvatarFallback
                class="text-xs"
                :class="getAvatarColor(member.userId)"
              >
                {{ member.displayName.slice(0, 2).toUpperCase() }}
              </AvatarFallback>
            </Avatar>
            <div class="min-w-0">
              <p class="text-xs font-medium truncate">
                {{ member.displayName }}
              </p>
              <p class="text-xs text-muted-foreground font-mono truncate">
                {{ member.userId }}
              </p>
            </div>
          </button>
        </template>
        <template v-if="menuType === 'emoji'">
          <button
            v-for="(entry, idx) in filteredEmoji"
            :key="entry.name"
            class="w-full flex items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
            :class="idx === menuSelectedIdx ? 'bg-accent' : ''"
            @mousedown.prevent="insertEmoji(entry.char)"
            @mouseenter="menuSelectedIdx = idx"
          >
            <span class="text-base leading-none shrink-0 w-6 text-center">{{
              entry.char
            }}</span>
            <div class="min-w-0">
              <p class="text-xs font-mono truncate">:{{ entry.name }}:</p>
              <p class="text-xs text-muted-foreground truncate">
                {{ entry.keywords }}
              </p>
            </div>
          </button>
        </template>
        <template v-if="menuType === 'command'">
          <button
            v-for="(cmd, idx) in filteredCommands"
            :key="cmd.id"
            class="w-full flex items-center gap-3 px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
            :class="idx === menuSelectedIdx ? 'bg-accent' : ''"
            @mousedown.prevent="selectCommand(cmd)"
            @mouseenter="menuSelectedIdx = idx"
          >
            <span class="text-muted-foreground shrink-0">
              <component
                :is="cmd.icon"
                class="w-3.5 h-3.5"
                aria-hidden="true"
              />
            </span>
            <div class="min-w-0">
              <p class="text-xs font-medium">{{ cmd.label }}</p>
              <p class="text-xs text-muted-foreground">{{ cmd.description }}</p>
            </div>
          </button>
        </template>
      </div>

      <!-- Attached file references (#87) -->
      <div
        v-if="fileRefs.length > 0"
        class="flex flex-wrap items-center gap-1 px-1"
        data-testid="composer-file-refs"
      >
        <span
          v-for="fileRef in fileRefs"
          :key="fileRef.key"
          class="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground"
        >
          {{ fileRef.name }}
          <button
            type="button"
            :aria-label="`移除 ${fileRef.name}`"
            class="hover:text-foreground"
            @click="removeRef(fileRef.key)"
          >
            <X class="w-3 h-3" aria-hidden="true" />
          </button>
        </span>
      </div>

      <!-- Input area: bordered rounded container with an inline toolbar, as in
           the workbench prototype (text area on top, actions on the row below). -->
      <div
        data-chat-composer-frame="true"
        class="rounded-xl border border-border bg-background/60 transition-colors focus-within:border-ring"
      >
        <input
          ref="fileInputRef"
          type="file"
          class="hidden"
          multiple
          accept="image/*,.pdf,.doc,.docx,.txt,.zip,.json,.csv"
          @change="handleFileChange"
        />
        <textarea
          ref="inputRef"
          :value="value"
          :placeholder="
            editSession ? '编辑消息... (Enter 保存, Esc 取消)' : placeholder
          "
          aria-label="消息"
          :disabled="disabled || voiceBusy"
          class="block w-full min-w-0 resize-none bg-transparent px-3.5 pt-2.5 pb-1 text-sm focus:outline-none min-h-[40px] max-h-[160px] placeholder:text-muted-foreground"
          rows="1"
          style="height: auto; overflow: hidden"
          @input="handleInput"
          @select="trackCursor"
          @keyup="trackCursor"
          @click="trackCursor"
          @keydown="handleKeyDown"
          @compositionstart="ime.onCompositionStart"
          @compositionend="ime.onCompositionEnd"
          @paste="handlePaste"
        ></textarea>
        <div class="flex items-center gap-1 px-2 pb-2 pt-0.5">
          <Button
            variant="ghost"
            size="sm"
            class="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
            :disabled="disabled || isUploading"
            title="上传文件（也可直接粘贴或拖拽）"
            @click="handleFileClick"
          >
            <RefreshCw
              v-if="isUploading"
              class="w-4 h-4 animate-spin"
              aria-hidden="true"
            />
            <Paperclip v-else class="w-4 h-4" aria-hidden="true" />
          </Button>

          <Button
            v-if="fileRefTarget || onFileUpload"
            variant="ghost"
            size="sm"
            class="h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
            :disabled="disabled || isUploading || isSending"
            title="选择文件（我的文件或工作空间）"
            @click="pickerOpen = true"
          >
            <FolderOpen class="w-4 h-4" aria-hidden="true" />
          </Button>

          <VoiceInput
            :key="`${roomId ?? ''}:${editSession?.eventId ?? 'draft'}`"
            :disabled="disabled || isSending || Boolean(editSession)"
            @busy-change="voiceBusy = $event"
            @transcript="handleTranscript"
          />

          <p
            class="ml-2 hidden min-w-0 truncate text-xs text-muted-foreground sm:block"
            title="↑ 编辑上一条 · @ 提及 · : 表情 · / 命令"
          >
            Enter 发送 · Shift+Enter 换行
          </p>

          <Button
            v-if="editSession"
            size="sm"
            class="ml-auto h-7 shrink-0 gap-1.5 px-2.5 text-xs"
            :disabled="!value.trim() || isSending"
            title="保存编辑 (Enter)"
            @click="submitEdit"
          >
            <Pencil class="w-3.5 h-3.5" aria-hidden="true" />
            <span class="hidden sm:inline">保存</span>
          </Button>
          <Button
            v-else
            size="sm"
            data-chat-send="true"
            aria-label="发送消息"
            class="ml-auto h-7 shrink-0 gap-1.5 px-2.5 text-xs"
            :disabled="
              (!value.trim() && fileRefs.length === 0) || isSending || voiceBusy
            "
            title="发送 (Enter)"
            @click="handleSend"
          >
            <RefreshCw
              v-if="isSending"
              class="w-3.5 h-3.5 animate-spin"
              aria-hidden="true"
            />
            <Send v-else class="w-3.5 h-3.5" aria-hidden="true" />
            <span class="hidden sm:inline">发送</span>
          </Button>
        </div>
      </div>
      <p v-if="sendError" class="mt-1 px-1 text-xs text-red-500 truncate">
        发送失败: {{ sendError }}
      </p>
    </div>

    <FileRefPickerDialog
      v-if="pickerOpen && (fileRefTarget || onFileUpload)"
      :open="pickerOpen"
      :kind="fileRefTarget?.kind ?? 'worker'"
      :owner-name="fileRefTarget?.ownerName ?? ''"
      :on-send-personal-file="onFileUpload"
      @update:open="pickerOpen = $event"
      @confirm="addRefs"
    />
  </div>
</template>
