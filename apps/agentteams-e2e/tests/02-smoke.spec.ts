/**
 * 二、逐页冒烟 × 三种角色（验收清单 S-01 ~ S-20）。
 * 每页：能打开、没有未捕获异常、不是「尚未转写」占位、关键内容可见。
 * 级别不足的页面按原版 `agent-teams-dashboard.tsx`（levelHidden → 回落到
 * 「成员与团队」）与各页对照清单断言。
 */
import type { Locator, Page } from 'playwright/test';

import type { Account } from '../support/app';

import { ACCOUNTS, expect, openAs, test } from '../support/app';
import { mockRequests } from '../support/mock';

type Landmark = (page: Page) => Locator;

const heading =
  (name: string): Landmark =>
  (page) =>
    page.getByRole('heading', { name, exact: true });
const text =
  (value: RegExp | string): Landmark =>
  (page) =>
    page.getByText(value).first();
const button =
  (name: string): Landmark =>
  (page) =>
    page.getByRole('button', { name, exact: true }).first();

interface SmokeRoute {
  id: string;
  /** 各账号应看到的关键内容；缺省表示三种账号相同。 */
  landmarks: Landmark[] | Partial<Record<Account, Landmark[]>>;
  route: string;
  title: string;
}

/** 三种账号都能正常打开的已落地页面。 */
const OPEN_ROUTES: SmokeRoute[] = [
  {
    id: 'S-01',
    title: '待你处理',
    route: '/workbench/me',
    landmarks: [heading('我的工作台'), text('一屏处理全部「等我」事项')],
  },
  {
    id: 'S-02',
    title: '任务看板',
    route: '/workbench/tasks',
    landmarks: [heading('任务看板'), heading('任务流程'), text('需求梳理')],
  },
  {
    id: 'S-03',
    title: '产物',
    route: '/workbench/tasks/artifacts',
    landmarks: [heading('产物')],
  },
  {
    id: 'S-04',
    title: '编码执行',
    route: '/workbench/tasks/coding-runs',
    landmarks: [heading('编码执行记录')],
  },
  {
    id: 'S-05',
    title: '自动化',
    route: '/workbench/loop',
    landmarks: [heading('循环'), text('模板库')],
  },
  {
    id: 'S-06',
    title: '系统概览',
    route: '/console/system/overview',
    landmarks: [text('集群健康概览'), text('活跃 Workers')],
  },
  {
    id: 'S-07',
    title: '模型',
    route: '/console/resources/models',
    landmarks: {
      // 原版 useHigressConsoleAccess：只有 L3 进完整页面，其余进只读降级视图。
      admin: [heading('模型管理'), button('添加提供商'), button('添加路由')],
      operator: [
        heading('Higress Console 管理'),
        text('模型网关管理需要 L1 管理员权限。'),
      ],
      viewer: [
        heading('Higress Console 管理'),
        text('模型网关管理需要 L1 管理员权限。'),
      ],
    },
  },
  {
    id: 'S-08',
    title: '工具（MCP）',
    route: '/console/resources/tools',
    landmarks: [button('登记 MCP 地址'), text('github-mcp')],
  },
  {
    id: 'S-09',
    title: '技能',
    route: '/console/resources/skills',
    landmarks: [heading('技能'), button('上传技能'), text('deploy-checklist')],
  },
  {
    id: 'S-10',
    title: '知识库',
    route: '/console/resources/knowledge',
    landmarks: [heading('知识库')],
  },
  {
    id: 'S-11',
    title: 'Tracing',
    route: '/console/governance/tracing',
    landmarks: [heading('Tracing'), text('执行记录')],
  },
  {
    id: 'S-12',
    title: '审计日志',
    route: '/console/governance/audit',
    landmarks: {
      // 原版 audit-section.tsx：L3 看全部；L2 只看本人；L1 被接口拒绝并说明原因。
      admin: [heading('审计日志'), text('最近事件')],
      operator: [
        heading('审计日志'),
        text(
          '服务端记录的治理事件。L2 操作员视图仅显示你本人执行的操作；L3+ 平台管理员可查看全部。',
        ),
      ],
      viewer: [
        heading('审计日志'),
        text('需要管理员权限'),
        text('服务端识别到权限等级 L1，审计视图要求 ≥ L2。'),
      ],
    },
  },
];

