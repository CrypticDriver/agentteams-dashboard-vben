/**
 * 一、登录与会话（验收清单 A-01 ~ A-06）。
 * 原版依据：`components/auth/login-page.tsx`、`app/api/auth/login/route.ts`、
 * `components/dashboard/nav-items.ts`（菜单按级别显隐）。
 */
import type { Account } from '../support/app';

import {
  ACCOUNTS,
  appUrl,
  expect,
  loginForm,
  loginThroughUi,
  openAs,
  ROLE_LABELS,
  sidebarGroupLabels,
  sidebarItem,
  test,
} from '../support/app';
import { expireMockSessions, mockRequests, mockState } from '../support/mock';

/**
 * 原版 nav-items：文件 minLevel 2；用户（Humans）、Managers minLevel 3。
 * 顶层两项「助手」「我的团队」三种账号都有。
 */
const MENU_BY_ACCOUNT: Record<Account, Record<string, string[]>> = {
  admin: {
    工作台: ['待你处理', '任务看板', '产物', '编码执行', '自动化', 'Tracing'],
    资产中心: ['模型', '工具', '技能', '知识库', '文件'],
    成员与团队: ['团队与Agent', '用户', 'Managers'],
  },
  operator: {
    工作台: ['待你处理', '任务看板', '产物', '编码执行', '自动化', 'Tracing'],
    资产中心: ['模型', '工具', '技能', '知识库', '文件'],
    成员与团队: ['团队与Agent'],
  },
  viewer: {
    工作台: ['待你处理', '任务看板', '产物', '编码执行', '自动化', 'Tracing'],
    资产中心: ['模型', '工具', '技能', '知识库'],
    成员与团队: ['团队与Agent'],
  },
};

