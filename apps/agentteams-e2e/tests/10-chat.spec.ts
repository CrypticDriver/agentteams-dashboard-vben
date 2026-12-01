/**
 * 七、重点③「聊天切房与断线重连」（验收清单 CH-01 ~ CH-07）。
 *
 * 聊天连接用的是登录时一并建立的对话会话，所以这组用例一律从登录页登录
 * （只调登录接口不会建立对话连接）。
 *
 * 断线的造法：让模拟后端把「拉取新消息」的请求全部掐断（故障注入 `drop`），
 * 恢复 = 撤掉这条规则。浏览器自带的「离线」开关掐不断已经发出去的长轮询，
 * 不用它。
 */
import type { Page } from 'playwright/test';

import { Buffer } from 'node:buffer';

import { appUrl, expect, loginThroughUi, test } from '../support/app';
import { fixtureBytes, fixturePath } from '../support/fixtures';
import {
  addMockFault,
  clearMockFaults,
  injectRoomMessages,
  mockRequests,
  mockRoomBodies,
  mockRoomEvents,
  revokeMockTokens,
} from '../support/mock';

const OPS_ROOM = '!ops:agentteams.local';
const LEAD_ROOM = '!alpha-lead-dm:agentteams.local';
const TEAM_ROOM = '!alpha-team:agentteams.local';
const PROJECT_ROOM = '!proj-login:agentteams.local';
const ADMIN = '@admin:agentteams.local';
const MANAGER = '@manager:agentteams.local';

/** 两个私聊房间里各自独有的一句种子消息。 */
const OPS_LINE = '检查一下 alpha 团队的 Worker';
const LEAD_LINE = '收到，按蓝绿发布执行。';
/** 两个群聊房间里各自独有的一句种子消息。 */
const TEAM_LINE = '登录页已修复，见 PR #12';
const PROJECT_LINE = '评审意见已处理完毕，等待管理员合并。';

function composer(page: Page) {
  return page.getByRole('textbox', { name: '消息', exact: true });
}

async function openChatAsAdmin(page: Page, route: string): Promise<void> {
  await page.goto(appUrl(route));
  await loginThroughUi(page, 'admin');
  await expect(composer(page)).toBeVisible({ timeout: 90_000 });
}

/** 「助手」页顶部的会话切换器。 */
async function switchAssistant(page: Page, name: RegExp): Promise<void> {
  await page.getByRole('button', { name: /^切换团队/ }).click();
  await page.getByRole('menuitemradio', { name }).click();
}

async function sendText(page: Page, text: string): Promise<void> {
  await composer(page).fill(text);
  await page.getByRole('button', { name: '发送消息' }).click();
}

/**
 * 时间线里正文是 `text` 的消息气泡（`data-chat-message-body` 是气泡正文的标记）。
 * 团队助手会话里自己发的消息前面会自动带上「@负责人」，所以允许正文前有别的词，
 * 但必须以 `text` 结尾——这样不会把「已收到：<text>」这类答复也算进来，
 * 也不会把会话列表里的最新消息预览算进来。
 */
function line(page: Page, text: string) {
  const escaped = text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  return page
    .locator('[data-chat-message-body]')
    .filter({ hasText: new RegExp(String.raw`(?:^|\s)${escaped}\s*$`) });
}

