/**
 * 四、重点②「只读权限」（验收清单 RO-01 ~ RO-13）。
 *
 * 原版对各页的门控方式不同，这里按原版逐页断言：
 * - 模型页、Managers、用户、文件（观察者）：入口直接不给（`agent-teams-dashboard.tsx`
 *   的 `minLevel` 回落、`models-section.tsx` 的降级视图）；
 * - 工具（MCP）页、技能页：原版前端**没有**按级别隐藏按钮，靠服务端 403 拒绝
 *   （`parity/C1-assets.md`「权限门控」）；这里断言拒绝后后端数据一字未变；
 * - 文件页：配额、回收站彻底删除只有管理员可用（`parity/C2-files.md`）；
 * - 审计、循环：按级别显示不同内容 / 禁用发布。
 */
import type { Locator, Page } from 'playwright/test';

import type { Account } from '../support/app';

import { expect, openAs, test } from '../support/app';
import {
  fileRowDownload,
  openDeleteDialog,
  storedFile,
  storedPaths,
  trashedPaths,
  uploadFixtures,
} from '../support/files';
import { fixtureBytes, fixturePath } from '../support/fixtures';
import {
  MAIN_BUCKET,
  mockBucketSnapshot,
  mockRequests,
  mockState,
  mockWriteRequests,
  SKILLS_BUCKET,
} from '../support/mock';

const RESTRICTED: Account[] = ['operator', 'viewer'];
const LEVEL: Record<Account, number> = { admin: 3, operator: 2, viewer: 1 };

async function statuses(route: string): Promise<number[]> {
  const entries = await mockRequests({ route });
  return entries.map((entry) => entry.status);
}

async function writeSummary(): Promise<string[]> {
  const writes = await mockWriteRequests();
  return writes.map((entry) => `${entry.method} ${entry.path}`);
}

/** 页面主体（外壳里有两层 main，取最里面那层）。 */
function pageBody(page: Page): Locator {
  return page.getByRole('main').last();
}

/** 一张 MCP 卡片：同时含有该名称与「编辑」按钮的最内层容器。 */
function mcpCard(page: Page, name: string): Locator {
  return page
    .locator('div')
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByTitle('编辑', { exact: true }) })
    .last();
}

function skillRow(page: Page, name: string): Locator {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) });
}

