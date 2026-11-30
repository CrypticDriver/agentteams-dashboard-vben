import type { Component } from 'vue';

import { mxcToDownloadUrl } from '@/lib/matrix-media';
import { matrixProxyFetch } from '@/lib/matrix-write';
// 敏感过滤共享定义（知识库 v2 server 侧同款，见 lib/sensitive-files）
import { SENSITIVE_PATTERNS } from '@/lib/sensitive-files';
import {
  Code,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
} from '@lucide/vue';

export interface RoomFilesPanelProps {
  roomId: string;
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

export interface RoomFile {
  contentUri: string;
  downloadUrl?: string;
  eventId: string;
  filename: string;
  mimetype: string;
  size: number;
  timestamp: number;
}

interface RoomMessageEvent {
  content: {
    body?: string;
    info?: { mimetype?: string; size?: number };
    msgtype?: string;
    url?: string;
  };
  event_id: string;
  origin_server_ts: number;
  type: string;
}

export function extractFilesFromMessages(
  homeserver: string,
  messages: RoomMessageEvent[],
): RoomFile[] {
  return messages
    .filter((m) => {
      const msgtype = m.content?.msgtype;
      return (
        msgtype === 'm.file' ||
        msgtype === 'm.image' ||
        msgtype === 'm.audio' ||
        msgtype === 'm.video'
      );
    })
    .map((m) => ({
      eventId: m.event_id,
      filename:
        (m.content?.body as string) ||
        m.content?.url?.split('/').pop() ||
        '文件',
      mimetype: m.content?.info?.mimetype || 'application/octet-stream',
      size: m.content?.info?.size || 0,
      timestamp: m.origin_server_ts,
      contentUri: m.content?.url || '',
      downloadUrl: m.content?.url
        ? mxcToDownloadUrl(m.content.url, homeserver)
        : undefined,
    }));
}

export interface RoomFilesResult {
  files: RoomFile[];
  totalSize: number;
}

interface RoomFilesQueryResult {
  chunk: RoomMessageEvent[];
}

export async function fetchRoomFiles(
  homeserver: string,
  roomId: string,
): Promise<RoomFilesResult> {
  const res = await matrixProxyFetch(
    `/api/matrix/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=200`,
    { method: 'GET' },
  );
  if (!res.ok) throw new Error(`获取房间消息失败: ${res.status}`);
  const data = (await res.json()) as RoomFilesQueryResult;
  const files = extractFilesFromMessages(homeserver, data.chunk);
  const totalSize = files.reduce((sum, f) => sum + f.size, 0);
  return { files, totalSize };
}
