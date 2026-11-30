import { resolveTargetDir } from '@/lib/files-model';

export interface FileOpTarget {
  isDir: boolean;
  name: string;
  path: string;
  size?: number;
}

export function editableReason(
  target: FileOpTarget | null,
  maxBytes: number,
): null | string {
  if (!target || target.isDir) return '目录不可编辑';
  if ((target.size ?? 0) > maxBytes) return '文件超过 1 MiB，无法在线编辑';
  return null;
}

/** 目标目录展示（上传/新建共用同一解析）。 */
export function displayTargetDir(
  uploadDir: null | string | undefined,
  dirPath: string,
): string {
  return resolveTargetDir(uploadDir, dirPath);
}