for (const account of RESTRICTED) {
  test.describe(`只读权限 · ${account}`, () => {
    test(`RO-01 ${account} 模型页：只有只读降级视图，没有任何新增/编辑/删除入口，后端模型配置不变`, async ({
      page,
      pageErrors,
    }) => {
      const before = await mockState('higress');
      await openAs(page, account, '/console/resources/models');
      await expect(
        page.getByRole('heading', { name: 'Higress Console 管理' }),
      ).toBeVisible({ timeout: 90_000 });
      await expect(
        page.getByText('模型网关管理需要 L1 管理员权限。'),
      ).toBeVisible();
      // 只读路由目录能看。
      await expect(
        pageBody(page).getByRole('row', { name: /^onboarding-manager/ }),
      ).toBeVisible();
      // 页面主体里一个按钮、输入框都没有。
      await expect(pageBody(page).getByRole('button')).toHaveCount(0);
      await expect(pageBody(page).getByRole('textbox')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: '模型管理' })).toHaveCount(
        0,
      );

      expect(await writeSummary()).toEqual([]);
      expect(await mockState('higress')).toEqual(before);
      expect(pageErrors).toEqual([]);
    });

    test(`RO-02 ${account} 工具（MCP）页：登记被服务端拒绝，弹窗留在原处，列表与后端都没有新增`, async ({
      page,
    }) => {
      const before = await mockBucketSnapshot(MAIN_BUCKET);
      await openAs(page, account, '/console/resources/tools');
      await expect(mcpCard(page, 'github-mcp')).toBeVisible({
        timeout: 90_000,
      });
      await page
        .getByRole('button', { name: '登记 MCP 地址', exact: true })
        .first()
        .click();
      const dialog = page.getByRole('dialog', { name: /添加 MCP 服务器/ });
      await dialog.getByPlaceholder('my-mcp-server').fill('ro-mcp');
      await dialog
        .getByPlaceholder('https://example.com/mcp')
        .fill('https://mcp.example.com/ro');
      await dialog.getByRole('button', { name: '保存', exact: true }).click();
      await expect.poll(() => statuses('mcp.servers.create')).toEqual([403]);
      // 原版行为：被拒后没有提示，弹窗不关。
      await expect(dialog).toBeVisible();

      await page.reload();
      await expect(mcpCard(page, 'github-mcp')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.getByText('ro-mcp', { exact: true })).toHaveCount(0);
      expect(await mockBucketSnapshot(MAIN_BUCKET)).toEqual(before);
    });

    test(`RO-03 ${account} 工具（MCP）页：编辑与删除被服务端拒绝，卡片与后端都保持原样`, async ({
      page,
    }) => {
      const before = await mockBucketSnapshot(MAIN_BUCKET);
      await openAs(page, account, '/console/resources/tools');
      const card = mcpCard(page, 'flaky-search');
      await expect(card).toBeVisible({ timeout: 90_000 });
      const originalText = await card.innerText();

      await card.getByTitle('编辑', { exact: true }).click();
      const dialog = page.getByRole('dialog', { name: /编辑 MCP 服务器/ });
      await dialog
        .getByPlaceholder('MCP 服务器用途描述...')
        .fill('只读账号试图改描述');
      await dialog.getByRole('button', { name: '保存', exact: true }).click();
      await expect.poll(() => statuses('mcp.servers.update')).toEqual([403]);
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).toBeHidden();

      await card.getByTitle('删除', { exact: true }).click();
      const confirm = page
        .getByRole('alertdialog')
        .or(page.getByRole('dialog'));
      await expect(confirm).toContainText('确认删除');
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect.poll(() => statuses('mcp.servers.delete')).toEqual([403]);
      await expect(confirm).toBeHidden();

      await page.reload();
      await expect(mcpCard(page, 'flaky-search')).toBeVisible({
        timeout: 90_000,
      });
      expect(await mcpCard(page, 'flaky-search').innerText()).toBe(
        originalText,
      );
      expect(await mockBucketSnapshot(MAIN_BUCKET)).toEqual(before);
    });

    test(`RO-04 ${account} 技能页：上传技能包被服务端拒绝，弹窗内报错，列表与后端都没有新增`, async ({
      page,
    }) => {
      const before = await mockBucketSnapshot(SKILLS_BUCKET);
      await openAs(page, account, '/console/resources/skills');
      await expect(skillRow(page, 'web-search')).toBeVisible({
        timeout: 90_000,
      });
      await page.getByRole('button', { name: '上传技能', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '上传技能包' });
      await dialog
        .locator('input[type="file"]')
        .setInputFiles(fixturePath('e2e-skill.zip'));
      await dialog.getByRole('button', { name: '解析预览' }).click();
      await expect(
        dialog.getByText('e2e-skill', { exact: true }),
      ).toBeVisible();
      await dialog.getByRole('button', { name: '上传', exact: true }).click();
      await expect(dialog.getByText(/上传技能失败: 403/)).toBeVisible();
      await expect(dialog).toBeVisible();
      expect(await statuses('skills.upload')).toEqual([403]);

      await page.reload();
      await expect(skillRow(page, 'web-search')).toBeVisible({
        timeout: 90_000,
      });
      await expect(skillRow(page, 'e2e-skill')).toHaveCount(0);
      expect(await mockBucketSnapshot(SKILLS_BUCKET)).toEqual(before);
    });

    test(`RO-05 ${account} 技能页：编辑、删除、Nacos 配置保存都被服务端拒绝，列表与后端保持原样`, async ({
      page,
    }) => {
      const skillsBefore = await mockBucketSnapshot(SKILLS_BUCKET);
      const mainBefore = await mockBucketSnapshot(MAIN_BUCKET);
      await openAs(page, account, '/console/resources/skills');
      const row = skillRow(page, 'deploy-checklist');
      await expect(row).toBeVisible({ timeout: 90_000 });

      // 编辑：弹窗留着并显示服务端的拒绝原因。
      await row.getByRole('button').nth(2).click();
      const edit = page.getByRole('dialog', { name: '编辑技能' });
      await edit.getByPlaceholder('输入技能描述...').fill('只读账号试图改描述');
      await edit.getByRole('button', { name: '保存', exact: true }).click();
      await expect(edit.getByText(/403/)).toBeVisible();
      await expect(
        edit.getByText(`权限等级 ${LEVEL[account]} 不允许`),
      ).toBeVisible();
      expect(await statuses('skills.update')).toEqual([403]);
      await edit.getByRole('button', { name: '取消', exact: true }).click();
      await expect(edit).toBeHidden();
      await expect(row).toContainText('上线前检查清单');

      // 删除：确认框照常关闭，但行还在。
      await row.getByRole('button').nth(3).click();
      const confirm = page.getByRole('alertdialog', { name: '确认删除' });
      await confirm.getByRole('button', { name: '删除', exact: true }).click();
      await expect.poll(() => statuses('skills.delete')).toEqual([403]);
      await expect(confirm).toBeHidden();
      await expect(row).toBeVisible();

      // Nacos 配置：保存被拒，弹窗内报错。
      await page
        .getByRole('button', { name: '配置 Nacos', exact: true })
        .click();
      const nacos = page.getByRole('dialog', { name: 'Nacos 注册中心配置' });
      await nacos.getByPlaceholder('例如：公司 Nacos').fill('ro-nacos');
      await nacos.getByRole('button', { name: '保存', exact: true }).click();
      await expect
        .poll(() => statuses('skills.nacos.config.update'))
        .toEqual([403]);
      await expect(nacos.getByText(/403/)).toBeVisible();

      await page.reload();
      await expect(skillRow(page, 'deploy-checklist')).toContainText(
        '上线前检查清单',
      );
      expect(await mockBucketSnapshot(SKILLS_BUCKET)).toEqual(skillsBefore);
      expect(await mockBucketSnapshot(MAIN_BUCKET)).toEqual(mainBefore);
    });

    test(`RO-06 ${account} Managers 与用户管理：直接输地址也进不去，不读取也不改动这两类数据`, async ({
      page,
      pageErrors,
    }) => {
      const before = await mockState<{
        managers: unknown;
        managerSpecs: unknown;
      }>('people');
      await openAs(page, account, '/console/resources/managers');
      await expect(page.getByRole('complementary')).toBeVisible({
        timeout: 90_000,
      });
      await expect(
        page.getByRole('heading', { name: 'Managers', exact: true }),
      ).toHaveCount(0);
      await expect(page.getByTestId('manager-drawer')).toHaveCount(0);
      await page.goto('/agentteams/console/resources/humans');
      await expect(page.getByRole('complementary')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.getByRole('button', { name: '创建用户' })).toHaveCount(
        0,
      );
      // 给页面留出把请求发出去的时间，再查请求记录。
      await page.waitForLoadState('networkidle');

      const all = await mockRequests({});
      const touched = all.filter(
        (entry) =>
          entry.route.startsWith('managers.') || entry.route === 'humans.list',
      );
      expect(touched.map((entry) => `${entry.method} ${entry.path}`)).toEqual(
        [],
      );
      expect(await writeSummary()).toEqual([]);
      const after = await mockState<{
        managers: unknown;
        managerSpecs: unknown;
      }>('people');
      expect(after.managers).toEqual(before.managers);
      expect(after.managerSpecs).toEqual(before.managerSpecs);
      expect(pageErrors).toEqual([]);
    });

    test(`RO-07 ${account} 循环页：能编排，但「发布」不可点并提示仅管理员`, async ({
      page,
      pageErrors,
    }) => {
      await openAs(page, account, '/workbench/loop');
      await expect(page.getByRole('heading', { name: '循环' })).toBeVisible({
        timeout: 90_000,
      });
      await page.getByRole('button', { name: /^文档润色/ }).click();
      const publish = page.getByRole('button', { name: '发布', exact: true });
      await expect(publish).toBeVisible();
      await expect(publish).toBeDisabled();
      await expect(publish).toHaveAttribute(
        'title',
        '发布/回滚仅管理员（§7.2）',
      );
      expect(await writeSummary()).toEqual([]);
      expect(pageErrors).toEqual([]);
    });
  });
}

