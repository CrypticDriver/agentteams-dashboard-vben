/**
 * 三、重点①「配置保存后实际生效」· 技能页（验收清单 C-S-01 ~ C-S-05）。
 * 原版依据：`sections/skills/**`、`sections/resource-center-section.tsx`；
 * 对照清单 `parity/C1-assets.md` 的「技能页」。
 */
import type { Locator, Page } from 'playwright/test';

import { expect, openAs, test } from '../support/app';
import { fixtureBytes, fixturePath } from '../support/fixtures';
import {
  MAIN_BUCKET,
  mockRequests,
  mockStoredJson,
  mockStoredKeys,
  mockStoredObject,
  SKILLS_BUCKET,
} from '../support/mock';

interface StoredSkill {
  description?: string;
  fileCount?: number;
  name: string;
  source?: string;
  version?: string;
}

interface StoredNacos {
  nacos: Record<string, string>;
}

async function openSkills(page: Page): Promise<void> {
  await openAs(page, 'admin', '/console/resources/skills');
  await expectSkillsLoaded(page);
}

async function expectSkillsLoaded(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', { name: '技能', exact: true }),
  ).toBeVisible({
    timeout: 90_000,
  });
  await expect(skillRow(page, 'web-search')).toBeVisible();
}

function skillRow(page: Page, name: string): Locator {
  return page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) });
}

/**
 * 行内操作按钮。原版除「分发到 Worker」外的图标按钮没有名字，只能按顺序取：
 * 分发 / 详情 /（仅自定义技能）编辑 / 删除。
 */
function rowAction(row: Locator, action: 'delete' | 'edit'): Locator {
  return row.getByRole('button').nth(action === 'edit' ? 2 : 3);
}

async function statuses(route: string): Promise<number[]> {
  const entries = await mockRequests({ route });
  return entries.map((entry) => entry.status);
}