function landmarksFor(entry: SmokeRoute, account: Account): Landmark[] {
  if (Array.isArray(entry.landmarks)) return entry.landmarks;
  return entry.landmarks[account] ?? [];
}

async function expectNoPlaceholder(page: Page): Promise<void> {
  await expect(page.getByTestId('at-section-placeholder')).toHaveCount(0);
  await expect(page.getByText('该页面尚未转写')).toHaveCount(0);
}

/** 级别不足时原版回落到「成员与团队」，目标页自己的内容不出现。 */
async function expectFallbackToResources(page: Page): Promise<void> {
  await expect(page.locator('.at-root[data-section="resources"]')).toBeVisible({
    timeout: 90_000,
  });
}

test.describe('逐页冒烟', () => {
  for (const entry of OPEN_ROUTES) {
    for (const account of ACCOUNTS) {
      test(`${entry.id} ${entry.title} · ${account}`, async ({
        page,
        pageErrors,
      }) => {
        await openAs(page, account, entry.route);
        const landmarks = landmarksFor(entry, account);
        expect(landmarks.length).toBeGreaterThan(0);
        for (const landmark of landmarks) {
          await expect(landmark(page)).toBeVisible({ timeout: 90_000 });
        }
        await expectNoPlaceholder(page);
        expect(pageErrors).toEqual([]);
      });
    }
  }

  test.describe('S-13 文件（原版 minLevel 2）', () => {
    test('S-13 文件 · admin：有人员选择器与上传入口', async ({
      page,
      pageErrors,
    }) => {
      await openAs(page, 'admin', '/console/resources/files');
      await expect(button('上传文件')(page)).toBeVisible({ timeout: 90_000 });
      await expect(page.getByLabel('选择人员')).toBeVisible();
      await expect(page.getByText('README.md').first()).toBeVisible();
      await expectNoPlaceholder(page);
      expect(pageErrors).toEqual([]);
    });

    test('S-13 文件 · operator：只看自己的文件区，带只读提示', async ({
      page,
      pageErrors,
    }) => {
      await openAs(page, 'operator', '/console/resources/files');
      await expect(button('上传文件')(page)).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText('当前用户：operator')).toBeVisible();
      await expect(page.getByText('只读提示')).toBeVisible();
      await expect(page.getByLabel('选择人员')).toHaveCount(0);
      await expectNoPlaceholder(page);
      expect(pageErrors).toEqual([]);
    });

    test('S-13 文件 · viewer：级别不足，回落到「成员与团队」且不请求文件区', async ({
      page,
      pageErrors,
    }) => {
      await openAs(page, 'viewer', '/console/resources/files');
      await expectFallbackToResources(page);
      await expect(button('上传文件')(page)).toHaveCount(0);
      const all = await mockRequests();
      expect(all.filter((entry) => entry.route.startsWith('humans.'))).toEqual(
        [],
      );
      expect(pageErrors).toEqual([]);
    });
  });

  test.describe('S-14 Managers（原版 minLevel 3）', () => {
    test('S-14 Managers · admin', async ({ page, pageErrors }) => {
      await openAs(page, 'admin', '/console/resources/managers');
      await expect(heading('Managers')(page)).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText('管理团队领导和协调者')).toBeVisible();
      await expect(page.getByText('legacy-mgr').first()).toBeVisible();
      await expectNoPlaceholder(page);
      expect(pageErrors).toEqual([]);
    });

    for (const account of ['operator', 'viewer'] as const) {
      test(`S-14 Managers · ${account}：级别不足，回落且不请求 Manager 接口`, async ({
        page,
        pageErrors,
      }) => {
        await openAs(page, account, '/console/resources/managers');
        await expectFallbackToResources(page);
        await expect(heading('Managers')(page)).toHaveCount(0);
        await expect(page.getByText('管理团队领导和协调者')).toHaveCount(0);
        const all = await mockRequests();
        expect(
          all.filter((entry) => entry.route.startsWith('managers.')),
        ).toEqual([]);
        expect(pageErrors).toEqual([]);
      });
    }
  });

  test.describe('S-15 用户（原版 Humans，minLevel 3）', () => {
    test('S-15 用户 · admin', async ({ page, pageErrors }) => {
      await openAs(page, 'admin', '/console/resources/humans');
      await expect(
        page.getByRole('heading', { name: /^用户 · \d+$/ }),
      ).toBeVisible({ timeout: 90_000 });
      await expect(button('创建用户')(page)).toBeVisible();
      await expectNoPlaceholder(page);
      expect(pageErrors).toEqual([]);
    });

    for (const account of ['operator', 'viewer'] as const) {
      test(`S-15 用户 · ${account}：级别不足，回落且不请求用户列表`, async ({
        page,
        pageErrors,
      }) => {
        await openAs(page, account, '/console/resources/humans');
        await expectFallbackToResources(page);
        await expect(button('创建用户')(page)).toHaveCount(0);
        expect(await mockRequests({ route: 'humans.list' })).toEqual([]);
        expect(pageErrors).toEqual([]);
      });
    }
  });

  test.describe('S-16 Tracing 配置入口（原版按服务端 canConfigure）', () => {
    test('S-16 admin 有「可观测配置」', async ({ page }) => {
      await openAs(page, 'admin', '/console/governance/tracing');
      await expect(heading('Tracing')(page)).toBeVisible({ timeout: 90_000 });
      await expect(button('可观测配置')(page)).toBeVisible();
    });

    for (const account of ['operator', 'viewer'] as const) {
      test(`S-16 ${account} 没有「可观测配置」`, async ({ page }) => {
        await openAs(page, account, '/console/governance/tracing');
        await expect(heading('Tracing')(page)).toBeVisible({ timeout: 90_000 });
        await expect(text('执行记录')(page)).toBeVisible();
        await expect(button('可观测配置')(page)).toHaveCount(0);
      });
    }
  });
});

