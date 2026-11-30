import type { Component } from 'vue';

// 敏感过滤共享定义（知识库 v2 server 侧同款，见 lib/sensitive-files）
import { SENSITIVE_PATTERNS } from '@/lib/sensitive-files';
import {
  Code,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
} from '@lucide/vue';

export interface FilesBrowserPanelProps {
  /** Storage owner: 'worker' browses {worker}/|agents/{worker}/, 'team' browses teams/{team}/shared/. */
  kind: 'team' | 'worker';
  ownerName: string;
}

export function isSafe(key: string): boolean {
  return !SENSITIVE_PATTERNS.some((p) => p.test(key));
}

/** 原版 getFileIcon 直接返回 JSX；这里返回「图标组件 + 类名」，由模板渲染。 */
export function getFileIcon(key: string): { class: string; icon: Component } {
  const ext = key.split('.').pop()?.toLowerCase();
  if (['gif', 'jpeg', 'jpg', 'png', 'webp'].includes(ext || ''))
    return { icon: ImageIcon, class: 'h-4 w-4 text-blue-500' };
  if (['markdown', 'md', 'txt'].includes(ext || ''))
    return { icon: FileText, class: 'h-4 w-4 text-green-500' };
  if (['json', 'toml', 'xml', 'yaml', 'yml'].includes(ext || ''))
    return { icon: Code, class: 'h-4 w-4 text-yellow-500' };
  if (['mermaid', 'mm', 'mmd'].includes(ext || ''))
    return { icon: Code, class: 'h-4 w-4 text-purple-500' };
  return { icon: FileIcon, class: 'h-4 w-4 text-muted-foreground' };
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function dirName(prefixKey: string): string {
  const trimmed = prefixKey.endsWith('/') ? prefixKey.slice(0, -1) : prefixKey;
  return trimmed.split('/').pop() || trimmed;
}

export function computeNextPrefix(
  currentPrefix: string,
  prefixKey: string,
): string {
  const basePrefix = currentPrefix ? `${currentPrefix}` : '';
  const subName = prefixKey.endsWith('/') ? prefixKey.slice(0, -1) : prefixKey;
  const rel = basePrefix ? subName.slice(basePrefix.length) : subName;
  const cleanRel = rel.endsWith('/') ? rel.slice(0, -1) : rel;
  if (!cleanRel || cleanRel.includes('//')) {
    return basePrefix;
  }
  return basePrefix ? `${basePrefix}${cleanRel}/` : `${cleanRel}/`;
}
