import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

import { env, pipeline } from '@huggingface/transformers';

let transcriber: null | Promise<AutomaticSpeechRecognitionPipeline> = null;

function post(message: Record<string, unknown>) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- 这是 Worker 全局的 postMessage，没有 targetOrigin 参数
  globalThis.postMessage(message);
}

globalThis.addEventListener(
  'message',
  async (
    event: MessageEvent<{
      assetBase: string;
      audio: Float32Array;
      language: 'auto' | 'en' | 'zh';
    }>,
  ) => {
    try {
      const { audio, assetBase, language } = event.data;
      env.allowLocalModels = true;
      env.allowRemoteModels = false;
      env.localModelPath = `${assetBase}/models/`;
      const wasm = env.backends.onnx.wasm;
      if (!wasm) throw new Error('onnx wasm backend unavailable');
      wasm.wasmPaths = `${assetBase}/wasm/`;
      // One thread works without COOP/COEP and keeps inference off the UI thread.
      wasm.numThreads = 1;
      transcriber ??= pipeline<'automatic-speech-recognition'>(
        'automatic-speech-recognition',
        'onnx-community/whisper-tiny',
        {
          dtype: 'q8',
          device: 'wasm',
          progress_callback: (progress) => {
            if (progress.status === 'progress') {
              post({
                type: 'progress',
                progress: Math.round(progress.progress),
              });
            }
          },
        },
      );
      const recognizer = await transcriber;
      post({ type: 'recognizing' });
      let whisperLanguage: string | undefined;
      if (language === 'zh') whisperLanguage = 'chinese';
      else if (language === 'en') whisperLanguage = 'english';
      const result = await recognizer(audio, {
        task: 'transcribe',
        language: whisperLanguage,
        chunk_length_s: 30,
        stride_length_s: 5,
      });
      const text = (
        Array.isArray(result)
          ? result.map((part) => part.text).join(' ')
          : result.text
      ).trim();
      if (!text) throw new Error('未识别到语音，请重试');
      post({ type: 'result', text });
    } catch (error) {
      console.error('Local speech recognition failed', error);
      transcriber = null;
      post({
        type: 'error',
        error: '本地语音识别失败，请重试或联系管理员检查语音资源',
      });
    }
  },
);