test.describe('登录与会话', () => {
  for (const account of ACCOUNTS) {
    test(`A-01 ${account} 登录后看到与级别相符的菜单`, async ({
      page,
      pageErrors,
    }) => {
      await page.goto(appUrl('/workbench/me'));
      await loginThroughUi(page, account);

      await expect(
        page.getByRole('heading', { name: '我的工作台', exact: true }),
      ).toBeVisible({ timeout: 90_000 });
      // 登录成功后留在原地址，不跳走。
      expect(new URL(page.url()).pathname).toBe(appUrl('/workbench/me'));

      await expect(sidebarItem(page, '助手')).toBeVisible();
      await expect(sidebarItem(page, '我的团队')).toBeVisible();
      for (const [group, labels] of Object.entries(MENU_BY_ACCOUNT[account])) {
        await expect
          .poll(() => sidebarGroupLabels(page, group), {
            message: `${account} 的「${group}」菜单组`,
          })
          .toEqual(labels);
      }

      // 顶栏用户菜单显示账号名与角色名。
      await page
        .getByRole('banner')
        .getByRole('button', { name: account, exact: true })
        .click();
      await expect(page.getByRole('menu', { name: account })).toContainText(
        `${account} ${ROLE_LABELS[account]}`,
      );

      // 后端确实建立了这个账号的会话。
      const auth = await mockState<{
        sessions: Record<string, unknown> | unknown[];
      }>('auth');
      expect(JSON.stringify(auth.sessions)).toContain(`"${account}"`);
      expect(pageErrors).toEqual([]);
    });
  }

  test('A-02 密码错误：留在登录页并显示服务端返回的原因', async ({ page }) => {
    await page.goto(appUrl('/workbench/me'));
    await loginThroughUi(page, 'admin', 'wrong-password');

    // 原版 login/route.ts：401 { error: 'Invalid username or password' }，
    // 登录页原样显示 data.error。
    await expect(page.getByText('Invalid username or password')).toBeVisible();
    await expect(loginForm(page).username).toBeVisible();
    await expect(sidebarItem(page, '待你处理')).toHaveCount(0);

    const logins = await mockRequests({ route: 'auth.login' });
    expect(logins.map((entry) => entry.status)).toEqual([401]);

    // 改用正确密码可以直接登录，不需要刷新页面。
    await loginThroughUi(page, 'admin');
    await expect(
      page.getByRole('heading', { name: '我的工作台', exact: true }),
    ).toBeVisible({ timeout: 90_000 });
  });

  test('A-03 未登录直接打开内页：先出登录页，登录后回到该页', async ({
    page,
  }) => {
    await page.goto(appUrl('/workbench/tasks'));
    await expect(page.getByText('欢迎回到 AgentTeams')).toBeVisible({
      timeout: 90_000,
    });
    await expect(sidebarItem(page, '任务看板')).toHaveCount(0);

    await loginThroughUi(page, 'operator');
    await expect(
      page.getByRole('heading', { name: '任务看板', exact: true }),
    ).toBeVisible({ timeout: 90_000 });
    expect(new URL(page.url()).pathname).toBe(appUrl('/workbench/tasks'));
  });

  test('A-04 退出登录：确认后回到登录页，会话被服务端清除', async ({
    page,
  }) => {
    await openAs(page, 'admin', '/workbench/me');
    await expect(
      page.getByRole('heading', { name: '我的工作台', exact: true }),
    ).toBeVisible({ timeout: 90_000 });

    await page
      .getByRole('banner')
      .getByRole('button', { name: 'admin', exact: true })
      .click();
    await page.getByRole('menuitem', { name: /退出登录/ }).click();

    // 独立模式下退出入口在 Vben 顶栏，带一次确认（已记录的偏差：原版无确认）。
    const confirm = page.getByRole('dialog', { name: '提示' });
    await expect(confirm).toContainText('是否退出登录？');
    await confirm.getByRole('button', { name: /确\s*认/ }).click();

    await expect(page.getByText('欢迎回到 AgentTeams')).toBeVisible();
    await expect(loginForm(page).username).toBeVisible();

    const logouts = await mockRequests({ route: 'auth.logout' });
    expect(logouts.length).toBeGreaterThanOrEqual(1);
    expect(logouts.every((entry) => entry.status === 200)).toBe(true);

    // 刷新后仍是登录页（会话确实没了，不是只换了界面）。
    await page.reload();
    await expect(loginForm(page).username).toBeVisible({ timeout: 90_000 });
    const session = await page.request.get('/api/auth/session');
    expect(await session.json()).toMatchObject({ authenticated: false });
  });

  test('A-05 退出登录：点取消则保持登录', async ({ page }) => {
    await openAs(page, 'admin', '/workbench/me');
    await page
      .getByRole('banner')
      .getByRole('button', { name: 'admin', exact: true })
      .click();
    await page.getByRole('menuitem', { name: /退出登录/ }).click();
    const confirm = page.getByRole('dialog', { name: '提示' });
    await confirm.getByRole('button', { name: /取\s*消/ }).click();
    await expect(confirm).toBeHidden();

    await expect(
      page.getByRole('heading', { name: '我的工作台', exact: true }),
    ).toBeVisible();
    expect(await mockRequests({ route: 'auth.logout' })).toEqual([]);
  });

  test('A-06 会话过期：下一次取数被拒后回到登录页并提示，重新登录回到原页', async ({
    page,
  }) => {
    await openAs(page, 'operator', '/workbench/tasks');
    await expect(
      page.getByRole('heading', { name: '任务看板', exact: true }),
    ).toBeVisible({ timeout: 90_000 });

    expect(await expireMockSessions()).toBeGreaterThanOrEqual(1);
    await page
      .getByRole('button', { name: '刷新', exact: true })
      .first()
      .click();

    // 原版 login-page.tsx 的 dataPlaneRejected 提示，文案逐字相同。
    await expect(
      page.getByText(
        /登录凭据被 Controller\s*拒绝，请重新登录。若仍无法访问，请联系管理员检查 Human\s*权限和后端配置。/,
      ),
    ).toBeVisible();
    await expect(loginForm(page).username).toBeVisible();
    await expect(sidebarItem(page, '任务看板')).toHaveCount(0);
    // 已记录的偏差：原版回到 `/`，现在留在当前页地址并带上原因参数。
    const bounced = new URL(page.url());
    expect(bounced.pathname).toBe(appUrl('/workbench/tasks'));
    expect(bounced.searchParams.get('reason')).toBe('unauthorized');
    expect(bounced.searchParams.get('from')).toBe('data401');

    await loginThroughUi(page, 'operator');
    await expect(
      page.getByRole('heading', { name: '任务看板', exact: true }),
    ).toBeVisible({ timeout: 90_000 });
    expect(new URL(page.url()).pathname).toBe(appUrl('/workbench/tasks'));
  });
});
