import type { Page } from 'playwright/test';

import { Buffer } from 'node:buffer';

import { expect } from './app';
import { fixturePath } from './fixtures';
import { mockState } from './mock';

export interface TrashEntry {
  id: string;
  path: string;
}

interface FileArea {
  objects: Record<string, { content: string; size: number }>;
  quotaBytes?: null | number;
  trash: TrashEntry[];
}

/** 模拟后端里某个人的文件区（没有就当空的）。 */
export async function fileArea(human: string): Promise<FileArea> {
  const people = await mockState<{ fileAreas: Record<string, FileArea> }>(
    'people',
  );
  return people.fileAreas[human] ?? { objects: {}, trash: [] };
}

/** 模拟后端里某个文件实际存下的字节；不存在返回 undefined。 */
export async function storedFile(
  human: string,
  path: string,
): Promise<Buffer | undefined> {
  const area = await fileArea(human);
  const stored = area.objects[path];
  return stored ? Buffer.from(stored.content, 'base64') : undefined;
}

export async function storedPaths(human: string): Promise<string[]> {
  const area = await fileArea(human);
  return Object.keys(area.objects);
}

export async function trashedPaths(human: string): Promise<string[]> {
  const area = await fileArea(human);
  return area.trash.map((entry) => entry.path);
}

/** 列表里某个文件的「下载」按钮——用它判断文件行在不在。 */
export function fileRowDownload(page: Page, name: string) {
  return page.getByRole('button', { name: `下载 ${name}`, exact: true });
}

/** 通过「上传文件」背后的文件选择框上传 fixtures 里的文件，等队列全部完成。 */
export async function uploadFixtures(
  page: Page,
  names: string[],
): Promise<void> {
  await page
    .getByTestId('files-upload-input')
    .setInputFiles(names.map((name) => fixturePath(name)));
  await expect(page.getByTestId('upload-queue')).toContainText(
    new RegExp(String.raw`上传队列\s*${names.length}\s*/\s*${names.length}`),
  );
  for (const name of names) {
    await expect(fileRowDownload(page, name)).toBeVisible();
  }
}

/** 行菜单 → 删除，停在「删除文件」确认框。 */
export async function openDeleteDialog(page: Page, name: string) {
  await page
    .getByRole('button', { name: `更多操作 ${name}`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '删除文件' });
  await expect(dialog).toBeVisible();
  return dialog;
}