test.describe('配置保存后生效 · 技能', () => {
  test('C-S-01 上传技能包：解析预览后上传，列表出现、刷新后仍在，后端存下元数据与文件', async ({
    page,
    pageErrors,
  }) => {
    await openSkills(page);
    await page.getByRole('button', { name: '上传技能', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '上传技能包' });
    const upload = dialog.getByRole('button', { name: '上传', exact: true });
    // 没选文件时不能上传。
    await expect(upload).toBeDisabled();
    await dialog
      .locator('input[type="file"]')
      .setInputFiles(fixturePath('e2e-skill.zip'));
    await expect(dialog.getByText('e2e-skill.zip')).toBeVisible();
    // 选了文件但没解析，仍不能上传。
    await expect(upload).toBeDisabled();
    await dialog.getByRole('button', { name: '解析预览' }).click();
    await expect(dialog.getByText('e2e-skill', { exact: true })).toBeVisible();
    await expect(dialog.getByText('端到端验收用的示例技能')).toBeVisible();
    await upload.click();
    await expect(dialog).toBeHidden();

    const row = skillRow(page, 'e2e-skill');
    await expect(row).toContainText('端到端验收用的示例技能');
    await expect(row).toContainText('自定义');
    await expect(row.getByRole('cell').nth(3)).toHaveText('2');

    await page.reload();
    await expectSkillsLoaded(page);
    await expect(skillRow(page, 'e2e-skill')).toContainText(
      '端到端验收用的示例技能',
    );

    expect(await statuses('skills.upload')).toEqual([201]);
    expect(
      await mockStoredJson<StoredSkill>(SKILLS_BUCKET, 'skills/e2e-skill.json'),
    ).toMatchObject({
      name: 'e2e-skill',
      description: '端到端验收用的示例技能',
      source: 'custom',
      fileCount: 2,
    });
    // 包里的两个文件逐字节存下。
    for (const file of ['SKILL.md', 'notes.md']) {
      const stored = await mockStoredObject(SKILLS_BUCKET, `e2e-skill/${file}`);
      const expected = await fixtureBytes(`e2e-skill/${file}`);
      expect(
        stored?.equals(expected),
        `e2e-skill/${file} 与技能包内容一致`,
      ).toBe(true);
    }
    expect(pageErrors).toEqual([]);
  });

  test('C-S-02 编辑自定义技能：改描述与版本后保存，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    await openSkills(page);
    await rowAction(skillRow(page, 'deploy-checklist'), 'edit').click();
    const dialog = page.getByRole('dialog', { name: '编辑技能' });
    await expect(dialog.getByPlaceholder('输入技能描述...')).toHaveValue(
      '上线前检查清单',
    );
    await expect(dialog.getByPlaceholder('例如: 1.0.0')).toHaveValue('1.2.0');
    await dialog
      .getByPlaceholder('输入技能描述...')
      .fill('上线前检查清单（验收修订）');
    await dialog.getByPlaceholder('例如: 1.0.0').fill('2.0.0');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(skillRow(page, 'deploy-checklist')).toContainText(
      '上线前检查清单（验收修订）',
    );

    await page.reload();
    await expectSkillsLoaded(page);
    await expect(skillRow(page, 'deploy-checklist')).toContainText(
      '上线前检查清单（验收修订）',
    );
    await rowAction(skillRow(page, 'deploy-checklist'), 'edit').click();
    await expect(
      page
        .getByRole('dialog', { name: '编辑技能' })
        .getByPlaceholder('例如: 1.0.0'),
    ).toHaveValue('2.0.0');

    expect(await statuses('skills.update')).toEqual([200]);
    expect(
      await mockStoredJson<StoredSkill>(
        SKILLS_BUCKET,
        'skills/deploy-checklist.json',
      ),
    ).toMatchObject({
      name: 'deploy-checklist',
      description: '上线前检查清单（验收修订）',
      version: '2.0.0',
      source: 'custom',
      fileCount: 3,
    });
    expect(pageErrors).toEqual([]);
  });

  test('C-S-03 删除自定义技能：确认后从列表消失，刷新后仍不在，后端已删除', async ({
    page,
    pageErrors,
  }) => {
    await openSkills(page);
    await rowAction(skillRow(page, 'release-notes'), 'delete').click();
    const confirm = page.getByRole('alertdialog', { name: '确认删除' });
    await expect(confirm).toContainText(
      '确定要删除技能"release-notes"吗？此操作不可撤销。',
    );
    // 确认前不应已经删除。
    expect(await statuses('skills.delete')).toEqual([]);
    await confirm.getByRole('button', { name: '删除', exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(skillRow(page, 'release-notes')).toHaveCount(0);

    await page.reload();
    await expectSkillsLoaded(page);
    await expect(skillRow(page, 'release-notes')).toHaveCount(0);
    // 其他技能不受影响。
    await expect(skillRow(page, 'deploy-checklist')).toBeVisible();

    expect(await statuses('skills.delete')).toEqual([200]);
    const keys = await mockStoredKeys(SKILLS_BUCKET);
    expect(keys).not.toContain('skills/release-notes.json');
    expect(keys).not.toContain('release-notes/SKILL.md');
    expect(keys).toContain('skills/deploy-checklist.json');
    expect(pageErrors).toEqual([]);
  });

  test('C-S-04 Nacos 配置：改别名与命名空间后保存，刷新后仍是新值，后端存下且密码不被掩码覆盖', async ({
    page,
    pageErrors,
  }) => {
    await openSkills(page);
    await page.getByRole('button', { name: '配置 Nacos', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Nacos 注册中心配置' });
    await expect(dialog.getByPlaceholder('例如：公司 Nacos')).toHaveValue(
      'corp-nacos',
    );
    await dialog.getByPlaceholder('例如：公司 Nacos').fill('e2e-nacos');
    await dialog.getByPlaceholder('public', { exact: true }).fill('team-a');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect
      .poll(() => statuses('skills.nacos.config.update'))
      .toEqual([200]);

    await page.reload();
    await expectSkillsLoaded(page);
    await page.getByRole('button', { name: '配置 Nacos', exact: true }).click();
    const reopened = page.getByRole('dialog', { name: 'Nacos 注册中心配置' });
    await expect(reopened.getByPlaceholder('例如：公司 Nacos')).toHaveValue(
      'e2e-nacos',
    );
    await expect(
      reopened.getByPlaceholder('public', { exact: true }),
    ).toHaveValue('team-a');
    await expect(
      reopened.getByPlaceholder('nacos://host:port/namespace'),
    ).toHaveValue('nacos://nacos.corp.example:8848/public');

    const stored = await mockStoredJson<StoredNacos>(
      MAIN_BUCKET,
      'skills/config/nacos.json',
    );
    expect(stored?.nacos).toMatchObject({
      registryUrl: 'nacos://nacos.corp.example:8848/public',
      alias: 'e2e-nacos',
      namespace: 'team-a',
      username: 'reader',
      // 界面拿到的是掩码占位符，原密码必须保留。
      password: 's3cret',
    });
    expect(pageErrors).toEqual([]);
  });

  test('C-S-05 内置与 Nacos 来源的技能没有编辑、删除入口', async ({
    page,
    pageErrors,
  }) => {
    await openSkills(page);
    // 自定义技能 4 个操作（分发 / 详情 / 编辑 / 删除），其余来源只有前 2 个。
    await expect(
      skillRow(page, 'deploy-checklist').getByRole('button'),
    ).toHaveCount(4);
    await expect(skillRow(page, 'web-search').getByRole('button')).toHaveCount(
      2,
    );
    await expect(
      skillRow(page, 'nacos-code-review').getByRole('button'),
    ).toHaveCount(2);
    expect(pageErrors).toEqual([]);
  });
});
