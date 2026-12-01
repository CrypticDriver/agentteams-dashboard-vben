/**
 * 六、会话回放页（验收清单 R-01 ~ R-05）。
 * 原版依据：`app/replay/[id]/page.tsx`、`replay-timeline.tsx`、`middleware.ts`；
 * 对照清单 `parity/C9c-replay.md`。
 */
import type { Page } from 'playwright/test';

import {
  appUrl,
  expect,
  loginByApi,
  loginForm,
  loginThroughUi,
  test,
} from '../support/app';
import { MOCK_ORIGIN } from '../support/env';
import {
  clearMockRequests,
  mockRequests,
  setMockDeployment,
} from '../support/mock';

/** 模拟后端种子数据里自带的一份回放。 */
const SEED_REPLAY = '9f2c4a7e1b3d5f60718293a4b5c6d7e8';
/** 格式合法（32 位十六进制）但不存在的回放。 */
const MISSING_REPLAY = '0123456789abcdef0123456789abcdef';

interface ReplayBundle {
  files: Record<string, string | { content?: string }>;
  room: string;
}

interface ReplayFacts {
  events: number;
  room: string;
}

/**
 * 直接向模拟后端取种子回放包，算出房间名与原始事件数，作为页面的对照。
 * 要在改部署开关之前调用；取完清掉请求记录，免得混进页面自己的请求里。
 */
async function seedBundleFacts(): Promise<ReplayFacts> {
  const response = await fetch(
    `${MOCK_ORIGIN}/api/agentteams/replay/export?id=${SEED_REPLAY}`,
  );
  expect(response.status).toBe(200);
  const bundle = (await response.json()) as ReplayBundle;
  let events = 0;
  for (const file of Object.values(bundle.files)) {
    const content = typeof file === 'string' ? file : (file.content ?? '');
    events += content.split('\n').filter((line) => line.trim()).length;
  }
  await clearMockRequests();
  return { events, room: bundle.room };
}

async function expectSeedReplayShown(
  page: Page,
  facts: ReplayFacts,
): Promise<void> {
  await expect(
    page.getByRole('heading', { name: '会话回放（只读）' }),
  ).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText('已默认 PII 脱敏')).toBeVisible();
  await expect(page.getByText('链接即凭据，请勿外传')).toBeVisible();
  await expect(page.getByText(facts.room, { exact: true })).toBeVisible();
  await expect(page.getByText(`共 ${facts.events} 个原始事件`)).toBeVisible();
  // 回放是没有外壳的独立页面：没有左侧菜单。
  await expect(page.getByRole('complementary')).toHaveCount(0);
}

async function statuses(route: string): Promise<number[]> {
  const entries = await mockRequests({ route });
  return entries.map((entry) => entry.status);
}

test.describe('会话回放', () => {
  test('R-01 未登录凭链接直接打开回放：显示回放内容，没有左侧菜单，也不出登录页', async ({
    page,
    pageErrors,
  }) => {
    const facts = await seedBundleFacts();
    await page.goto(appUrl(`/replay/${SEED_REPLAY}`));
    await expectSeedReplayShown(page, facts);
    await expect(loginForm(page).username).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(appUrl(`/replay/${SEED_REPLAY}`));
    expect(await statuses('replay.get')).toContain(200);
    expect(await statuses('auth.login')).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('R-02 后端不放行未登录读取时：先出登录页，登录后回到同一个回放', async ({
    page,
    pageErrors,
  }) => {
    const facts = await seedBundleFacts();
    await setMockDeployment({ publicReplayRead: false });
    await page.goto(appUrl(`/replay/${SEED_REPLAY}`));
    await expect(loginForm(page).username).toBeVisible({ timeout: 90_000 });
    await expect(
      page.getByRole('heading', { name: '会话回放（只读）' }),
    ).toHaveCount(0);
    expect(await statuses('replay.get')).toContain(401);

    await loginThroughUi(page, 'viewer');
    await expectSeedReplayShown(page, facts);
    expect(new URL(page.url()).pathname).toBe(appUrl(`/replay/${SEED_REPLAY}`));
    expect(await statuses('auth.login')).toEqual([200]);
    expect(await statuses('replay.get')).toContain(200);
    expect(pageErrors).toEqual([]);
  });

  test('R-03 回放不存在：显示「回放不存在或已被清理。」', async ({
    page,
    pageErrors,
  }) => {
    await page.goto(appUrl(`/replay/${MISSING_REPLAY}`));
    await expect(page.getByText('回放不存在或已被清理。')).toBeVisible({
      timeout: 90_000,
    });
    await expect(
      page.getByRole('heading', { name: '会话回放（只读）' }),
    ).toHaveCount(0);
    await expect(page.getByRole('complementary')).toHaveCount(0);
    expect(await statuses('replay.get')).toEqual([404]);
    expect(pageErrors).toEqual([]);
  });

  test('R-04 回放链接格式不对：显示「无效的回放链接。」，不向后端取数据', async ({
    page,
    pageErrors,
  }) => {
    await page.goto(appUrl('/replay/not-a-valid-id'));
    await expect(page.getByText('无效的回放链接。')).toBeVisible({
      timeout: 90_000,
    });
    await expect(page.getByRole('complementary')).toHaveCount(0);
    expect(await statuses('replay.get')).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('R-05 已登录打开回放：同样是没有左侧菜单的只读页，页面上没有发消息的输入框', async ({
    page,
    pageErrors,
  }) => {
    const facts = await seedBundleFacts();
    await loginByApi(page, 'admin');
    await page.goto(appUrl(`/replay/${SEED_REPLAY}`));
    await expectSeedReplayShown(page, facts);
    await expect(page.getByRole('textbox')).toHaveCount(0);
    // 打开回放不产生任何写请求（登录除外）。
    const requests = await mockRequests({});
    const writes = requests.filter(
      (entry) =>
        entry.method !== 'GET' && !(entry.route ?? '').startsWith('auth.'),
    );
    expect(writes.map((entry) => `${entry.method} ${entry.path}`)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
