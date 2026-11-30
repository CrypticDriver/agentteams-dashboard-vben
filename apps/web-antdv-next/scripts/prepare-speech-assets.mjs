// AgentTeams 本地语音识别的静态资源：固定版本的 Whisper 模型 + onnxruntime 的 WASM 运行时，
// 放到 public/speech/<revision>/ 下由浏览器同源加载（只在用户录音时才取）。
// 对应原版 scripts/prepare-speech-assets.mjs；模型文件不进 git，需要时跑 `pnpm prepare:speech`。
import { createWriteStream } from 'node:fs';
import { copyFile, mkdir, rename, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.dirname(scriptDir);
const require = createRequire(import.meta.url);

const revision = 'ff41770';
const model = 'onnx-community/whisper-tiny';
const root = path.join(appDir, 'public', 'speech', revision);
const modelFiles = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];
const runtimeFiles = [
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
];
// 镜像站必须在这个地址下按同样的相对路径提供同一版本的模型文件。
const source = (
  process.env.SPEECH_MODEL_DOWNLOAD_BASE_URL ||
  `https://huggingface.co/${model}/resolve/${revision}`
).replace(/\/$/, '');

async function hasContent(file) {
  try {
    const info = await stat(file);
    return info.size > 0;
  } catch {
    return false;
  }
}

async function downloadModelFile(file) {
  const target = path.join(root, 'models', model, file);
  if (await hasContent(target)) return;
  await mkdir(path.dirname(target), { recursive: true });
  process.stdout.write(`Preparing speech model: ${file}\n`);
  const response = await fetch(`${source}/${file}`, {
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Speech asset ${file}: HTTP ${response.status}`);
  }
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(`${target}.tmp`),
  );
  await rename(`${target}.tmp`, target);
}

await Promise.all(modelFiles.map((file) => downloadModelFile(file)));

// onnxruntime-web 是 @huggingface/transformers 的依赖，从它那里解析才是 worker 实际用的版本。
const transformersRequire = createRequire(
  require.resolve('@huggingface/transformers'),
);
const runtimeDir = path.dirname(transformersRequire.resolve('onnxruntime-web'));
await mkdir(path.join(root, 'wasm'), { recursive: true });
for (const file of runtimeFiles) {
  await copyFile(path.join(runtimeDir, file), path.join(root, 'wasm', file));
}
await copyFile(
  path.join(scriptDir, 'whisper-LICENSE'),
  path.join(root, 'models', model, 'LICENSE'),
);
await copyFile(
  path.join(scriptDir, 'onnxruntime-LICENSE'),
  path.join(root, 'wasm', 'LICENSE'),
);
process.stdout.write(
  'Speech assets ready (loaded by the browser only when recording).\n',
);
