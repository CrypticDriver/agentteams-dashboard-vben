<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import {
  decodeSpeechRecording,
  encodeSpeechWav,
  MAX_SPEECH_SECONDS,
} from '@/lib/speech-audio';
import { normalizeSpeechTranscript } from '@/lib/speech-transcript';
import { ChevronDown, Loader2, Mic, Square, X } from '@lucide/vue';

type Phase = 'idle' | 'recording' | 'requesting' | 'transcribing';

const props = defineProps<{ disabled: boolean }>();

const emit = defineEmits<{
  busyChange: [busy: boolean];
  transcript: [text: string];
}>();

const phase = ref<Phase>('idle');
const seconds = ref(0);
const progress = ref('');
const error = ref<null | string>(null);
const settingsOpen = ref(false);
const provider = ref<'dashscope' | 'local'>('local');
const language = ref<'auto' | 'en' | 'zh'>('zh');
const dashscopeAvailable = ref(false);
let generation = 0;
let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let timer: null | ReturnType<typeof setInterval> = null;
let worker: null | Worker = null;
let request: AbortController | null = null;

function releaseMicrophone() {
  if (timer) clearInterval(timer);
  timer = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}

function dispose() {
  generation++;
  if (recorder) {
    recorder.onstop = null;
    if (recorder.state !== 'inactive') recorder.stop();
    recorder = null;
  }
  releaseMicrophone();
  worker?.terminate();
  worker = null;
  request?.abort();
  request = null;
}

onBeforeUnmount(() => {
  dispose();
  emit('busyChange', false);
});

watch(settingsOpen, (open, _previous, onCleanup) => {
  if (!open) return;
  const controller = new AbortController();
  atFetch(apiUrl('/api/agentteams/speech'), {
    signal: controller.signal,
    cache: 'no-store',
  })
    .then(async (response) => (response.ok ? response.json() : null))
    .then((config) => {
      if (!controller.signal.aborted) {
        dashscopeAvailable.value = config?.dashscopeAvailable === true;
      }
    })
    .catch(() => {
      if (!controller.signal.aborted) dashscopeAvailable.value = false;
    });
  onCleanup(() => controller.abort());
});

function cancel() {
  dispose();
  phase.value = 'idle';
  error.value = null;
  emit('busyChange', false);
}

function finishRecording() {
  phase.value = 'transcribing';
  progress.value = '正在处理录音…';
  recorder?.stop();
  releaseMicrophone();
}

async function start() {
  if (phase.value !== 'idle' || props.disabled) return;
  error.value = null;
  if (!globalThis.isSecureContext) {
    error.value =
      '语音输入需要 HTTPS 或 localhost，请使用安全地址打开 Dashboard';
    return;
  }
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === 'undefined'
  ) {
    error.value = '当前浏览器不支持录音，请使用新版 Chrome、Edge 或 Safari';
    return;
  }
  const current = ++generation;
  // 原版闭包捕获的是点「开始」那一刻的识别方式与语言。
  const chosenProvider = provider.value;
  const chosenLanguage = language.value;
  phase.value = 'requesting';
  settingsOpen.value = false;
  emit('busyChange', true);

  const fail = (message: string) => {
    if (current !== generation) return;
    dispose();
    phase.value = 'idle';
    error.value = message;
    emit('busyChange', false);
  };
  const accept = async (text: string) => {
    if (current !== generation) return;
    if (!text.trim()) {
      fail('未识别到语音，请重试');
      return;
    }
    try {
      const normalized = await normalizeSpeechTranscript(text, chosenLanguage);
      if (current !== generation) return;
      emit('transcript', normalized);
      phase.value = 'idle';
      emit('busyChange', false);
    } catch {
      fail('语音文字转换失败，请重试');
    }
  };

  try {
    const media = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (current !== generation) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = media;
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(
      (type) => MediaRecorder.isTypeSupported(type),
    );
    const capture = new MediaRecorder(
      media,
      mimeType ? { mimeType } : undefined,
    );
    recorder = capture;
    const chunks: Blob[] = [];
    capture.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- 与原版一致用 on* 赋值，和同一录音器上的 ondataavailable/onstop 一起由 dispose 统一摘除
    capture.onerror = () => fail('麦克风录音中断，请重试');
    capture.onstop = async () => {
      releaseMicrophone();
      if (current !== generation) return;
      phase.value = 'transcribing';
      try {
        const audio = await decodeSpeechRecording(
          new Blob(chunks, { type: capture.mimeType }),
        );
        if (current !== generation) return;
        if (chosenProvider === 'dashscope') {
          progress.value = '百炼正在识别…';
          const controller = new AbortController();
          request = controller;
          const timeout = setTimeout(() => controller.abort(), 65_000);
          try {
            const response = await atFetch(
              apiUrl(`/api/agentteams/speech?language=${chosenLanguage}`),
              {
                method: 'POST',
                headers: { 'Content-Type': 'audio/wav' },
                body: encodeSpeechWav(audio),
                signal: controller.signal,
              },
            );
            const result = await response.json();
            if (!response.ok) {
              throw new Error(result.error || '语音识别失败，请重试');
            }
            await accept(result.text);
          } finally {
            clearTimeout(timeout);
          }
        } else {
          progress.value = '正在加载本地语音模型，首次使用需要稍等…';
          worker ??= new Worker(
            // oxlint-disable-next-line unicorn/relative-url-style -- Vite 靠 `./` 相对写法识别并打包 worker 入口
            new URL('./speech.worker.ts', import.meta.url),
            { type: 'module' },
          );
          // oxlint-disable-next-line unicorn/prefer-add-event-listener -- worker 会被下一次录音复用，回调必须整体替换而不是叠加监听
          worker.onmessage = (event) => {
            if (current !== generation) return;
            const result = event.data;
            if (result.type === 'progress') {
              progress.value = `正在加载本地语音模型 ${result.progress}%`;
            }
            if (result.type === 'recognizing') {
              progress.value = '正在本地识别…';
            }
            if (result.type === 'result') void accept(result.text);
            if (result.type === 'error') fail(result.error);
          };
          // oxlint-disable-next-line unicorn/prefer-add-event-listener -- 同上：复用的 worker 上回调必须整体替换
          worker.onerror = () => fail('本地语音识别无法启动，请重试');
          const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
          worker.postMessage(
            {
              audio,
              language: chosenLanguage,
              assetBase: new URL(
                `${basePath}/speech/ff41770`,
                window.location.origin,
              ).href,
            },
            [audio.buffer],
          );
        }
      } catch (error_) {
        fail(
          error_ instanceof Error && error_.name !== 'AbortError'
            ? error_.message
            : '语音识别超时，请重试',
        );
      }
    };
    capture.start();
    seconds.value = 0;
    phase.value = 'recording';
    const started = Date.now();
    timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      seconds.value = Math.min(elapsed, MAX_SPEECH_SECONDS);
      if (elapsed >= MAX_SPEECH_SECONDS && capture.state === 'recording') {
        finishRecording();
      }
    }, 250);
  } catch (error_) {
    fail(
      error_ instanceof DOMException && error_.name === 'NotAllowedError'
        ? '麦克风权限未开启，请允许录音后重试'
        : '无法打开麦克风，请检查设备后重试',
    );
  }
}
</script>

