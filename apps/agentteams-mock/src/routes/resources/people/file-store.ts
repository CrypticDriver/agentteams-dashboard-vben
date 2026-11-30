import type {
  FileArea,
  FileObject,
  TrashRecord,
} from '../../../state/slices/people';
import type { JsonObject } from '../../../types';

/**
 * 文件区的纯函数（对象存储语义：只有对象，目录由路径前缀隐式存在）。
 * 路径一律是不带 `files/` 前缀的相对路径；出参再补前缀。
 */

export const FILES_PREFIX = 'files/';

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  bin: 'application/octet-stream',
  csv: 'text/csv; charset=utf-8',
  gif: 'image/gif',
  html: 'text/html; charset=utf-8',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  json: 'application/json',
  log: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  zip: 'application/zip',
};

export function contentTypeOf(rel: string): string {
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
}

/** RFC 6266：ASCII 回退名 + RFC 5987 的 UTF-8 名。 */
export function contentDispositionOf(rel: string): string {
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  const fallback = name.replaceAll(/[^ -~]|["%\\]/g, '_');
  const encoded = encodeURIComponent(name).replaceAll(
    /['()*]/g,
    (char) => `%${char.codePointAt(0)?.toString(16).toUpperCase() ?? ''}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function byCodePoint(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

export function sortedPaths(area: FileArea): string[] {
  return Object.keys(area.objects).toSorted(byCodePoint);
}

export function usedBytes(area: FileArea): number {
  let total = 0;
  for (const object of Object.values(area.objects)) total += object.size;
  return total;
}

/** `dir` 下（递归）的全部对象路径；`dir === ''` = 整个文件区。 */
export function pathsUnder(area: FileArea, dir: string): string[] {
  const prefix = dir === '' ? '' : `${dir}/`;
  return sortedPaths(area).filter((path) => path.startsWith(prefix));
}

/** 新建文件夹时前端写的占位对象（`<dir>/.keep`，空 body）。 */
const DIRECTORY_MARKER = '.keep';

/**
 * 目录列表：目录在前、文件在后，各自按名字排序；目录不存在返回 undefined。
 *
 * 占位对象 `.keep` 让空目录「存在」，但自己不出现在列表里——源 `lib/human-files-api.ts`
 * 的 `makeDirectory` 注释是「写 `<dir>/.keep` 占位（列表隐藏该标记对象）」，而客户端的
 * `normalizeEntry` 并不过滤它；前端的「空目录」状态要求 `entries` 为空。
 * 递归平铺（`listRecursive`）仍然带它：整目录下载 / 删除要拿到全部对象。
 */
export function listDirectory(
  area: FileArea,
  dir: string,
): JsonObject | undefined {
  const prefix = dir === '' ? '' : `${dir}/`;
  const directories = new Set<string>();
  const files: JsonObject[] = [];
  let found = dir === '';
  for (const path of sortedPaths(area)) {
    if (!path.startsWith(prefix)) continue;
    found = true;
    const rest = path.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash !== -1) {
      directories.add(rest.slice(0, slash));
      continue;
    }
    if (rest === DIRECTORY_MARKER) continue;
    const object = area.objects[path];
    if (!object) continue;
    files.push({
      name: rest,
      type: 'file',
      size: object.size,
      etag: object.etag,
      updatedAt: object.updatedAt,
    });
  }
  if (!found) return undefined;
  return {
    path: `${FILES_PREFIX}${prefix}`,
    entries: [
      ...[...directories]
        .toSorted(byCodePoint)
        .map((name) => ({ name, type: 'directory', size: 0 })),
      ...files,
    ],
  };
}

/** 递归平铺（`?recursive=1[&limit=][&cursor=]`）；`cursor` = 上一页最后一条的 `path`。 */
export function listRecursive(
  area: FileArea,
  dir: string,
  limit: number,
  cursor: string | undefined,
): JsonObject {
  const after =
    cursor === undefined
      ? undefined
      : cursor.replace(new RegExp(`^${FILES_PREFIX}`), '');
  const paths = pathsUnder(area, dir).filter(
    (path) => after === undefined || path > after,
  );
  const page = paths.slice(0, limit);
  const entries = page.map((path) => {
    const object = area.objects[path];
    return {
      path: `${FILES_PREFIX}${path}`,
      size: object?.size ?? 0,
      etag: object?.etag ?? '',
      updatedAt: object?.updatedAt ?? '',
    };
  });
  const last = page.at(-1);
  return {
    entries,
    ...(paths.length > page.length && last !== undefined
      ? { nextKey: `${FILES_PREFIX}${last}` }
      : {}),
  };
}

/** 写入 `rel` 会不会与现有对象的「文件 / 目录」形态冲突；返回冲突说明。 */
export function shapeConflict(area: FileArea, rel: string): string | undefined {
  const paths = Object.keys(area.objects);
  if (paths.some((path) => path.startsWith(`${rel}/`))) {
    return 'path is a directory';
  }
  const segments = rel.split('/');
  for (let depth = 1; depth < segments.length; depth += 1) {
    if (area.objects[segments.slice(0, depth).join('/')]) {
      return 'parent path is a file';
    }
  }
  return undefined;
}

/** 写入后会不会超配额（只在净增长时判定：缩小 / 等大覆盖永远允许）。 */
export function exceedsQuota(
  area: FileArea,
  rel: string,
  newSize: number,
): boolean {
  if (area.quotaBytes === null) return false;
  const delta = newSize - (area.objects[rel]?.size ?? 0);
  return delta > 0 && usedBytes(area) + delta > area.quotaBytes;
}

export function trashView(record: TrashRecord): JsonObject {
  return {
    id: record.id,
    path: `${FILES_PREFIX}${record.path}`,
    size: record.size,
    deletedAt: record.deletedAt,
    ...(record.caller === undefined ? {} : { caller: record.caller }),
    ...(record.role === undefined ? {} : { role: record.role }),
  };
}

/** 回收站条目 → 文件区对象（内容、ETag、修改时间原样带回）。 */
export function objectOfTrash(record: TrashRecord): FileObject {
  return {
    size: record.size,
    etag: record.etag,
    updatedAt: record.updatedAt,
    ...(record.content === undefined ? {} : { content: record.content }),
  };
}

/** ETag 比较（忽略弱校验前缀）；`header` 可以是逗号分隔的列表或 `*`。 */
export function etagMatches(header: string, etag: string): boolean {
  const strip = (value: string) => value.trim().replace(/^W\//, '');
  return header
    .split(',')
    .some((item) => item.trim() === '*' || strip(item) === strip(etag));
}

export type RangeResult =
  | { end: number; kind: 'partial'; start: number }
  | { kind: 'full' }
  | { kind: 'unsatisfiable' };

/** 只支持单段 `bytes=a-b` / `bytes=a-` / `bytes=-n`；其它写法按全量处理。 */
export function parseRange(
  header: string | undefined,
  size: number,
): RangeResult {
  if (header === undefined) return { kind: 'full' };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return { kind: 'full' };
  const [, first = '', second = ''] = match;
  if (first === '' && second === '') return { kind: 'full' };
  if (first === '') {
    const suffix = Number(second);
    if (suffix === 0 || size === 0) return { kind: 'unsatisfiable' };
    return {
      kind: 'partial',
      start: Math.max(0, size - suffix),
      end: size - 1,
    };
  }
  const start = Number(first);
  if (start >= size) return { kind: 'unsatisfiable' };
  const end = second === '' ? size - 1 : Math.min(Number(second), size - 1);
  if (end < start) return { kind: 'full' };
  return { kind: 'partial', start, end };
}