test.describe('只读权限 · 文件', () => {
  test('RO-08 viewer 文件页：直接输地址也进不去，不请求任何人的文件区', async ({
    page,
    pageErrors,
  }) => {
    await openAs(page, 'viewer', '/console/resources/files');
    await expect(page.getByRole('complementary')).toBeVisible({
      timeout: 90_000,
    });
    await expect(page.getByTestId('files-upload-input')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: '上传文件', exact: true }),
    ).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    const all = await mockRequests({});
    const touched = all.filter((entry) => entry.route.startsWith('humans.'));
    expect(touched.map((entry) => `${entry.method} ${entry.path}`)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('RO-09 operator 文件页：配额只能看不能改', async ({
    page,
    pageErrors,
  }) => {
    await openAs(page, 'operator', '/console/resources/files');
    await expect(page.getByText('当前用户：operator')).toBeVisible({
      timeout: 90_000,
    });
    await expect(page.getByText('只读提示')).toBeVisible();
    await page.getByRole('button', { name: '编辑配额' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑配额' });
    await expect(dialog.getByText('仅管理员可修改')).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: '容量' })).toBeDisabled();
    await expect(dialog.getByRole('combobox', { name: '单位' })).toBeDisabled();
    await expect(
      dialog.getByRole('button', { name: '保存', exact: true }),
    ).toBeDisabled();
    expect(await statuses('humans.quota.set')).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('RO-10 operator 文件页：删除后的「彻底删除」被拒，文件留在回收站且只能恢复', async ({
    page,
  }) => {
    await openAs(page, 'operator', '/console/resources/files');
    await expect(page.getByText('当前用户：operator')).toBeVisible({
      timeout: 90_000,
    });
    await uploadFixtures(page, ['hello.txt']);

    // 默认勾选 = 删除后立刻清出回收站（原版行为）；非管理员这一步被服务端拒绝。
    const dialog = await openDeleteDialog(page, 'hello.txt');
    await dialog.getByRole('button', { name: '删除', exact: true }).click();
    await expect(page.getByText('彻底删除失败')).toBeVisible();
    expect(await statuses('humans.trash.purge')).toEqual([403]);
    expect(await storedPaths('operator')).not.toContain('hello.txt');
    expect(await trashedPaths('operator')).toEqual(['hello.txt']);

    // 回收站里：彻底删除不可点（提示仅管理员），恢复可用。
    await page.getByRole('button', { name: /^回收站/ }).click();
    const trash = page.getByRole('dialog', { name: '回收站' });
    await expect(trash.getByText('彻底删除仅管理员可用')).toBeVisible();
    const purge = trash.getByRole('button', { name: '彻底删除 hello.txt' });
    await expect(purge).toBeDisabled();
    await expect(purge).toHaveAttribute('title', '仅管理员');
    await trash.getByRole('button', { name: '恢复 hello.txt' }).click();
    await expect.poll(() => trashedPaths('operator')).toEqual([]);
    const restored = await storedFile('operator', 'hello.txt');
    expect(restored?.equals(await fixtureBytes('hello.txt'))).toBe(true);
    // 整个过程只有那一次被拒的彻底删除。
    expect(await statuses('humans.trash.purge')).toEqual([403]);

    await page.reload();
    await expect(fileRowDownload(page, 'hello.txt')).toBeVisible({
      timeout: 90_000,
    });
  });
});

test.describe('只读权限 · 审计', () => {
  test('RO-11 viewer 审计页：提示需要管理员权限，不显示任何审计记录', async ({
    page,
    pageErrors,
  }) => {
    await openAs(page, 'viewer', '/console/governance/audit');
    await expect(page.getByText('需要管理员权限')).toBeVisible({
      timeout: 90_000,
    });
    await expect(
      page.getByText('服务端识别到权限等级 L1，审计视图要求 ≥ L2。'),
    ).toBeVisible();
    await expect(pageBody(page).getByRole('table')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('RO-12 operator 审计页：只看到自己执行的操作；admin 能看到其他人的', async ({
    page,
    browser,
    pageErrors,
  }) => {
    await openAs(page, 'operator', '/console/governance/audit');
    await expect(
      page.getByText('L2 操作员视图仅显示你本人执行的操作'),
    ).toBeVisible({ timeout: 90_000 });
    const operatorActors = pageBody(page)
      .getByRole('row')
      .filter({ has: page.getByRole('cell') })
      .locator('td:nth-child(2)');
    await expect(operatorActors.first()).toBeVisible();
    const mine = await operatorActors.allInnerTexts();
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.filter((actor) => !actor.startsWith('operator'))).toEqual([]);

    const adminContext = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      locale: 'zh-CN',
    });
    const adminPage = await adminContext.newPage();
    await openAs(adminPage, 'admin', '/console/governance/audit');
    const adminActors = adminPage
      .getByRole('main')
      .last()
      .getByRole('row')
      .filter({ has: adminPage.getByRole('cell') })
      .locator('td:nth-child(2)');
    await expect(adminActors.first()).toBeVisible({ timeout: 90_000 });
    const everyone = await adminActors.allInnerTexts();
    expect(
      everyone.filter((actor) => !actor.startsWith('operator')).length,
    ).toBeGreaterThan(0);
    await adminContext.close();
    expect(pageErrors).toEqual([]);
  });
});

test.describe('只读权限 · 管理员对照', () => {
  test('RO-13 admin 循环页：同一个「发布」按钮可点（证明 RO-07 的禁用确实来自级别）', async ({
    page,
    pageErrors,
  }) => {
    await openAs(page, 'admin', '/workbench/loop');
    await expect(page.getByRole('heading', { name: '循环' })).toBeVisible({
      timeout: 90_000,
    });
    await page.getByRole('button', { name: /^文档润色/ }).click();
    const publish = page.getByRole('button', { name: '发布', exact: true });
    await expect(publish).toBeEnabled();
    await expect(publish).toHaveAttribute(
      'title',
      '发布为不可变版本（写入绑定空间状态事件）',
    );
    expect(pageErrors).toEqual([]);
  });
});
