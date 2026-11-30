// 产物页（artifacts-section.vue 及其子组件）共用的类型、常量与纯函数。
// 原版都写在 artifacts-section.tsx 顶部；SFC 拆分后几个子文件都要用，抽到这里。
import type { Component } from 'vue';

import { previewMaxBytes } from '@/lib/preview-limit';
import { Database, File, FileCode2, FileImage, FileText } from '@lucide/vue';

// ── 文件类型（与插件 Artifacts.kindOf 同款扩展名分组）──────────────────
const IMAGE_EXT = new Set(['bmp', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp']);
const DOC_EXT = new Set([
  'doc',
  'docx',
  'html',
  'markdown',
  'md',
  'pdf',
  'rst',
  'txt',
]);
const DATA_EXT = new Set(['csv', 'json', 'sql', 'tsv', 'xml', 'yaml', 'yml']);
const CODE_EXT = new Set([
  'c',
  'cpp',
  'go',
  'ini',
  'java',
  'js',
  'jsx',
  'py',
  'rs',
  'sh',
  'toml',
  'ts',
  'tsx',
]);

export type ArtifactKind = 'code' | 'data' | 'document' | 'image' | 'other';

export const KIND_ORDER: ArtifactKind[] = [
  'image',
  'document',
  'data',
  'code',
  'other',
];

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

export function kindOf(name: string): ArtifactKind {
  const ext = extOf(name);
  if (IMAGE_EXT.has(ext)) return 'image';
  if (DOC_EXT.has(ext)) return 'document';
  if (DATA_EXT.has(ext)) return 'data';
  if (CODE_EXT.has(ext)) return 'code';
  return 'other';
}

export const KIND_META: Record<
  ArtifactKind,
  { className: string; icon: Component; label: string }
> = {
  image: { label: '图片', icon: FileImage, className: 'text-amber-500' },
  document: { label: '文档', icon: FileText, className: 'text-blue-500' },
  data: { label: '数据', icon: Database, className: 'text-emerald-500' },
  code: { label: '代码', icon: FileCode2, className: 'text-violet-500' },
  other: { label: '其他', icon: File, className: 'text-muted-foreground' },
};

/** 统一文件条目（插件 FileEntry 的 dashboard 版：无 mxc 直链 fallback）。 */
export interface FileEntry {
  key: string;
  name: string;
  kind: ArtifactKind;
  /** 项目标题 */
  source: string;
  /** task_id / 指派人 */
  taskLabel: string;
  projectId: string;
  teamId?: string;
  taskId: string;
  /** 下载/预览参数：path=undefined → 结果文件（result_path）。 */
  path?: string;
}

export type SortMode = 'name' | 'time_asc' | 'time_desc';

export type Selection =
  | { artifactKind: ArtifactKind; kind: 'type' }
  | { kind: 'project'; projectId: string }
  | { kind: 'root' }
  | { kind: 'task'; projectId: string; taskId: string };

export interface PreviewState {
  entry: FileEntry;
  status: 'binary' | 'error' | 'loading' | 'ready';
  text?: string;
  error?: string;
}

// 预览拉取上限（F6.1 统一配置，默认 5MB）：更大的文件不做内联预览，引导下载。
export const PREVIEW_MAX_BYTES = previewMaxBytes();

// projectTs（多源兜底时间戳）统一在 @/lib/project-time（9/16 抽出，
// projects section 拓扑排序复用）。

/** 时间标签（插件 formatTime 同款：当天 HH:MM，跨天 M月D日 HH:MM）。 */
export function formatTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

/**
 * 非 2xx 响应的错误文案（预览与下载共用；原版两处各写了一遍同样的逻辑）：
 * 代理透传 controller 的 JSON 错误体 → 优先 message，其次 error，否则 HTTP 状态。
 */
export async function errorDetailOf(res: Response): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const body = (await res.json()) as null | {
      error?: string;
      message?: string;
    };
    if (typeof body?.message === 'string' && body.message) {
      detail = body.message;
    } else if (typeof body?.error === 'string' && body.error) {
      detail = body.error;
    }
  } catch {
    // non-JSON error body; keep the status
  }
  return detail;
}
