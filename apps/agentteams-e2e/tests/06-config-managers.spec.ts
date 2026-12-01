/**
 * 三、重点①「配置保存后实际生效」· Managers 页（验收清单 C-G-01 ~ C-G-06）。
 * 原版依据：`sections/managers-section.tsx`、`sections/managers/**`；
 * 对照清单 `parity/C6-managers.md`。
 */
import type { Locator, Page } from 'playwright/test';

import { expect, openAs, test } from '../support/app';
import { mockRequests, mockState } from '../support/mock';

interface ManagerSpec {
  agents: string;
  config: Record<string, string>;
  env: Record<string, string>;
  mcpServers: Array<{ name: string; transport?: string; url: string }>;
  skills: string[];
  soul: string;
}

interface PeopleState {
  managers: Record<string, { model?: string; modelProvider?: string }>;
  managerSpecs: Record<string, ManagerSpec>;
}

async function defaultSpec(): Promise<ManagerSpec> {
  const people = await mockState<PeopleState>('people');
  const spec = people.managerSpecs.default;
  if (!spec) throw new Error('模拟后端里没有 default Manager 的配置');
  return spec;
}

/** 打开 default Manager 的详情抽屉。 */
async function openDefaultDrawer(page: Page): Promise<Locator> {
  await expect(
    page.getByRole('heading', { name: 'Managers', exact: true }),
  ).toBeVisible({ timeout: 90_000 });
  // 卡片按名称排序，default 在最前。
  await page.getByRole('button', { name: '详情', exact: true }).first().click();
  const drawer = page.getByTestId('manager-drawer');
  await expect(
    drawer.getByRole('heading', { name: 'default', exact: true }),
  ).toBeVisible();
  return drawer;
}

async function openManagers(page: Page): Promise<Locator> {
  await openAs(page, 'admin', '/console/resources/managers');
  return openDefaultDrawer(page);
}

async function reloadManagers(page: Page): Promise<Locator> {
  await page.reload();
  return openDefaultDrawer(page);
}

async function expectUpdateAccepted(expectedCount = 1): Promise<void> {
  const updated = await mockRequests({ route: 'managers.update' });
  expect(updated.map((entry) => entry.status)).toEqual(
    Array.from({ length: expectedCount }, () => 200),
  );
}

