/**
 * 共享的测试入口：每条用例前把模拟后端复位，并收集页面未捕获异常。
 */
import type { APIResponse, Page } from 'playwright/test';

import { test as base, expect } from 'playwright/test';

import { APP_BASE } from './env';
import { resetMock } from './mock';

export type Account = 'admin' | 'operator' | 'viewer';

export const PASSWORDS: Record<Account, string> = {
  admin: 'admin123',
  operator: 'operator123',
  viewer: 'viewer123',
};

/** 顶栏用户菜单里显示的角色名。 */
export const ROLE_LABELS: Record<Account, string> = {
  admin: '管理员',
  operator: '团队成员',
  viewer: '观察者',
};

export const ACCOUNTS: Account[] = ['admin', 'operator', 'viewer'];

interface Fixtures {
  /** 自动：每条用例开始前复位模拟后端。 */
  mockReset: undefined;
  /** 自动：本条用例期间页面抛出的未捕获异常（`pageerror`）。 */
  pageErrors: string[];
}

export const test = base.extend<Fixtures>({
  mockReset: [
    async ({ browserName: _browserName }, use) => {
      await resetMock();
      await use(undefined);
    },
    { auto: true },
  ],
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => {
        errors.push(error.message);
      });
      await use(errors);
    },
    { auto: true },
  ],
});

export { expect };

/** 应用内地址：`appUrl('/workbench/me')` → `/agentteams/workbench/me`。 */
export function appUrl(route: string): string {
  return `${APP_BASE}${route}`;
}

/** 登录页表单（入口门没放行时全屏显示）。 */
export function loginForm(page: Page) {
  return {
    username: page.locator('#higress-username'),
    password: page.locator('#higress-password'),
    submit: page.getByRole('button', { name: '登录工作区' }),
  };
}

/** 在登录页上用界面登录；成功后页面会整页重载并留在当前地址。 */
export async function loginThroughUi(
  page: Page,
  account: Account,
  password: string = PASSWORDS[account],
): Promise<void> {
  const form = loginForm(page);
  await expect(form.username).toBeVisible({ timeout: 90_000 });
  await form.username.fill(account);
  await form.password.fill(password);
  await form.submit.click();
}

/**
 * 不经界面直接登录（同一浏览器上下文，会话 cookie 与页面共享）。
 * 只用于「登录不是被测对象」的用例；登录本身的用例走 `loginThroughUi`。
 */
export async function loginByApi(page: Page, account: Account): Promise<void> {
  // 开发服务被别的改动触发重启时，代理连接偶尔被重置；只对「连不上」重试，
  // 接口真的返回了非 200 则直接失败。
  let response: APIResponse | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < 5 && !response; attempt += 1) {
    try {
      response = await page.request.post('/api/auth/login', {
        data: { username: account, password: PASSWORDS[account] },
      });
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(1000);
    }
  }
  if (!response) {
    throw new Error(`${account} 登录接口连不上`, { cause: lastError });
  }
  expect(response.status(), `${account} 登录接口应返回 200`).toBe(200);
}

/** 登录后打开应用内某一页。 */
export async function openAs(
  page: Page,
  account: Account,
  route: string,
): Promise<void> {
  await loginByApi(page, account);
  await page.goto(appUrl(route));
}

/** 左侧菜单项（文字前可能带数字角标，所以用包含匹配）。 */
export function sidebarItem(page: Page, label: string) {
  return page.getByRole('menuitem').filter({ hasText: label });
}

function stripBadge(text: string): string {
  return text.replace(/^\d+\s*/, '').trim();
}

/**
 * 左侧某个菜单组（工作台 / 资产中心 / 成员与团队）下的条目文字。
 * 菜单是手风琴式的，组没展开时先点开；已展开则不动（可重复调用）。
 */
export async function sidebarGroupLabels(
  page: Page,
  group: string,
): Promise<string[]> {
  const item = page
    .getByRole('complementary')
    .getByRole('listitem')
    .filter({ has: page.getByText(group, { exact: true }) });
  const header = item.getByText(group, { exact: true });
  const children = item.getByRole('menuitem');
  if ((await children.count()) === 0 || !(await children.first().isVisible())) {
    await header.click();
    await expect(children.first()).toBeVisible();
  }
  const texts = await children.allInnerTexts();
  return texts.map((text) => stripBadge(text));
}
