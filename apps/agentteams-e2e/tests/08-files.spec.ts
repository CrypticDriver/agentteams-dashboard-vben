/**
 * 五、重点④「文件上传下载」（验收清单 F-01 ~ F-05）。
 * 原版依据：`sections/files-section.tsx`、`sections/files/**`；
 * 对照清单 `parity/C2-files.md`（删除确认框的勾选语义与实际相反是原版行为，
 * 见该文「保留的原版行为」第 1 条）。
 */
import type { Page } from 'playwright/test';

import { readFile } from 'node:fs/promises';

import { expect, openAs, test } from '../support/app';
import {
  fileRowDownload,
  openDeleteDialog,
  storedFile,
  storedPaths,
  trashedPaths,
  uploadFixtures,
} from '../support/files';
import { fixtureBytes } from '../support/fixtures';
import { mockRequests } from '../support/mock';

const FILES_ROUTE = '/console/resources/files';

async function openAdminFiles(page: Page): Promise<void> {
  await openAs(page, 'admin', FILES_ROUTE);
  await expectAdminFilesLoaded(page);
}

async function expectAdminFilesLoaded(page: Page): Promise<void> {
  await expect(page.getByLabel('选择人员')).toBeVisible({ timeout: 90_000 });
  await expect(fileRowDownload(page, 'README.md')).toBeVisible();
}

async function downloadBytes(page: Page, name: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    fileRowDownload(page, name).click(),
  ]);
  expect(download.suggestedFilename()).toBe(name);
  return readFile(await download.path());
}

async function statuses(route: string): Promise<number[]> {
  const entries = await mockRequests({ route });
  return entries.map((entry) => entry.status);
}

test.describe('文件上传下载', () => {
  test('F-01 上传文本与二进制文件：列表出现、刷新后仍在，后端逐字节存下', async ({
    page,
    pageErrors,
  }) => {
    await openAdminFiles(page);
    await uploadFixtures(page, ['hello.txt', 'sample.bin']);

    await page.reload();
    await expectAdminFilesLoaded(page);
    await expect(fileRowDownload(page, 'hello.txt')).toBeVisible();
    await expect(fileRowDownload(page, 'sample.bin')).toBeVisible();

    for (const name of ['hello.txt', 'sample.bin']) {
      const stored = await storedFile('admin', name);
      const expected = await fixtureBytes(name);
      expect(stored?.equals(expected), `${name} 后端内容与上传一致`).toBe(true);
    }
    // 原有文件不受影响。
    expect(await storedPaths('admin')).toContain('README.md');
    expect(pageErrors).toEqual([]);
  });

  test('F-02 下载：刚上传的文件与原有文件下载回来逐字节一致', async ({
    page,
    pageErrors,
  }) => {
    await openAdminFiles(page);
    await uploadFixtures(page, ['hello.txt', 'sample.bin']);

    for (const name of ['hello.txt', 'sample.bin']) {
      const downloaded = await downloadBytes(page, name);
      const expected = await fixtureBytes(name);
      expect(downloaded.equals(expected), `${name} 下载内容与上传一致`).toBe(
        true,
      );
    }
    // 种子文件：下载内容等于后端存的内容。
    const seed = await downloadBytes(page, 'README.md');
    const stored = await storedFile('admin', 'README.md');
    expect(stored && seed.equals(stored)).toBe(true);
    expect(pageErrors).toEqual([]);
  });

  test('F-03 删除（确认框保持默认勾选）：文件从列表消失，刷新后仍不在，后端文件区与回收站都没有', async ({
    page,
    pageErrors,
  }) => {
    await openAdminFiles(page);
    await uploadFixtures(page, ['hello.txt']);

    const dialog = await openDeleteDialog(page, 'hello.txt');
    await expect(dialog.getByRole('checkbox')).toBeChecked();
    // 确认前不应已经删除。
    expect(await statuses('humans.files.delete')).toEqual([]);
    await dialog.getByRole('button', { name: '删除', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(fileRowDownload(page, 'hello.txt')).toHaveCount(0);
    // 原版行为：默认勾选时删除后立刻清出回收站。
    await expect.poll(() => statuses('humans.trash.purge')).toEqual([204]);

    await page.reload();
    await expectAdminFilesLoaded(page);
    await expect(fileRowDownload(page, 'hello.txt')).toHaveCount(0);

    expect(await statuses('humans.files.delete')).toEqual([200]);
    expect(await storedPaths('admin')).not.toContain('hello.txt');
    expect(await trashedPaths('admin')).not.toContain('hello.txt');
    expect(await storedPaths('admin')).toContain('README.md');
    expect(pageErrors).toEqual([]);
  });

  test('F-04 删除（取消勾选）后撤销：文件先进回收站，点「撤销」后回到列表与后端文件区', async ({
    page,
    pageErrors,
  }) => {
    await openAdminFiles(page);
    await uploadFixtures(page, ['hello.txt']);

    const dialog = await openDeleteDialog(page, 'hello.txt');
    await dialog.getByRole('checkbox').uncheck();
    await expect(dialog.getByText('将立即彻底删除，不可恢复。')).toBeVisible();
    await dialog.getByRole('button', { name: '删除', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(fileRowDownload(page, 'hello.txt')).toHaveCount(0);
    await expect(page.getByText('已移入回收站')).toBeVisible();

    // 原版行为：取消勾选时文件留在回收站，不清除。
    expect(await storedPaths('admin')).not.toContain('hello.txt');
    expect(await trashedPaths('admin')).toContain('hello.txt');
    expect(await statuses('humans.trash.purge')).toEqual([]);

    await page.getByRole('button', { name: '撤销', exact: true }).click();
    await expect(fileRowDownload(page, 'hello.txt')).toBeVisible();

    await page.reload();
    await expectAdminFilesLoaded(page);
    await expect(fileRowDownload(page, 'hello.txt')).toBeVisible();
    const restored = await storedFile('admin', 'hello.txt');
    expect(restored?.equals(await fixtureBytes('hello.txt'))).toBe(true);
    expect(await trashedPaths('admin')).not.toContain('hello.txt');
    expect(pageErrors).toEqual([]);
  });

  test('F-05 团队成员（operator）：只能进自己的文件区，上传、下载在自己的文件区内可用', async ({
    page,
    pageErrors,
  }) => {
    await openAs(page, 'operator', FILES_ROUTE);
    await expect(page.getByText('当前用户：operator')).toBeVisible({
      timeout: 90_000,
    });
    // 非管理员没有人员选择器。
    await expect(page.getByLabel('选择人员')).toHaveCount(0);
    const adminBefore = await storedPaths('admin');

    await uploadFixtures(page, ['sample.bin']);
    const downloaded = await downloadBytes(page, 'sample.bin');
    expect(downloaded.equals(await fixtureBytes('sample.bin'))).toBe(true);

    await page.reload();
    await expect(fileRowDownload(page, 'sample.bin')).toBeVisible({
      timeout: 90_000,
    });
    const stored = await storedFile('operator', 'sample.bin');
    expect(stored?.equals(await fixtureBytes('sample.bin'))).toBe(true);
    // 没有碰到别人的文件区。
    expect(await storedPaths('admin')).toEqual(adminBefore);
    const touched = await mockRequests({});
    const foreign = touched.filter(
      (entry) =>
        entry.path.startsWith('/api/agentteams/humans/') &&
        !entry.path.startsWith('/api/agentteams/humans/operator/'),
    );
    expect(foreign.map((entry) => `${entry.method} ${entry.path}`)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