test.describe('配置保存后生效 · Manager', () => {
  test('C-G-01 基础配置：改心跳间隔与通知频道，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let drawer = await openManagers(page);
    const save = drawer.getByRole('button', { name: '保存配置', exact: true });
    // 没改动时不能保存。
    await expect(save).toBeDisabled();
    await drawer.getByRole('textbox', { name: '心跳间隔' }).fill('30m');
    await drawer.getByRole('textbox', { name: '通知频道' }).fill('ops-room');
    await expect(save).toBeEnabled();
    await save.click();
    // 原版这里不弹提示：保存并回读一致后按钮回到不可点，且不出现「未回读确认」。
    await expect(save).toBeDisabled();
    await expect(save).toHaveText('保存配置');
    await expect(drawer.getByText('配置未回读确认')).toHaveCount(0);

    drawer = await reloadManagers(page);
    await expect(drawer.getByRole('textbox', { name: '心跳间隔' })).toHaveValue(
      '30m',
    );
    await expect(drawer.getByRole('textbox', { name: '通知频道' })).toHaveValue(
      'ops-room',
    );
    await expect(
      drawer.getByRole('textbox', { name: 'Worker 空闲超时' }),
    ).toHaveValue('720m');

    await expectUpdateAccepted();
    const saved = await defaultSpec();
    expect(saved.config).toEqual({
      heartbeatInterval: '30m',
      workerIdleTimeout: '720m',
      notifyChannel: 'ops-room',
    });
    expect(pageErrors).toEqual([]);
  });

  test('C-G-02 环境变量：新增一项后保存，刷新后仍在，后端存下整表', async ({
    page,
    pageErrors,
  }) => {
    let drawer = await openManagers(page);
    await expect(drawer.getByRole('button', { name: 'Env' })).toContainText(
      '1 项',
    );
    await drawer.getByRole('button', { name: 'Env' }).click();
    const dialog = page.getByRole('dialog', { name: 'Env 配置 - default' });
    await dialog.getByRole('button', { name: '添加环境变量' }).click();
    await dialog.getByRole('textbox', { name: '变量名 2' }).fill('E2E_FLAG');
    await dialog.getByRole('textbox', { name: '变量值 2' }).fill('on');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByRole('button', { name: 'Env' })).toContainText(
      '2 项',
    );

    drawer = await reloadManagers(page);
    await expect(drawer.getByRole('button', { name: 'Env' })).toContainText(
      '2 项',
    );
    await drawer.getByRole('button', { name: 'Env' }).click();
    const reopened = page.getByRole('dialog', { name: 'Env 配置 - default' });
    await expect(
      reopened.getByRole('textbox', { name: '变量名 2' }),
    ).toHaveValue('E2E_FLAG');
    await expect(
      reopened.getByRole('textbox', { name: '变量值 2' }),
    ).toHaveValue('on');

    await expectUpdateAccepted();
    const saved = await defaultSpec();
    expect(saved.env).toEqual({ A: '1', E2E_FLAG: 'on' });
    expect(pageErrors).toEqual([]);
  });

  test('C-G-03 Skills：从技能中心目录加一项后保存，刷新后仍在，后端存下整表', async ({
    page,
    pageErrors,
  }) => {
    let drawer = await openManagers(page);
    await drawer.getByRole('button', { name: 'Skills' }).click();
    const dialog = page.getByRole('dialog', { name: 'Skills 配置 - default' });
    // 没改动时保存按钮明示「无改动」。
    await expect(
      dialog.getByRole('button', { name: '保存（无改动）' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: '+ web-search' }).click();
    await expect(
      dialog.getByRole('button', { name: '移除技能 web-search' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByRole('button', { name: 'Skills' })).toContainText(
      'web-search',
    );

    drawer = await reloadManagers(page);
    const card = drawer.getByRole('button', { name: 'Skills' });
    await expect(card).toContainText('team-dispatch');
    await expect(card).toContainText('web-search');

    await expectUpdateAccepted();
    const saved = await defaultSpec();
    expect(saved.skills).toEqual(['team-dispatch', 'web-search']);
    expect(pageErrors).toEqual([]);
  });

  test('C-G-04 MCP Servers：新增一行后保存，刷新后仍在，后端存下整表', async ({
    page,
    pageErrors,
  }) => {
    let drawer = await openManagers(page);
    await drawer.getByRole('button', { name: 'MCP Servers' }).click();
    const dialog = page.getByRole('dialog', {
      name: 'MCP Servers 配置 - default',
    });
    await dialog.getByRole('button', { name: '添加', exact: true }).click();
    await dialog.getByRole('textbox', { name: 'MCP name 2' }).fill('e2e-mcp');
    await dialog
      .getByRole('textbox', { name: 'MCP url 2' })
      .fill('http://mcp-e2e.internal/mcp');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      drawer.getByRole('button', { name: 'MCP Servers' }),
    ).toContainText('e2e-mcp');

    drawer = await reloadManagers(page);
    const card = drawer.getByRole('button', { name: 'MCP Servers' });
    await expect(card).toContainText('ctx7');
    await expect(card).toContainText('e2e-mcp');

    await expectUpdateAccepted();
    const saved = await defaultSpec();
    const servers = saved.mcpServers;
    expect(servers.map((server) => server.name)).toEqual(['ctx7', 'e2e-mcp']);
    expect(servers[0]).toMatchObject({ url: 'http://mcp', transport: 'http' });
    expect(servers[1]).toMatchObject({ url: 'http://mcp-e2e.internal/mcp' });
    expect(pageErrors).toEqual([]);
  });

  test('C-G-05 SOUL.md：改内容后二次确认保存，刷新后仍是新内容，后端存下', async ({
    page,
    pageErrors,
  }) => {
    const content = '你是验收用的 Manager。\n只做端到端验收。';
    let drawer = await openManagers(page);
    await drawer.getByRole('button', { name: 'SOUL.md' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑 SOUL.md' });
    const save = dialog.getByRole('button', { name: '保存', exact: true });
    await expect(save).toBeDisabled();
    await dialog.getByRole('textbox', { name: 'SOUL.md 内容' }).fill(content);
    await save.click();
    // 覆盖文档要二次确认。
    await expect(page.getByText('确认覆盖 SOUL.md？')).toBeVisible();
    // 确认前不应已经写入。
    expect(await mockRequests({ route: 'managers.update' })).toEqual([]);
    await page.getByRole('button', { name: '确认保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(drawer.getByRole('button', { name: 'SOUL.md' })).toContainText(
      `${content.length} 字符`,
    );

    drawer = await reloadManagers(page);
    await drawer.getByRole('button', { name: 'SOUL.md' }).click();
    await expect(
      page
        .getByRole('dialog', { name: '编辑 SOUL.md' })
        .getByRole('textbox', { name: 'SOUL.md 内容' }),
    ).toHaveValue(content);

    await expectUpdateAccepted();
    const saved = await defaultSpec();
    expect(saved.soul).toBe(content);
    expect(pageErrors).toEqual([]);
  });

  test('C-G-06 模型配置：换 Provider 与模型别名后保存，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let drawer = await openManagers(page);
    await expect(
      drawer.getByRole('button', { name: '模型配置' }),
    ).toContainText('qwen3-max · qwen');
    await drawer.getByRole('button', { name: '模型配置' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑模型 - default' });
    await dialog.getByRole('combobox', { name: 'Provider' }).click();
    await page.getByRole('option', { name: 'onboarding-manager' }).click();
    await dialog.getByRole('combobox', { name: '请求模型别名' }).click();
    await page.getByRole('option', { name: 'gpt-4o', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText('已保存', { exact: true })).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(
      drawer.getByRole('button', { name: '模型配置' }),
    ).toContainText('gpt-4o · onboarding-manager');

    drawer = await reloadManagers(page);
    await expect(
      drawer.getByRole('button', { name: '模型配置' }),
    ).toContainText('gpt-4o · onboarding-manager');

    await expectUpdateAccepted();
    const people = await mockState<PeopleState>('people');
    expect(people.managers.default).toMatchObject({
      model: 'gpt-4o',
      modelProvider: 'onboarding-manager',
    });
    expect(pageErrors).toEqual([]);
  });
});
