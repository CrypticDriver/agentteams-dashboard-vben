/**
 * 三、重点①「配置保存后实际生效」· 模型页（验收清单 C-M-01 ~ C-M-05）。
 * 每条：改 → 保存 → 界面更新 → 刷新页面后仍在 → 后端确实收到并存下。
 * 原版依据：`sections/models-section.tsx` 及 `sections/models/**`；对照清单
 * `parity/C1-assets.md`。
 */
import type { Page } from 'playwright/test';

import { expect, openAs, test } from '../support/app';
import { mockRequests, mockState } from '../support/mock';

interface HigressState {
  providers: Array<{
    name: string;
    protocol: string;
    tokens: string[];
    type: string;
  }>;
  routes: Array<{
    authConfig: { allowedConsumers: string[]; enabled: boolean };
    name: string;
  }>;
}

interface ModelsState {
  gateway: { consumers: Array<{ name: string; status: string }> };
}

async function openModels(page: Page): Promise<void> {
  await openAs(page, 'admin', '/console/resources/models');
  await expect(
    page.getByRole('heading', { name: '模型管理', exact: true }),
  ).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('共 1 个提供商')).toBeVisible();
}

async function reloadModels(page: Page): Promise<void> {
  await page.reload();
  await expect(
    page.getByRole('heading', { name: '模型管理', exact: true }),
  ).toBeVisible({ timeout: 90_000 });
}

/** 提供商表里的一行（行文字以「名称 类型」开头）。 */
function providerRow(page: Page, name: string, typeLabel: string) {
  return page.getByRole('row', {
    name: new RegExp(`^${name} ${typeLabel} `),
  });
}