/**
 * 聊天房间（/workbench/space、/workbench/teams）与「成员与团队」
 * （/console/resources、/console/resources/team-agents）。这里只做「能打开、
 * 不抛异常」的冒烟；操作结果分别在 10-chat 与 11-team-agents 里验。
 */
test.describe('逐页冒烟 · 聊天与成员团队', () => {
  const PAGES = [
    { id: 'S-17', title: '助手（聊天）', route: '/workbench/space' },
    { id: 'S-18', title: '我的团队', route: '/workbench/teams' },
    { id: 'S-19', title: '成员与团队', route: '/console/resources' },
    {
      id: 'S-20',
      title: '团队与Agent',
      route: '/console/resources/team-agents',
    },
  ];

  for (const entry of PAGES) {
    for (const account of ACCOUNTS) {
      test(`${entry.id} ${entry.title} · ${account}：能打开且无未捕获异常`, async ({
        page,
        pageErrors,
      }) => {
        await openAs(page, account, entry.route);
        // 壳层就绪：左侧菜单出现。
        await expect(
          page.getByRole('menuitem').filter({ hasText: '助手' }),
        ).toBeVisible({ timeout: 90_000 });
        const root = page.locator('.at-root[data-section]').first();
        await expect(root).toBeVisible({ timeout: 90_000 });
        await expect(page.getByTestId('at-section-placeholder')).toHaveCount(0);
        await expect(root).not.toBeEmpty();
        expect(pageErrors).toEqual([]);
      });
    }
  }
});