<template>
  <div class="flex min-w-0 flex-wrap items-center gap-1">
    <template v-if="phase === 'idle'">
      <Button
        variant="ghost"
        size="sm"
        class="h-7 w-7 shrink-0 p-0 text-muted-foreground"
        :disabled="props.disabled"
        aria-label="开始语音输入"
        :title="`语音输入（${provider === 'local' ? '本地免费' : '百炼付费'}）`"
        @click="start"
      >
        <Mic class="h-4 w-4" aria-hidden="true" />
      </Button>
      <Popover v-model:open="settingsOpen">
        <PopoverTrigger>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 w-5 shrink-0 p-0"
            :disabled="props.disabled"
            aria-label="语音设置"
          >
            <ChevronDown class="h-3 w-3" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" class="space-y-2 text-xs">
          <label class="block space-y-1">
            <span>语音识别方式</span>
            <select
              v-model="provider"
              aria-label="语音识别方式"
              class="w-full rounded-md border bg-background p-2 text-sm"
            >
              <option value="local">本地免费（音频不上传）</option>
              <option value="dashscope" :disabled="!dashscopeAvailable">
                百炼（按量付费）
              </option>
            </select>
          </label>
          <label class="block space-y-1">
            <span>识别语言</span>
            <select
              v-model="language"
              aria-label="识别语言"
              class="w-full rounded-md border bg-background p-2 text-sm"
            >
              <option value="zh">中文（简体）</option>
              <option value="en">English</option>
              <option value="auto">自动识别</option>
            </select>
          </label>
          <p class="text-muted-foreground">
            本地模型首次使用需要加载，之后会缓存。每次最多录制 60
            秒，转写后可编辑再发送。
          </p>
          <p v-if="!dashscopeAvailable" class="text-muted-foreground">
            请管理员在「设置 → 后端 → 语音识别」配置百炼 API Key 后启用。
          </p>
          <p v-if="provider === 'dashscope'" class="text-muted-foreground">
            录音将发送至百炼，按管理员配置的服务计费。
          </p>
        </PopoverContent>
      </Popover>
    </template>
    <template v-else>
      <Button
        v-if="phase === 'recording'"
        variant="ghost"
        size="sm"
        class="h-7 gap-1 px-1.5 text-red-600"
        aria-label="完成录音"
        @click="finishRecording"
      >
        <Square class="h-3 w-3 fill-current" aria-hidden="true" />
        {{ seconds }}s · 完成
      </Button>
      <Loader2
        v-else
        class="h-4 w-4 shrink-0 animate-spin"
        aria-hidden="true"
      />
      <span
        role="status"
        class="max-w-36 truncate text-xs text-muted-foreground"
        :title="progress"
      >
        {{
          phase === 'requesting'
            ? '等待麦克风权限…'
            : phase === 'recording'
              ? `${provider === 'local' ? '本地免费' : '百炼付费'} · 录音中`
              : progress
        }}
      </span>
      <Button
        variant="ghost"
        size="sm"
        class="h-7 w-7 shrink-0 p-0"
        aria-label="取消语音输入"
        title="取消语音输入"
        @click="cancel"
      >
        <X class="h-4 w-4" aria-hidden="true" />
      </Button>
    </template>
    <span v-if="error" role="alert" class="max-w-60 text-xs text-destructive">
      {{ error }}
    </span>
  </div>
</template>