test.describe('配置保存后生效 · 模型', () => {
  test('C-M-01 新建提供商：列表出现，刷新后仍在，后端存下名称/类型/Token', async ({
    page,
    pageErrors,
  }) => {
    await openModels(page);
    await page.getByRole('button', { name: '添加提供商', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /创建提供商/ });
    await dialog.getByPlaceholder('例如 my-provider').fill('e2e-deepseek');
    await dialog
      .getByRole('combobox')
      .first()
      .selectOption({ label: 'DeepSeek' });
    await dialog.getByPlaceholder('sk-... 或 ark-...').fill('sk-e2e-token-1');
    await dialog
      .getByRole('button', { name: '创建提供商', exact: true })
      .click();
    await expect(dialog).toBeHidden();

    const row = providerRow(page, 'e2e-deepseek', 'DeepSeek');
    await expect(row).toBeVisible();
    await expect(row).toContainText('1 个');
    await expect(page.getByText('共 2 个提供商')).toBeVisible();

    await reloadModels(page);
    await expect(providerRow(page, 'e2e-deepseek', 'DeepSeek')).toBeVisible();
    await expect(page.getByText('共 2 个提供商')).toBeVisible();

    const created = await mockRequests({
      route: 'higress.ai-providers.create',
    });
    expect(created.map((entry) => entry.status)).toEqual([201]);
    const higress = await mockState<HigressState>('higress');
    const stored = higress.providers.find(
      (provider) => provider.name === 'e2e-deepseek',
    );
    expect(stored).toMatchObject({
      name: 'e2e-deepseek',
      type: 'deepseek',
      protocol: 'openai/v1',
      tokens: ['sk-e2e-token-1'],
    });
    expect(pageErrors).toEqual([]);
  });

  test('C-M-02 编辑提供商：改协议后保存，刷新后仍是新协议，原有 Token 保留', async ({
    page,
    pageErrors,
  }) => {
    await openModels(page);
    const before = await mockState<HigressState>('higress');
    const seedTokens = before.providers.find(
      (provider) => provider.name === 'onboarding-manager',
    )?.tokens;
    expect(seedTokens?.length).toBe(1);

    await page
      .getByRole('button', { name: '编辑 onboarding-manager', exact: true })
      .first()
      .click();
    const dialog = page.getByRole('dialog', {
      name: /编辑提供商 - onboarding-manager/,
    });
    // 编辑时名称不可改。
    await expect(dialog.getByPlaceholder('例如 my-provider')).toBeDisabled();
    await dialog.getByRole('combobox').nth(1).selectOption('original');
    await dialog.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(dialog).toBeHidden();

    const row = providerRow(page, 'onboarding-manager', 'OpenAI');
    await expect(
      row.getByRole('cell', { name: 'original', exact: true }),
    ).toBeVisible();

    await reloadModels(page);
    await expect(
      providerRow(page, 'onboarding-manager', 'OpenAI').getByRole('cell', {
        name: 'original',
        exact: true,
      }),
    ).toBeVisible();
    // 重新打开编辑框，回填的也是新值。
    await page
      .getByRole('button', { name: '编辑 onboarding-manager', exact: true })
      .first()
      .click();
    await expect(
      page
        .getByRole('dialog', { name: /编辑提供商 - onboarding-manager/ })
        .getByRole('combobox')
        .nth(1),
    ).toHaveValue('original');

    const updated = await mockRequests({
      route: 'higress.ai-providers.update',
    });
    expect(updated.map((entry) => entry.status)).toEqual([200]);
    const higress = await mockState<HigressState>('higress');
    const stored = higress.providers.find(
      (provider) => provider.name === 'onboarding-manager',
    );
    expect(stored?.protocol).toBe('original');
    // 「新增 Token」留空 = 保留原有 Token。
    expect(stored?.tokens).toEqual(seedTokens);
    expect(pageErrors).toEqual([]);
  });

  test('C-M-03 编辑路由：改授权 Consumer 后保存，刷新后仍在，后端存下', async ({
    page,
    pageErrors,
  }) => {
    await openModels(page);
    const routeRow = page.getByRole('row', {
      name: /^onboarding-manager \/v1 /,
    });
    await expect(routeRow).toContainText('已启用');
    await routeRow
      .getByRole('button', { name: '编辑 onboarding-manager', exact: true })
      .click();
    const dialog = page.getByRole('dialog', {
      name: '编辑路由 - onboarding-manager',
    });
    const consumers = dialog.getByRole('textbox', {
      name: '授权 Consumer（逗号分隔）',
    });
    await expect(consumers).toHaveValue('manager');
    await consumers.fill('manager, worker-coder');
    await dialog.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect(routeRow).toContainText('worker-coder');

    await reloadModels(page);
    const rowAfter = page.getByRole('row', {
      name: /^onboarding-manager \/v1 /,
    });
    await expect(rowAfter).toContainText('manager');
    await expect(rowAfter).toContainText('worker-coder');

    const updated = await mockRequests({ route: 'higress.ai-routes.update' });
    expect(updated.map((entry) => entry.status)).toEqual([200]);
    const higress = await mockState<HigressState>('higress');
    const stored = higress.routes.find(
      (route) => route.name === 'onboarding-manager',
    );
    expect(stored?.authConfig.enabled).toBe(true);
    expect(stored?.authConfig.allowedConsumers).toEqual([
      'manager',
      'worker-coder',
    ]);
    expect(pageErrors).toEqual([]);
  });

  test('C-M-04 删除提供商：确认后从列表消失，刷新后不回来，后端已删', async ({
    page,
    pageErrors,
  }) => {
    await openModels(page);
    await page
      .getByRole('button', { name: '删除 onboarding-manager', exact: true })
      .first()
      .click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(confirm).toContainText('确认删除提供商');
    await confirm.getByRole('button', { name: '删除', exact: true }).click();
    await expect(confirm).toBeHidden();

    await expect(providerRow(page, 'onboarding-manager', 'OpenAI')).toHaveCount(
      0,
    );
    await expect(page.getByText('共 0 个提供商')).toBeVisible();

    await reloadModels(page);
    await expect(page.getByText('共 0 个提供商')).toBeVisible();
    await expect(providerRow(page, 'onboarding-manager', 'OpenAI')).toHaveCount(
      0,
    );

    const deleted = await mockRequests({
      route: 'higress.ai-providers.delete',
    });
    expect(deleted.map((entry) => entry.status)).toEqual([200]);
    const higress = await mockState<HigressState>('higress');
    expect(higress.providers).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('C-M-05 新建 Consumer：创建后自动绑定，刷新后仍在，后端存下', async ({
    page,
    pageErrors,
  }) => {
    await openModels(page);
    await page
      .getByRole('button', { name: '添加 Consumer', exact: true })
      .click();
    await page.getByPlaceholder('consumer-name').fill('e2e-consumer');
    // 顶栏还有一个同名的「创建」下拉菜单按钮，这里要的是表单里的提交按钮。
    await page
      .getByRole('button', { name: '创建', exact: true })
      .and(page.locator('button:not([aria-haspopup])'))
      .click();

    const row = page.getByRole('row', { name: /^e2e-consumer / });
    await expect(row).toBeVisible();
    await expect(row).toContainText('bound');

    await reloadModels(page);
    await expect(
      page.getByRole('row', { name: /^e2e-consumer / }),
    ).toContainText('bound');

    const created = await mockRequests({ route: 'gateway.consumers.create' });
    expect(created.length).toBe(1);
    expect(created[0]?.status).toBe(201);
    const bound = await mockRequests({ route: 'gateway.consumers.bind' });
    expect(bound.length).toBe(1);
    expect(bound[0]?.path).toContain('/consumers/e2e-consumer/bind');
    const models = await mockState<ModelsState>('models');
    expect(
      models.gateway.consumers.find((item) => item.name === 'e2e-consumer'),
    ).toMatchObject({ name: 'e2e-consumer', status: 'bound' });
    expect(pageErrors).toEqual([]);
  });
});
