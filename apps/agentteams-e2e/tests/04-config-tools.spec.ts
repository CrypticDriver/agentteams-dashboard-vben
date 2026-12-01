/**
 * 三、重点①「配置保存后实际生效」· 工具 / MCP 页（验收清单 C-T-01 ~ C-T-04）。
 * 原版依据：`sections/mcps/mcp-servers-section.tsx`、`mcp-server-dialog.tsx`；
 * 对照清单 `parity/C1-assets.md`。
 */
import type { Page } from 'playwright/test';

import { expect, openAs, test } from '../support/app';
import {
  MAIN_BUCKET,
  mockRequests,
  mockStoredJson,
  mockStoredKeys,
  mockWriteRequests,
} from '../support/mock';

async function openTools(page: Page): Promise<void> {
  await openAs(page, 'admin', '/console/resources/tools');
  await expect(mcpCard(page, 'github-mcp')).toBeVisible({ timeout: 90_000 });
}

async function reloadTools(page: Page): Promise<void> {
  await page.reload();
  await expect(mcpCard(page, 'filesystem-sse')).toBeVisible({
    timeout: 90_000,
  });
}

/** 一张 MCP 卡片：同时含有该名称与「编辑」按钮的最内层容器。 */
function mcpCard(page: Page, name: string) {
  return page
    .locator('div')
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByTitle('编辑', { exact: true }) })
    .last();
}

test.describe('配置保存后生效 · 工具（MCP）', () => {
  test('C-T-01 登记 MCP 地址：列表出现，刷新后仍在，后端存下全部字段', async ({
    page,
    pageErrors,
  }) => {
    await openTools(page);
    await page
      .getByRole('button', { name: '登记 MCP 地址', exact: true })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: /添加 MCP 服务器/ });
    await dialog.getByPlaceholder('my-mcp-server').fill('e2e-mcp');
    await dialog
      .getByPlaceholder('https://example.com/mcp')
      .fill('https://mcp.example.com/e2e');
    await dialog.getByRole('combobox', { name: /传输方式/ }).click();
    await page.getByRole('option', { name: 'Streamable HTTP (推荐)' }).click();
    await dialog.getByRole('spinbutton', { name: '超时 (ms)' }).fill('8000');
    await dialog.getByPlaceholder('MCP 服务器用途描述...').fill('验收用 MCP');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();

    const card = mcpCard(page, 'e2e-mcp');
    await expect(card).toContainText('https://mcp.example.com/e2e');
    await expect(card).toContainText('streaminghttp');
    await expect(card).toContainText('验收用 MCP');

    await reloadTools(page);
    await expect(mcpCard(page, 'e2e-mcp')).toContainText(
      'https://mcp.example.com/e2e',
    );

    const created = await mockRequests({ route: 'mcp.servers.create' });
    expect(created.length).toBe(1);
    expect(created[0]?.status).toBe(201);
    expect(
      await mockStoredJson(MAIN_BUCKET, 'mcp-servers/e2e-mcp.json'),
    ).toMatchObject({
      name: 'e2e-mcp',
      url: 'https://mcp.example.com/e2e',
      transport: 'streaminghttp',
      timeout: 8000,
      description: '验收用 MCP',
    });
    expect(pageErrors).toEqual([]);
  });

  test('C-T-02 编辑 MCP：改地址与描述后保存，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    await openTools(page);
    await mcpCard(page, 'github-mcp')
      .getByTitle('编辑', { exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: /编辑 MCP 服务器/ });
    // 编辑时名称不可改。
    const nameInput = dialog.getByRole('textbox', { name: '服务器名称' });
    await expect(nameInput).toBeDisabled();
    await expect(nameInput).toHaveValue('github-mcp');
    await dialog
      .getByPlaceholder('https://example.com/mcp')
      .fill('https://mcp.example.com/github-v2');
    await dialog.getByPlaceholder('MCP 服务器用途描述...').fill('改过的描述');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();

    const card = mcpCard(page, 'github-mcp');
    await expect(card).toContainText('https://mcp.example.com/github-v2');
    await expect(card).toContainText('改过的描述');

    await reloadTools(page);
    await expect(mcpCard(page, 'github-mcp')).toContainText(
      'https://mcp.example.com/github-v2',
    );
    await expect(mcpCard(page, 'github-mcp')).toContainText('改过的描述');

    const updated = await mockRequests({ route: 'mcp.servers.update' });
    expect(updated.map((entry) => entry.status)).toEqual([200]);
    expect(
      await mockStoredJson(MAIN_BUCKET, 'mcp-servers/github-mcp.json'),
    ).toMatchObject({
      name: 'github-mcp',
      url: 'https://mcp.example.com/github-v2',
      description: '改过的描述',
      // 没改的字段保持原值。
      transport: 'streaminghttp',
    });
    expect(pageErrors).toEqual([]);
  });

  test('C-T-03 删除 MCP：确认后消失，刷新后不回来，后端已删', async ({
    page,
    pageErrors,
  }) => {
    await openTools(page);
    await mcpCard(page, 'flaky-search')
      .getByTitle('删除', { exact: true })
      .click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(confirm).toContainText('确认删除');
    await confirm.getByRole('button', { name: '删除', exact: true }).click();
    await expect(confirm).toBeHidden();

    await expect(page.getByText('flaky-search', { exact: true })).toHaveCount(
      0,
    );

    await reloadTools(page);
    await expect(page.getByText('flaky-search', { exact: true })).toHaveCount(
      0,
    );
    await expect(mcpCard(page, 'github-mcp')).toBeVisible();

    const deleted = await mockRequests({ route: 'mcp.servers.delete' });
    expect(deleted.map((entry) => entry.status)).toEqual([200]);
    const keys = await mockStoredKeys(MAIN_BUCKET);
    expect(keys).not.toContain('mcp-servers/flaky-search.json');
    expect(keys).toContain('mcp-servers/github-mcp.json');
    expect(pageErrors).toEqual([]);
  });

  test('C-T-04 表单校验：名称为空或地址非法时不保存、不发写请求', async ({
    page,
  }) => {
    await openTools(page);
    await page
      .getByRole('button', { name: '登记 MCP 地址', exact: true })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name: /添加 MCP 服务器/ });
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog.getByText('请输入服务器名称')).toBeVisible();
    await expect(dialog.getByText('请输入服务端点 URL')).toBeVisible();

    await dialog.getByPlaceholder('my-mcp-server').fill('bad name!');
    await dialog.getByPlaceholder('https://example.com/mcp').fill('ftp://nope');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(
      dialog.getByText('仅允许字母、数字、点、下划线、连字符'),
    ).toBeVisible();
    await expect(dialog.getByText('须为有效的 HTTP(S) 地址')).toBeVisible();
    await expect(dialog).toBeVisible();

    expect(await mockWriteRequests('/api/agentteams/mcps')).toEqual([]);
  });
});
