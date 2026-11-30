import type { HumanFileEntry } from '@/lib/human-files-api';

import { extOf } from '@/lib/files-model';

export const IMAGE_EXT = new Set([
  'avif',
  'bmp',
  'gif',
  'jpeg',
  'jpg',
  'png',
  'svg',
  'webp',
]);
export const ARCHIVE_EXT = new Set([
  '7z',
  'bz2',
  'gz',
  'rar',
  'tar',
  'tgz',
  'xz',
  'zip',
]);

export function isImageName(name: string): boolean {
  return IMAGE_EXT.has(extOf(name));
}

export interface EntryActions {
  onDetails: (_entry: HumanFileEntry) => void;
  onDownload: (_entry: HumanFileEntry) => void;
  onRename: (_entry: HumanFileEntry) => void;
  onMove: (_entry: HumanFileEntry) => void;
  onEdit: (_entry: HumanFileEntry) => void;
  onDelete: (_entry: HumanFileEntry) => void;
  editable: (_entry: HumanFileEntry) => boolean;
}