test.describe('聊天 · 切换会话', () => {
  test('CH-01 助手页：在「平台助手」与「Alpha 团队」之间来回切换，显示的始终是所选会话自己的消息', async ({
    page,
    pageErrors,
  }) => {
    await openChatAsAdmin(page, '/workbench/space');
    const switcher = page.getByRole('button', { name: /^切换团队/ });
    await expect(switcher).toHaveAccessibleName('切换团队，当前：平台助手');
    await expect(line(page, OPS_LINE)).toBeVisible();
    await expect(line(page, LEAD_LINE)).toHaveCount(0);

    await switchAssistant(page, /^Alpha 团队/);
    await expect(switcher).toHaveAccessibleName(
      '切换团队，当前：Alpha 团队 · 管理员',
    );
    await expect(line(page, LEAD_LINE)).toBeVisible();
    await expect(line(page, OPS_LINE)).toHaveCount(0);

    await switchAssistant(page, /^平台助手/);
    await expect(switcher).toHaveAccessibleName('切换团队，当前：平台助手');
    await expect(line(page, OPS_LINE)).toBeVisible();
    await expect(line(page, LEAD_LINE)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('CH-02 我的团队页：在团队房间与项目群之间切换，显示的始终是所选房间自己的消息', async ({
    page,
    pageErrors,
  }) => {
    await openChatAsAdmin(page, '/workbench/teams');
    await page.getByRole('button', { name: '展开团队：Alpha 团队' }).click();
    const teamRoom = page.getByRole('button', { name: /^alpha 团队房间/ });
    const projectRoom = page.getByRole('button', { name: /^登录页重构/ });

    await teamRoom.click();
    await expect(line(page, TEAM_LINE)).toBeVisible();
    await expect(line(page, PROJECT_LINE)).toHaveCount(0);

    await projectRoom.click();
    await expect(line(page, PROJECT_LINE)).toBeVisible();
    await expect(line(page, TEAM_LINE)).toHaveCount(0);

    await teamRoom.click();
    await expect(line(page, TEAM_LINE)).toBeVisible();
    await expect(line(page, PROJECT_LINE)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('CH-03 切换会话后发送：消息只进入当前会话，切走看不到、切回和刷新后仍只有一条', async ({
    page,
    pageErrors,
  }) => {
    const text = '验收：切房后发送的一条消息';
    await openChatAsAdmin(page, '/workbench/space');
    await switchAssistant(page, /^Alpha 团队/);
    await expect(line(page, LEAD_LINE)).toBeVisible();

    await sendText(page, text);
    await expect(line(page, text)).toHaveCount(1);
    // 对方（模拟 Agent）的答复也到了，说明消息确实送达。
    await expect(line(page, `已收到：${text}`)).toBeVisible();
    await expect(composer(page)).toHaveValue('');

    // 后端：只有 Alpha 团队助手的房间多了这条，平台助手的房间没有。
    // 原版在团队助手会话里会自动在正文前加「@负责人」（ChatRoom.tsx handleSend）。
    const inLead = await mockRoomBodies(LEAD_ROOM, ADMIN);
    expect(inLead.filter((body) => body.includes(text))).toEqual([
      `@alpha-lead ${text}`,
    ]);
    const elsewhere = [
      ...(await mockRoomBodies(OPS_ROOM, ADMIN)),
      ...(await mockRoomBodies(TEAM_ROOM, ADMIN)),
    ];
    expect(elsewhere.filter((body) => body.includes(text))).toEqual([]);

    await switchAssistant(page, /^平台助手/);
    await expect(line(page, OPS_LINE)).toBeVisible();
    await expect(line(page, text)).toHaveCount(0);

    await switchAssistant(page, /^Alpha 团队/);
    await expect(line(page, text)).toHaveCount(1);

    await page.reload();
    await expect(composer(page)).toBeVisible({ timeout: 90_000 });
    await switchAssistant(page, /^Alpha 团队/);
    await expect(line(page, LEAD_LINE)).toBeVisible();
    await expect(line(page, text)).toHaveCount(1);
    await expect(line(page, `已收到：${text}`)).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('聊天 · 断线重连', () => {
  test('CH-04 连接中断期间对方发来的消息，恢复后按原顺序补齐且不重复；恢复后还能正常收发', async ({
    page,
  }) => {
    await openChatAsAdmin(page, '/workbench/space');
    await expect(line(page, OPS_LINE)).toBeVisible();
    // 会话列表底部有连接状态。
    await page.getByRole('button', { name: '打开空间列表' }).first().click();
    const main = page.getByRole('main').last();
    await expect(main.getByText('实时', { exact: true })).toBeVisible();

    // 断线：之后每一次拉取新消息都被掐断。先放一条消息把正挂着的那次拉取结束掉。
    await addMockFault({ route: 'matrix.sync', action: 'drop' });
    await injectRoomMessages(OPS_ROOM, MANAGER, ['断线前的最后一条']);
    await expect(main.getByText('断开', { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    const failed = await mockRequests({ route: 'matrix.sync' });
    expect(
      failed.filter((entry) => entry.status >= 500).length,
    ).toBeGreaterThanOrEqual(2);

    // 断线期间对方发了两条。
    await injectRoomMessages(OPS_ROOM, MANAGER, [
      '断线期间的第一条',
      '断线期间的第二条',
    ]);
    // 等过至少一轮重试，确认断线期间确实收不到。
    await page.waitForTimeout(4000);
    await expect(line(page, '断线期间的第一条')).toHaveCount(0);
    await expect(line(page, '断线期间的第二条')).toHaveCount(0);
    await expect(main.getByText('断开', { exact: true })).toBeVisible();

    // 恢复。
    await clearMockFaults();
    await expect(line(page, '断线期间的第二条')).toBeVisible({
      timeout: 60_000,
    });
    await expect(main.getByText('实时', { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await expect(line(page, '断线前的最后一条')).toHaveCount(1);
    await expect(line(page, '断线期间的第一条')).toHaveCount(1);
    await expect(line(page, '断线期间的第二条')).toHaveCount(1);
    const text = await main.innerText();
    const order = [
      OPS_LINE,
      '断线前的最后一条',
      '断线期间的第一条',
      '断线期间的第二条',
    ].map((item) => text.lastIndexOf(item));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));

    // 恢复后收发正常。
    await sendText(page, '验收：重连后发送');
    await expect(line(page, '已收到：验收：重连后发送')).toBeVisible();
    const sent = await mockRoomBodies(OPS_ROOM, ADMIN);
    expect(sent.filter((body) => body === '验收：重连后发送')).toHaveLength(1);
  });

  test('CH-05 连接中断期间切换会话，恢复后两个会话各自补齐自己的消息、互不串房', async ({
    page,
  }) => {
    await openChatAsAdmin(page, '/workbench/space');
    await expect(line(page, OPS_LINE)).toBeVisible();
    await page.getByRole('button', { name: '打开空间列表' }).first().click();
    const main = page.getByRole('main').last();
    await expect(main.getByText('实时', { exact: true })).toBeVisible();

    await addMockFault({ route: 'matrix.sync', action: 'drop' });
    await injectRoomMessages(OPS_ROOM, MANAGER, ['断线前的最后一条']);
    await expect(main.getByText('断开', { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await injectRoomMessages(OPS_ROOM, MANAGER, ['断线期间发到平台助手']);
    await injectRoomMessages(LEAD_ROOM, '@alpha-lead:agentteams.local', [
      '断线期间发到 Alpha 团队',
    ]);

    // 断线中切到另一个会话。
    await switchAssistant(page, /^Alpha 团队/);
    await expect(
      page.getByRole('button', { name: /^切换团队/ }),
    ).toHaveAccessibleName('切换团队，当前：Alpha 团队 · 管理员');

    await clearMockFaults();
    await expect(main.getByText('实时', { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await expect(line(page, '断线期间发到 Alpha 团队')).toHaveCount(1);
    await expect(line(page, '断线期间发到平台助手')).toHaveCount(0);

    await switchAssistant(page, /^平台助手/);
    await expect(line(page, '断线期间发到平台助手')).toHaveCount(1);
    await expect(line(page, '断线期间发到 Alpha 团队')).toHaveCount(0);
  });

  test('CH-06 对话凭据失效后断开对话连接再「重新连接」，回到原会话并补齐消息、不重复', async ({
    page,
  }) => {
    // 与原版一致：凭据被作废后页面不会自己弹出重新连接，只是连接状态变「断开」；
    // 用户在空间列表底部断开对话连接，再按提示重新连接。
    await openChatAsAdmin(page, '/workbench/space');
    await expect(line(page, OPS_LINE)).toBeVisible();
    await page.getByRole('button', { name: '打开空间列表' }).first().click();
    const main = page.getByRole('main').last();
    await expect(main.getByText('实时', { exact: true })).toBeVisible();

    expect(await revokeMockTokens(ADMIN)).toBeGreaterThan(0);
    await expect(main.getByText('断开', { exact: true })).toBeVisible({
      timeout: 60_000,
    });
    await injectRoomMessages(OPS_ROOM, MANAGER, ['凭据失效期间发来的消息']);
    await expect(line(page, '凭据失效期间发来的消息')).toHaveCount(0);

    await page.getByRole('button', { name: '断开对话连接' }).click();
    await expect(
      page.getByText('对话连接已断开，重新连接后即可继续与 Agent 协作。'),
    ).toBeVisible();
    await expect(composer(page)).toHaveCount(0);

    await page.getByRole('button', { name: '重新连接' }).click();
    const dialog = page.getByRole('dialog', { name: '连接你的 Agent' });
    await dialog.getByPlaceholder('admin').fill('admin');
    await dialog.getByPlaceholder('••••••••').fill('admin123');
    await dialog.getByRole('button', { name: '登录', exact: true }).click();

    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByText('对话连接已断开，重新连接后即可继续与 Agent 协作。'),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /^切换团队/ }),
    ).toHaveAccessibleName('切换团队，当前：平台助手');
    await expect(line(page, '凭据失效期间发来的消息')).toHaveCount(1);
    await expect(line(page, OPS_LINE)).toHaveCount(1);
    await expect(main.getByText('实时', { exact: true })).toBeVisible({
      timeout: 60_000,
    });

    await sendText(page, '验收：重新连接后发送');
    await expect(line(page, '验收：重新连接后发送')).toHaveCount(1);
    await expect(line(page, '已收到：验收：重新连接后发送')).toBeVisible();
    const sent = await mockRoomBodies(OPS_ROOM, ADMIN);
    expect(sent.filter((body) => body === '验收：重新连接后发送')).toHaveLength(
      1,
    );
  });

  test('CH-08 未登录带房间深链打开：登录页上深链不丢，登录后直接进入该房间', async ({
    page,
    pageErrors,
  }) => {
    const room = encodeURIComponent(PROJECT_ROOM);
    await page.goto(appUrl(`/workbench/teams?room=${room}`));
    const form = page.locator('#higress-username');
    await expect(form).toBeVisible({ timeout: 90_000 });
    await expect(page).toHaveURL(/[?&]room=/);

    // 在登录页上刷新，深链仍在。
    await page.reload();
    await expect(form).toBeVisible({ timeout: 90_000 });
    await expect(page).toHaveURL(/[?&]room=/);

    await loginThroughUi(page, 'admin');
    await expect(composer(page)).toBeVisible({ timeout: 90_000 });
    await expect(composer(page)).toHaveAttribute('placeholder', /登录页重构/);
    await expect(line(page, PROJECT_LINE)).toBeVisible();
    await expect(line(page, TEAM_LINE)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('聊天 · 文件上传下载', () => {
  test('CH-07 在会话里上传文本与二进制文件，后端收到的内容一致，点开下载拿到的字节也一致', async ({
    page,
    pageErrors,
  }) => {
    await openChatAsAdmin(page, '/workbench/space');
    await expect(line(page, OPS_LINE)).toBeVisible();
    const main = page.getByRole('main').last();

    for (const name of ['sample.bin', 'hello.txt']) {
      const expected = await fixtureBytes(name);
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: /^上传文件/ }).click(),
      ]);
      await chooser.setFiles(fixturePath(name));
      const link = main.getByRole('link', { name: new RegExp(`^${name} `) });
      await expect(link).toHaveCount(1);

      // 后端：房间里多了一条文件消息，大小与原文件一致。
      const events = await mockRoomEvents(OPS_ROOM);
      const fileEvents = events.filter(
        (event) =>
          event.sender === ADMIN &&
          event.content.msgtype === 'm.file' &&
          event.content.body === name,
      );
      expect(fileEvents).toHaveLength(1);
      expect(fileEvents[0]?.content.info).toMatchObject({
        size: expected.length,
      });

      // 下载：字节与上传的一致。
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        link.click(),
      ]);
      expect(download.suggestedFilename()).toBe(name);
      const stream = await download.createReadStream();
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(chunk as Buffer);
      expect(Buffer.concat(chunks).equals(expected)).toBe(true);
    }

    const uploads = await mockRequests({ route: 'matrix.upload' });
    expect(uploads.map((entry) => entry.status)).toEqual([200, 200]);

    await page.reload();
    await expect(composer(page)).toBeVisible({ timeout: 90_000 });
    await expect(main.getByRole('link', { name: /^sample\.bin / })).toHaveCount(
      1,
    );
    await expect(main.getByRole('link', { name: /^hello\.txt / })).toHaveCount(
      1,
    );
    expect(pageErrors).toEqual([]);
  });
});
