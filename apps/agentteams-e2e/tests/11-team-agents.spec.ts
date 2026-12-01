/**
 * 三（续）、重点①「配置保存后实际生效」与重点②「只读权限」·「团队与Agent」页
 * （验收清单 TA-01 ~ TA-07）。
 *
 * 页面已定稿（`agentteams-docs/parity/C7c-team-agents-resources.md`）。各条按原版
 * 实际行为断言，几处容易想当然的地方：
 * - 运行配置：QwenPaw（alpha-lead）是专用面板，没有回滚入口，页脚是「配置版本」；
 *   其他运行时（coder 是 OpenClaw）是 surface 驱动的通用面板，有「回滚到上次写入」，
 *   但可回滚的版本只记在本次打开的面板里（原版 `revStack` 是组件内存状态），
 *   刷新后该按钮不可点。
 * - 只读：原版前端**没有**按级别隐藏「创建团队」「创建 Agent」、团队设置保存、
 *   Worker「编辑模型」与大部分 Worker 配置面的保存入口，靠服务端 403 拒绝；
 *   真正隐藏 / 禁用的只有 Manager 分组、行内「拉起就绪」、千锻入口、删除团队、
 *   删除 Worker、运行配置输入框。休眠按服务端级别放行（operator 可以，viewer 不行）。
 */
import type { Locator, Page } from 'playwright/test';

import type { Account } from '../support/app';

import { expect, openAs, test } from '../support/app';
import { mockRequests, mockState, mockWriteRequests } from '../support/mock';

interface WorkerRecord {
  env?: Record<string, string>;
  llmMaxRetries?: string;
  mcpServers?: { name: string; transport?: string; url?: string }[];
  model?: string;
  modelProvider?: string;
  phase?: string;
  role?: string;
  skills?: string[];
  team?: string;
}

interface ResourcesState {
  teams: Record<string, Record<string, unknown>>;
  workers: Record<string, WorkerRecord>;
}

interface WorkerConfigState {
  codingCli: Record<
    string,
    { settings: Record<string, { settings: Record<string, unknown> }> }
  >;
  memberConfig: Record<
    string,
    { rev: string; values: Record<string, Record<string, unknown>> }
  >;
  runtimeConfig: Record<
    string,
    { config: Record<string, unknown>; rev: number }
  >;
  tools: Record<string, { enabled: boolean; name: string }[]>;
}

interface WorkerRuntimeState {
  workers: Record<
    string,
    {
      approval: { level: string };
      channels: { configs: Record<string, Record<string, unknown>> };
      workspace: { files: Record<string, { content: string }> };
    }
  >;
}

/** 拓扑里的一行 Worker，以及点开后右侧详情的标题。 */
interface WorkerRow {
  heading: string;
  row: RegExp;
}

const ALPHA_LEAD: WorkerRow = {
  heading: 'alpha-lead 团队负责人',
  row: /^A alpha-lead 负责人/,
};
const CODER: WorkerRow = { heading: 'coder 成员', row: /^C coder 成员/ };
const TESTER: WorkerRow = { heading: 'tester 成员', row: /^T tester 成员/ };

const RESTRICTED: Account[] = ['operator', 'viewer'];
const LEVEL: Record<Account, number> = { admin: 3, operator: 2, viewer: 1 };

async function statuses(route: string): Promise<number[]> {
  const entries = await mockRequests({ route });
  return entries.map((entry) => entry.status);
}

/** 打开「团队与Agent」并返回右侧「详情」面板。 */
async function openTeamAgents(page: Page): Promise<Locator> {
  await openAs(page, 'admin', '/console/resources/team-agents');
  await expect(
    page.getByRole('heading', { name: '团队与Agent', level: 1 }),
  ).toBeVisible({ timeout: 90_000 });
  return page.getByRole('region', { name: '详情' });
}

async function reloadTeamAgents(page: Page): Promise<Locator> {
  await page.reload();
  await expect(
    page.getByRole('heading', { name: '团队与Agent', level: 1 }),
  ).toBeVisible({ timeout: 90_000 });
  return page.getByRole('region', { name: '详情' });
}

async function selectAlphaTeam(page: Page, detail: Locator): Promise<void> {
  await page.getByRole('button', { name: /^A alpha\s/ }).click();
  await expect(detail.getByRole('textbox', { name: '团队名称' })).toHaveValue(
    'Alpha 团队',
  );
}

async function selectCoder(page: Page, detail: Locator): Promise<void> {
  await page.getByRole('button', { name: /^C coder 成员/ }).click();
  await expect(
    detail.getByRole('heading', { name: 'coder 成员' }),
  ).toBeVisible();
}

/** 以指定账号打开「团队与Agent」并返回右侧「详情」面板。 */
async function openTeamAgentsAs(
  page: Page,
  account: Account,
): Promise<Locator> {
  await openAs(page, account, '/console/resources/team-agents');
  await expect(
    page.getByRole('heading', { name: '团队与Agent', level: 1 }),
  ).toBeVisible({ timeout: 90_000 });
  return page.getByRole('region', { name: '详情' });
}

async function selectWorker(
  page: Page,
  detail: Locator,
  worker: WorkerRow,
): Promise<void> {
  await page.getByRole('button', { name: worker.row }).click();
  await expect(
    detail.getByRole('heading', { name: worker.heading }),
  ).toBeVisible();
}

/** 点 Worker 详情里的一张资源卡，返回它打开的弹窗。 */
async function openCard(
  page: Page,
  detail: Locator,
  title: string,
): Promise<Locator> {
  await detail.getByRole('button', { name: title, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: title, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeCard(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: '关闭弹窗' }).click();
  await expect(dialog).toBeHidden();
}

async function writeSummary(): Promise<string[]> {
  const writes = await mockWriteRequests();
  return writes.map((entry) => `${entry.method} ${entry.path}`);
}

function teamList(page: Page): Locator {
  return page.getByRole('region', { name: '团队列表' });
}

function alphaMembers(page: Page): Locator {
  return page.getByRole('list', { name: 'alpha 成员' });
}

/** surface 驱动的配置面（OpenClaw 等）页脚的「rev rev-N · 已生效 / 待生效」。 */
function surfaceRev(dialog: Locator): Locator {
  return dialog.getByText(/rev rev-\d+/);
}

/** 在 surface 驱动的配置面里点「保存改动」，等页脚版本号变成 `rev`。 */
async function saveSurface(dialog: Locator, rev: string): Promise<void> {
  const save = dialog.getByRole('button', { name: '保存改动' });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(surfaceRev(dialog)).toContainText(`rev ${rev} ·`);
  await expect(save).toBeDisabled();
}

/** 团队与 Worker 两张表（`resources` 里其余是计时、流水号之类的运行期数据）。 */
async function teamsAndWorkers(): Promise<
  Pick<ResourcesState, 'teams' | 'workers'>
> {
  const resources = await mockState<ResourcesState>('resources');
  return { teams: resources.teams, workers: resources.workers };
}

/** alpha-lead 各配置面在后端存的内容，用来比对「被拒之后一字未变」。 */
async function alphaLeadConfig(): Promise<Record<string, unknown>> {
  const resources = await mockState<ResourcesState>('resources');
  const config = await mockState<WorkerConfigState>('workerConfig');
  const runtime = await mockState<WorkerRuntimeState>('workerRuntime');
  const worker = runtime.workers['alpha-lead'];
  return {
    approval: worker?.approval,
    channels: worker?.channels.configs,
    codingCli: config.codingCli['alpha-lead'],
    files: worker?.workspace.files,
    runtimeConfig: config.runtimeConfig['alpha-lead'],
    tools: config.tools['alpha-lead'],
    worker: resources.workers['alpha-lead'],
  };
}

test.describe('配置保存后生效 · 团队与Agent', () => {
  test('TA-01 团队设置：改描述、心跳间隔并关掉成员互 @ 后保存，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectAlphaTeam(page, detail);
    await detail.getByRole('textbox', { name: '描述' }).fill('验收改过的描述');
    await detail.getByRole('textbox', { name: /^心跳间隔/ }).fill('15m');
    const peerMentions = detail.getByRole('switch', { name: /^peerMentions/ });
    await expect(peerMentions).toBeChecked();
    await peerMentions.click();
    await detail.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText('团队 "alpha" 更新成功')).toBeVisible();
    expect(await statuses('teams.update')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectAlphaTeam(page, detail);
    await expect(detail.getByRole('textbox', { name: '描述' })).toHaveValue(
      '验收改过的描述',
    );
    await expect(
      detail.getByRole('textbox', { name: /^心跳间隔/ }),
    ).toHaveValue('15m');
    await expect(
      detail.getByRole('switch', { name: /^peerMentions/ }),
    ).not.toBeChecked();
    // 没改的字段保持原值。
    await expect(
      detail.getByRole('textbox', { name: /^空闲超时/ }),
    ).toHaveValue('720m');

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.teams.alpha).toMatchObject({
      description: '验收改过的描述',
      heartbeatEvery: '15m',
      peerMentions: false,
      teamName: 'Alpha 团队',
      workerIdleTimeout: '720m',
      subagentModel: 'qwen3-max',
    });
    // 只发了这一次团队更新。
    expect(await statuses('teams.update')).toEqual([200]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-02 Worker 环境变量：新增一项后保存，刷新后仍在，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectCoder(page, detail);
    const entry = detail.getByRole('button', { name: /^环境变量与网关/ });
    await expect(entry).toContainText('0 个变量');
    await entry.click();
    const dialog = page.getByRole('dialog', { name: '环境变量与网关' });
    await dialog.getByRole('button', { name: '添加环境变量' }).click();
    await dialog.getByRole('textbox', { name: '变量名 1' }).fill('E2E_FLAG');
    await dialog.getByRole('textbox', { name: '变量值 1' }).fill('on');
    await dialog.getByRole('button', { name: '保存环境变量' }).click();
    await expect.poll(() => statuses('workers.update')).toEqual([200]);
    await expect(dialog.getByRole('paragraph').first()).toContainText(
      '1 个变量',
    );

    detail = await reloadTeamAgents(page);
    await selectCoder(page, detail);
    await expect(
      detail.getByRole('button', { name: /^环境变量与网关/ }),
    ).toContainText('1 个变量');
    await detail.getByRole('button', { name: /^环境变量与网关/ }).click();
    const reopened = page.getByRole('dialog', { name: '环境变量与网关' });
    await expect(
      reopened.getByRole('textbox', { name: '变量名 1' }),
    ).toHaveValue('E2E_FLAG');
    await expect(
      reopened.getByRole('textbox', { name: '变量值 1' }),
    ).toHaveValue('on');

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.workers.coder?.env).toEqual({ E2E_FLAG: 'on' });
    expect(pageErrors).toEqual([]);
  });

  test('TA-03 Worker 模型：换 Provider 与模型别名后保存，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectCoder(page, detail);
    const model = detail.getByRole('region', { name: '模型' });
    await expect(model).toContainText('qwen3-max');
    await expect(model).toContainText('provider: qwen');
    await model.getByRole('button', { name: '编辑模型' }).click();
    const dialog = page.getByRole('dialog', { name: '编辑模型 - coder' });
    await dialog.getByRole('combobox', { name: 'Provider' }).click();
    await page.getByRole('option', { name: 'onboarding-manager' }).click();
    await dialog.getByRole('combobox', { name: '请求模型别名' }).click();
    await page.getByRole('option', { name: 'gpt-4o', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(model).toContainText('gpt-4o');
    await expect(model).toContainText('provider: onboarding-manager');
    expect(await statuses('workers.update')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectCoder(page, detail);
    const reloaded = detail.getByRole('region', { name: '模型' });
    await expect(reloaded).toContainText('gpt-4o');
    await expect(reloaded).toContainText('provider: onboarding-manager');

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.workers.coder).toMatchObject({
      model: 'gpt-4o',
      modelProvider: 'onboarding-manager',
    });
    expect(pageErrors).toEqual([]);
  });

  test('TA-04a Worker 运行配置（QwenPaw）：Shell 超时 60 改成 90 保存，配置版本 rev-1 变 rev-2，刷新后仍是 90，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, '运行配置');
    const timeout = dialog.getByRole('spinbutton', { name: 'Shell 超时' });
    await expect(timeout).toHaveValue('60');
    await expect(dialog.getByText(/^配置版本/)).toContainText('rev-1');
    const save = dialog.getByRole('button', { name: '保存改动' });
    await expect(save).toBeDisabled();

    await timeout.fill('90');
    await expect(dialog.getByText('已改 1 项')).toBeVisible();
    await save.click();
    await expect(dialog.getByText('已保存——重启后生效')).toBeVisible();
    await expect(dialog.getByText(/^配置版本/)).toContainText('rev-2');
    await expect(dialog.getByText('已改 1 项')).toHaveCount(0);
    await expect(save).toBeDisabled();
    // QwenPaw 的运行配置面板没有回滚入口（原版同样没有）。
    await expect(dialog.getByRole('button', { name: /回滚/ })).toHaveCount(0);
    expect(await statuses('workerConfig.runtimeConfig.put')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, '运行配置');
    await expect(
      dialog.getByRole('spinbutton', { name: 'Shell 超时' }),
    ).toHaveValue('90');
    await expect(dialog.getByText(/^配置版本/)).toContainText('rev-2');
    // 没改的字段保持原值。
    await expect(
      dialog.getByRole('spinbutton', { name: '最大输入长度' }),
    ).toHaveValue('131072');

    const config = await mockState<WorkerConfigState>('workerConfig');
    expect(config.runtimeConfig['alpha-lead']).toMatchObject({
      config: { max_input_length: 131_072, shell_command_timeout: 90 },
      rev: 2,
    });
    // 只发了这一次保存。
    expect(await statuses('workerConfig.runtimeConfig.put')).toEqual([200]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-04b Worker 运行配置（OpenClaw）：默认模型 gpt 改成 gpt-4o 保存，rev-1 变 rev-2，刷新后仍是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, CODER);
    let dialog = await openCard(page, detail, '运行配置');
    await dialog.getByRole('tab', { name: '模型', exact: true }).click();
    const model = dialog.getByRole('textbox', { name: 'Default model' });
    await expect(model).toHaveValue('gpt');
    await expect(surfaceRev(dialog)).toHaveText('rev rev-1 · 已生效');

    await model.fill('gpt-4o');
    await expect(dialog.getByText('已改 1 项')).toBeVisible();
    await saveSurface(dialog, 'rev-2');
    await expect(dialog.getByText('已保存', { exact: true })).toBeVisible();
    await expect(surfaceRev(dialog)).toHaveText('rev rev-2 · 已生效');
    await expect(dialog.getByText('已改 1 项')).toHaveCount(0);
    expect(await statuses('workerConfig.memberConfig.put')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, CODER);
    dialog = await openCard(page, detail, '运行配置');
    await dialog.getByRole('tab', { name: '模型', exact: true }).click();
    await expect(
      dialog.getByRole('textbox', { name: 'Default model' }),
    ).toHaveValue('gpt-4o');
    await expect(surfaceRev(dialog)).toHaveText('rev rev-2 · 已生效');
    // 可回滚的版本只记在保存时那次打开的面板里，刷新后没有可回滚的（原版同样）。
    await expect(
      dialog.getByRole('button', { name: '回滚到上次写入' }),
    ).toBeDisabled();

    const config = await mockState<WorkerConfigState>('workerConfig');
    expect(config.memberConfig.coder).toMatchObject({
      rev: 'rev-2',
      values: { models: { default: 'gpt-4o', retry_max: 3 } },
    });
    expect(await statuses('workerConfig.memberConfig.rollback')).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-04c Worker 运行配置（OpenClaw）：保存后点「回滚到上次写入」，值回到 gpt，版本前进到 rev-3，刷新后仍是回滚后的值，后端一致', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, CODER);
    let dialog = await openCard(page, detail, '运行配置');
    await dialog.getByRole('tab', { name: '模型', exact: true }).click();
    const model = dialog.getByRole('textbox', { name: 'Default model' });
    const rollback = dialog.getByRole('button', { name: '回滚到上次写入' });
    await expect(model).toHaveValue('gpt');
    // 还没写过，没有可回滚的版本。
    await expect(rollback).toBeDisabled();

    await model.fill('gpt-4o');
    await saveSurface(dialog, 'rev-2');
    await expect(rollback).toBeEnabled();
    await rollback.click();
    await expect(model).toHaveValue('gpt');
    await expect(surfaceRev(dialog)).toHaveText('rev rev-3 · 已生效');
    // 回滚本身也是一次写入，回滚前的版本进了可回滚列表（原版同样），按钮仍可点。
    await expect(rollback).toBeEnabled();
    expect(await statuses('workerConfig.memberConfig.put')).toEqual([200]);
    expect(await statuses('workerConfig.memberConfig.rollback')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, CODER);
    dialog = await openCard(page, detail, '运行配置');
    await dialog.getByRole('tab', { name: '模型', exact: true }).click();
    await expect(
      dialog.getByRole('textbox', { name: 'Default model' }),
    ).toHaveValue('gpt');
    await expect(surfaceRev(dialog)).toHaveText('rev rev-3 · 已生效');

    const config = await mockState<WorkerConfigState>('workerConfig');
    expect(config.memberConfig.coder).toMatchObject({
      rev: 'rev-3',
      values: { models: { default: 'gpt', retry_max: 3 } },
    });
    expect(pageErrors).toEqual([]);
  });

  test('TA-05a Worker MCP 分配：多勾一个 MCP 服务器后保存，声明列表 2 个变 3 个，刷新后仍在，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    await expect(
      detail.getByRole('button', { name: 'MCP', exact: true }),
    ).toContainText('2 个声明 server');
    let dialog = await openCard(page, detail, 'MCP');
    await dialog.getByRole('button', { name: '编辑分配' }).click();
    const assign = page.getByRole('dialog', { name: 'MCP 分配 — alpha-lead' });
    await assign.getByRole('button', { name: /个 MCP 服务器已选择/ }).click();
    const picker = page.getByRole('dialog', { name: '选择 MCP 服务器' });
    await picker.getByRole('button', { name: /^flaky-search/ }).click();
    await picker.getByRole('button', { name: '确定 (3 个)' }).click();
    await assign.getByRole('button', { name: '保存', exact: true }).click();
    await expect(assign).toBeHidden();
    await expect(dialog.getByRole('paragraph').first()).toContainText(
      '3 个声明 server',
    );
    await expect(
      dialog.getByRole('listitem').filter({ hasText: 'flaky-search' }),
    ).toContainText(
      /声明\s*http\s*http:\/\/mcp-unreachable\.internal:8080\/mcp/,
    );
    expect(await statuses('workers.update')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    await expect(
      detail.getByRole('button', { name: 'MCP', exact: true }),
    ).toContainText('3 个声明 server');
    dialog = await openCard(page, detail, 'MCP');
    await expect(
      dialog.getByRole('listitem').filter({ hasText: 'flaky-search' }),
    ).toContainText(
      /声明\s*http\s*http:\/\/mcp-unreachable\.internal:8080\/mcp/,
    );
    // 原有的两个还在。
    await expect(
      dialog.getByRole('listitem').filter({ hasText: 'ctx7' }),
    ).toContainText(/声明\s*http\s*http:\/\/mcp/);

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.workers['alpha-lead']?.mcpServers).toEqual([
      {
        name: 'github',
        transport: 'sse',
        url: 'https://mcp.example.com/github/sse',
      },
      { name: 'ctx7', transport: 'http', url: 'http://mcp' },
      {
        name: 'flaky-search',
        transport: 'http',
        url: 'http://mcp-unreachable.internal:8080/mcp',
      },
    ]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-05b Worker 工具：打开 browser 的启用开关（切换即保存），刷新后仍是开，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, '工具');
    const browser = dialog.getByRole('switch', {
      name: '启用 browser',
      exact: true,
    });
    await expect(browser).not.toBeChecked();
    await browser.click();
    await expect(browser).toBeChecked();
    await expect
      .poll(() => statuses('workerConfig.tools.patch'))
      .toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, '工具');
    await expect(
      dialog.getByRole('switch', { name: '启用 browser', exact: true }),
    ).toBeChecked();
    // 没动的工具保持原样。
    await expect(
      dialog.getByRole('switch', { name: '启用 web_search', exact: true }),
    ).not.toBeChecked();
    await expect(
      dialog.getByRole('switch', { name: '启用 read_file', exact: true }),
    ).toBeChecked();

    const config = await mockState<WorkerConfigState>('workerConfig');
    const enabled = Object.fromEntries(
      (config.tools['alpha-lead'] ?? []).map((tool) => [
        tool.name,
        tool.enabled,
      ]),
    );
    expect(enabled).toEqual({
      browser: true,
      execute_shell_command: true,
      read_file: true,
      spawn_subagent: true,
      web_search: false,
      write_file: true,
    });
    expect(await statuses('workerConfig.tools.patch')).toEqual([200]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-05c Worker 技能分配：多勾一个技能后保存，提示已保存并重启 Worker，刷新后 2 项变 3 项，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    await expect(
      detail.getByRole('button', { name: '技能', exact: true }),
    ).toContainText('2 项');
    let dialog = await openCard(page, detail, '技能');
    const webSearch = dialog.getByRole('checkbox', { name: /^web-search/ });
    await expect(webSearch).not.toBeChecked();
    await webSearch.click();
    await dialog.getByRole('button', { name: '保存分配' }).click();
    await expect(dialog.getByText('已保存（3 个技能）')).toBeVisible();
    await expect(page.getByText('Worker "alpha-lead" 更新成功')).toBeVisible();
    expect(await statuses('workers.update')).toEqual([200]);
    // 原版行为：保存技能分配后会重启该 Worker。
    expect(await statuses('workers.restart')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    await expect(
      detail.getByRole('button', { name: '技能', exact: true }),
    ).toContainText('3 项');
    dialog = await openCard(page, detail, '技能');
    await expect(
      dialog.getByRole('checkbox', { name: /^web-search/ }),
    ).toBeChecked();
    await expect(
      dialog.getByRole('checkbox', { name: /^deploy-checklist/ }),
    ).not.toBeChecked();

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.workers['alpha-lead']?.skills).toEqual([
      'coding-cli',
      'web-research',
      'web-search',
    ]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-05d Worker 频道：把 QQ 的 App ID 从 123 改成 456 保存，提示读回验证通过，刷新后仍是 456，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, '频道');
    await dialog.getByRole('button', { name: 'QQ', exact: true }).click();
    const appId = dialog.getByRole('textbox', { name: 'App ID *' });
    await expect(appId).toHaveValue('123');
    await appId.fill('456');
    await dialog.getByRole('button', { name: '保存（热加载免重启）' }).click();
    await expect(
      dialog.getByText('已保存 · 读回验证通过 · MinIO 基线已收敛'),
    ).toBeVisible();
    expect(await statuses('workerRuntime.channels.update')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, '频道');
    await dialog.getByRole('button', { name: 'QQ', exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: 'App ID *' })).toHaveValue(
      '456',
    );
    // 没改的字段保持原值。
    await expect(dialog.getByRole('checkbox', { name: '启用' })).toBeChecked();

    const runtime = await mockState<WorkerRuntimeState>('workerRuntime');
    const channels = runtime.workers['alpha-lead']?.channels.configs;
    expect(channels?.qq).toEqual({
      app_id: '456',
      client_secret: 's3cret',
      enabled: true,
    });
    // 其他频道没被这次保存带着改。
    expect(channels?.matrix).toEqual({ enabled: true });
    expect(await statuses('workerRuntime.channels.update')).toEqual([200]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-05e Worker 审批模式：从自动改成严格后应用，刷新后仍是严格，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, '审批模式');
    await expect(dialog.getByText('当前模式: 自动（AUTO）')).toBeVisible();
    await dialog.getByText('严格模式', { exact: true }).click();
    await dialog.getByRole('button', { name: '应用: 严格模式' }).click();
    await expect(dialog.getByText('当前模式: 严格（STRICT）')).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: '应用: 严格模式' }),
    ).toHaveCount(0);
    expect(await statuses('workerRuntime.approval.update')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, '审批模式');
    await expect(dialog.getByText('当前模式: 严格（STRICT）')).toBeVisible();

    const runtime = await mockState<WorkerRuntimeState>('workerRuntime');
    expect(runtime.workers['alpha-lead']?.approval.level).toBe('STRICT');
    expect(await statuses('workerRuntime.approval.update')).toEqual([200]);
    expect(pageErrors).toEqual([]);
  });

  test('TA-05f Worker Coding CLI：给 Qwen Code 填语音模型后保存配置，刷新后仍在，后端存下且密钥没被掩码覆盖', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, 'Coding CLI');
    await dialog.getByRole('button', { name: '编辑 Qwen Code 配置' }).click();
    const voice = dialog.getByRole('textbox', { name: '语音模型' });
    await expect(voice).toHaveValue('');
    await voice.fill('paraformer-v2');
    await dialog.getByRole('button', { name: '保存配置' }).click();
    await expect(dialog.getByText('已保存', { exact: true })).toBeVisible();
    expect(await statuses('workerConfig.codingCli.settings.put')).toEqual([
      200,
    ]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, 'Coding CLI');
    await dialog.getByRole('button', { name: '编辑 Qwen Code 配置' }).click();
    await expect(dialog.getByRole('textbox', { name: '语音模型' })).toHaveValue(
      'paraformer-v2',
    );
    await expect(dialog.getByRole('combobox', { name: '模型名' })).toHaveValue(
      'qwen3-coder-plus',
    );

    const config = await mockState<WorkerConfigState>('workerConfig');
    expect(
      config.codingCli['alpha-lead']?.settings['qwen-code']?.settings,
    ).toEqual({
      model: { name: 'qwen3-coder-plus' },
      // 页面回传的是掩码 `***`，后端保留真实密钥。
      security: { auth: { apiKey: 'sk-mock-qwen-code' } },
      voiceModel: 'paraformer-v2',
    });
    expect(pageErrors).toEqual([]);
  });

  test('TA-05g Worker 工作区文件：改 notes.txt 的内容后保存，刷新后仍是新内容，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, '工作区文件');
    await dialog.getByRole('button', { name: /^notes\.txt/ }).click();
    const editor = dialog.getByRole('textbox', { name: '编辑 notes.txt' });
    await expect(editor).toHaveValue('todo: 清理旧的校验工具函数\n');
    await editor.fill('验收改过的笔记\n');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog.getByText('已保存', { exact: true })).toBeVisible();
    expect(await statuses('workerRuntime.workspaceFiles.write')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, '工作区文件');
    await dialog.getByRole('button', { name: /^notes\.txt/ }).click();
    await expect(
      dialog.getByRole('textbox', { name: '编辑 notes.txt' }),
    ).toHaveValue('验收改过的笔记\n');

    const runtime = await mockState<WorkerRuntimeState>('workerRuntime');
    const files = runtime.workers['alpha-lead']?.workspace.files;
    expect(files?.['notes.txt']?.content).toBe('验收改过的笔记\n');
    // 别的文件没被动。
    expect(files?.['agent.json']?.content).toBe(
      '{"name":"alpha-lead","runtime":"qwenpaw"}',
    );
    expect(pageErrors).toEqual([]);
  });

  test('TA-05h Worker LLM 调优：最大重试次数 5 改成 7 保存，刷新后仍是 7，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    let dialog = await openCard(page, detail, 'LLM 调优');
    const retries = dialog.getByRole('spinbutton', { name: '最大重试次数' });
    await expect(retries).toHaveValue('5');
    await retries.fill('7');
    await dialog.getByRole('button', { name: '保存改动' }).click();
    await expect(
      dialog.getByText('已保存（启动期参数需重建容器生效）'),
    ).toBeVisible();
    expect(await statuses('workers.update')).toEqual([200]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, ALPHA_LEAD);
    dialog = await openCard(page, detail, 'LLM 调优');
    await expect(
      dialog.getByRole('spinbutton', { name: '最大重试次数' }),
    ).toHaveValue('7');
    // 没填的项仍是空（继承团队默认）。
    await expect(
      dialog.getByRole('spinbutton', { name: '退避基数（秒）' }),
    ).toHaveValue('');

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.workers['alpha-lead']).toMatchObject({
      llmMaxRetries: '7',
      model: 'qwen3-coder-plus',
    });
    expect(pageErrors).toEqual([]);
  });

  test('TA-05i Worker 配置面（OpenClaw surface）：MCP、工具、审批模式、技能各改一项并保存，刷新后都是新值，后端存下', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectWorker(page, detail, CODER);

    let dialog = await openCard(page, detail, 'MCP');
    const mcp = dialog.getByRole('switch', { name: 'MCP enabled' });
    await expect(mcp).not.toBeChecked();
    await mcp.click();
    await saveSurface(dialog, 'rev-2');
    await closeCard(dialog);

    dialog = await openCard(page, detail, '工具');
    await expect(
      dialog.getByRole('combobox', { name: 'Tool profile' }),
    ).toHaveText('standard');
    await dialog.getByRole('combobox', { name: 'Tool profile' }).click();
    await page.getByRole('option', { name: 'full', exact: true }).click();
    await saveSurface(dialog, 'rev-3');
    await closeCard(dialog);

    dialog = await openCard(page, detail, '审批模式');
    await expect(
      dialog.getByRole('combobox', { name: 'Approval mode' }),
    ).toHaveText('smart');
    await dialog.getByRole('combobox', { name: 'Approval mode' }).click();
    await page.getByRole('option', { name: 'manual', exact: true }).click();
    await saveSurface(dialog, 'rev-4');
    await closeCard(dialog);

    // 这一项要重启才生效，放最后改：保存后页脚从「已生效」变「待生效」。
    dialog = await openCard(page, detail, '技能');
    const autoload = dialog.getByRole('switch', { name: 'Autoload skills' });
    await expect(autoload).toBeChecked();
    await autoload.click();
    await saveSurface(dialog, 'rev-5');
    await expect(surfaceRev(dialog)).toHaveText('rev rev-5 · 待生效');
    await expect(
      dialog.getByRole('button', { name: '立即重启' }),
    ).toBeVisible();
    await closeCard(dialog);
    expect(await statuses('workerConfig.memberConfig.put')).toEqual([
      200, 200, 200, 200,
    ]);

    detail = await reloadTeamAgents(page);
    await selectWorker(page, detail, CODER);
    dialog = await openCard(page, detail, 'MCP');
    await expect(
      dialog.getByRole('switch', { name: 'MCP enabled' }),
    ).toBeChecked();
    await expect(surfaceRev(dialog)).toHaveText('rev rev-5 · 待生效');
    await closeCard(dialog);
    dialog = await openCard(page, detail, '工具');
    await expect(
      dialog.getByRole('combobox', { name: 'Tool profile' }),
    ).toHaveText('full');
    // 同一组里没改的字段保持原值。
    await expect(
      dialog.getByRole('textbox', { name: 'Denied tools 第 1 行' }),
    ).toHaveValue('browser');
    await closeCard(dialog);
    dialog = await openCard(page, detail, '审批模式');
    await expect(
      dialog.getByRole('combobox', { name: 'Approval mode' }),
    ).toHaveText('manual');
    await closeCard(dialog);
    dialog = await openCard(page, detail, '技能');
    await expect(
      dialog.getByRole('switch', { name: 'Autoload skills' }),
    ).not.toBeChecked();

    const config = await mockState<WorkerConfigState>('workerConfig');
    expect(config.memberConfig.coder).toMatchObject({
      rev: 'rev-5',
      values: {
        mcp: { enabled: true },
        // 没碰「运行配置」里的模型。
        models: { default: 'gpt', retry_max: 3 },
        security: { approval: 'manual' },
        skills: { autoload: false },
        tools: { deny: ['browser'], profile: 'full' },
      },
    });
    expect(pageErrors).toEqual([]);
  });

  test.fixme('TA-05j Worker 频道（OpenClaw surface）：改一项后保存，刷新后仍是新值，后端存下', () => {
    // 原因：coder（OpenClaw）的「频道」配置面里只有 Enabled、Allow from 两项，都显示
    //   「复合结构，暂不支持编辑」，没有可改的控件，「保存改动」始终不可点。模拟后端给
    //   这一组的字段路径都带通配（`channels.*.enabled`、`channels.*.allow_from`），
    //   原版 `runtime-config-panel.tsx` 对带 `*` 的字段同样一律只读展示，所以不是
    //   转写偏差，而是这份模拟数据下没有可保存的东西。
    // 前置：模拟后端的 OpenClaw surface 在「频道」分组里提供一个不带通配的字段。
    // 步骤：admin → 团队与Agent → coder → 频道 → 改该字段 → 保存改动 → 刷新 → 再打开。
    // 期望：页脚版本号前进一位；刷新后仍是新值；`PUT …/members/coder/config` 返回 200；
    //   后端 `workerConfig.memberConfig.coder.values.channels` 是新值。
  });

  test('TA-06 团队成员：在团队设置里加一名成员后保存，成员 4 名变 5 名，刷新后仍在，该 Worker 不再出现在「未归属团队的 Worker」里', async ({
    page,
    pageErrors,
  }) => {
    let detail = await openTeamAgents(page);
    await selectAlphaTeam(page, detail);
    const header = page.getByTestId('team-topology-header');
    await expect(header).toContainText('4 名成员');
    await expect(header).toContainText('就绪 3/4');
    await page
      .getByRole('button', { name: '未归属团队的 Worker（4）' })
      .click();
    await expect(
      teamList(page).getByRole('button', { name: /scout$/ }),
    ).toBeVisible();

    await detail.getByRole('combobox', { name: '添加成员' }).click();
    await page.getByRole('option', { name: /^scout/ }).click();
    await expect(
      detail.getByRole('button', { name: '移除 scout' }),
    ).toBeVisible();
    const save = detail.getByRole('button', { name: '保存成员' });
    await save.click();
    await expect(page.getByText('团队 "alpha" 更新成功')).toBeVisible();
    expect(await statuses('teams.update')).toEqual([200]);
    await expect(header).toContainText('5 名成员');
    await expect(header).toContainText('就绪 4/5');
    await expect(
      alphaMembers(page).getByRole('button', { name: /^S scout 成员/ }),
    ).toBeVisible();
    await expect(save).toBeDisabled();

    detail = await reloadTeamAgents(page);
    await selectAlphaTeam(page, detail);
    await expect(page.getByTestId('team-topology-header')).toContainText(
      '5 名成员',
    );
    await expect(
      alphaMembers(page).getByRole('button', { name: /^S scout 成员/ }),
    ).toBeVisible();
    await expect(alphaMembers(page).getByRole('listitem')).toHaveCount(5);
    await expect(
      detail.getByRole('button', { name: '移除 scout' }),
    ).toBeVisible();
    // 左侧团队行的「成员」不含 Leader：3 变 4。
    await expect(
      teamList(page).getByRole('button', { name: /^A alpha\s/ }),
    ).toContainText('成员 4');
    await page
      .getByRole('button', { name: '未归属团队的 Worker（3）' })
      .click();
    await expect(
      teamList(page).getByRole('button', { name: /night-owl$/ }),
    ).toBeVisible();
    await expect(
      teamList(page).getByRole('button', { name: /scout$/ }),
    ).toHaveCount(0);

    const resources = await mockState<ResourcesState>('resources');
    expect(resources.workers.scout).toMatchObject({
      role: 'worker',
      team: 'alpha',
    });
    const alpha = Object.entries(resources.workers)
      .filter(([, worker]) => worker.team === 'alpha')
      .map(([name, worker]) => `${name}:${worker.role}`)
      .toSorted();
    expect(alpha).toEqual([
      'alpha-lead:team_leader',
      'coder:worker',
      'reviewer:worker',
      'scout:worker',
      'tester:worker',
    ]);
    expect(await statuses('teams.update')).toEqual([200]);
    expect(pageErrors).toEqual([]);
  });
});

for (const account of RESTRICTED) {
  const denied = (action: string): string =>
    `权限等级 ${LEVEL[account]} 不允许 "${action}" 操作`;

  test.describe(`只读权限 · 团队与Agent · ${account}`, () => {
    test(`TA-07a ${account} 团队与Agent：没有 Manager 分组、行内「拉起就绪」、删除团队、删除 Worker，千锻不可点，运行配置只读，后端不变`, async ({
      page,
      pageErrors,
    }) => {
      const before = await teamsAndWorkers();
      const detail = await openTeamAgentsAs(page, account);

      // 左侧列表：只有团队，没有 Manager 分组。
      await expect(
        teamList(page).getByRole('button', { name: /^A alpha\s/ }),
      ).toBeVisible();
      await expect(
        teamList(page).getByText('Managers', { exact: true }),
      ).toHaveCount(0);
      await expect(
        teamList(page).getByRole('button', { name: /Manager/ }),
      ).toHaveCount(0);

      // 拓扑：休眠中的成员行内没有「拉起就绪」，千锻入口不可点。
      await selectAlphaTeam(page, detail);
      await expect(
        alphaMembers(page).getByRole('button', { name: /^R reviewer 成员/ }),
      ).toContainText('休眠中');
      await expect(
        page.getByRole('button', { name: '拉起就绪', exact: true }),
      ).toHaveCount(0);
      const millforge = page.getByRole('button', { name: '千锻', exact: true });
      await expect(millforge).toBeDisabled();
      await expect(millforge).toHaveAttribute(
        'title',
        '千锻注入需管理员（L1）权限',
      );

      // 危险区：只有一句说明，没有删除按钮。
      await detail.getByRole('button', { name: '危险区' }).click();
      await expect(
        detail.getByText('删除团队需要管理员（L1）权限。'),
      ).toBeVisible();
      await expect(detail.getByRole('button', { name: /删除/ })).toHaveCount(0);

      // Worker 详情：没有「删除」；运行配置整面只读。
      await selectWorker(page, detail, ALPHA_LEAD);
      await expect(
        detail.getByRole('button', { name: '休眠', exact: true }),
      ).toBeVisible();
      await expect(detail.getByRole('button', { name: /删除/ })).toHaveCount(0);
      let dialog = await openCard(page, detail, '运行配置');
      await expect(
        dialog.getByText(
          '只读：运行配置需要 L1 写权限（团队 Leader / 策略限制）',
        ),
      ).toBeVisible();
      const timeout = dialog.getByRole('spinbutton', { name: 'Shell 超时' });
      await expect(timeout).toHaveValue('60');
      await expect(timeout).toBeDisabled();
      await expect(
        dialog.getByRole('button', { name: '保存改动' }),
      ).toBeDisabled();
      await closeCard(dialog);

      // 环境变量：不给编辑入口。
      dialog = await openCard(page, detail, '环境变量与网关');
      await expect(
        dialog.getByText('当前 Controller 或账号不支持编辑环境变量。'),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: '添加环境变量' }),
      ).toHaveCount(0);
      await closeCard(dialog);

      // surface 驱动的配置面（OpenClaw）同样只读。
      await selectWorker(page, detail, CODER);
      dialog = await openCard(page, detail, 'MCP');
      await expect(
        dialog.getByText('只读：团队 Leader 或策略限制'),
      ).toBeVisible();
      await expect(
        dialog.getByRole('switch', { name: 'MCP enabled' }),
      ).toBeDisabled();
      await expect(
        dialog.getByRole('button', { name: '保存改动' }),
      ).toBeDisabled();

      expect(await writeSummary()).toEqual([]);
      expect(await teamsAndWorkers()).toEqual(before);
      expect(pageErrors).toEqual([]);
    });

    test(`TA-07b ${account} 团队与Agent：保存团队设置、保存成员、创建团队、创建 Agent、改 Worker 模型都被服务端拒绝并提示失败，刷新后页面与后端都是原样`, async ({
      page,
      pageErrors,
    }) => {
      const before = await teamsAndWorkers();
      let detail = await openTeamAgentsAs(page, account);
      await selectAlphaTeam(page, detail);

      // 团队设置：改描述后保存。
      await detail
        .getByRole('textbox', { name: '描述' })
        .fill('只读账号试图改描述');
      await detail.getByRole('button', { name: '保存', exact: true }).click();
      await expect(
        page.getByText(`团队 "alpha" 更新失败: ${denied('update')}`),
      ).toBeVisible();
      await expect(detail.getByRole('alert')).toHaveText(denied('update'));
      expect(await statuses('teams.update')).toEqual([403]);

      // 团队成员：加一名后保存。
      await detail.getByRole('combobox', { name: '添加成员' }).click();
      await page.getByRole('option', { name: /^scout/ }).click();
      await detail.getByRole('button', { name: '保存成员' }).click();
      await expect.poll(() => statuses('teams.update')).toEqual([403, 403]);
      await expect(page.getByTestId('team-topology-header')).toContainText(
        '4 名成员',
      );

      // 创建团队：弹窗留在原处。
      await page.getByRole('button', { name: '创建团队', exact: true }).click();
      const createTeam = page.getByRole('dialog', { name: '创建团队' });
      await createTeam.getByPlaceholder('team-name').fill('ro-team');
      await createTeam
        .getByRole('combobox')
        .filter({ hasText: '选择 Leader' })
        .click();
      await page.getByRole('option', { name: /^night-owl/ }).click();
      await createTeam
        .getByRole('button', { name: '创建', exact: true })
        .click();
      await expect(
        page.getByText(`团队 "ro-team" 创建失败: ${denied('create')}`),
      ).toBeVisible();
      await expect(createTeam).toBeVisible();
      expect(await statuses('teams.create')).toEqual([403]);
      await createTeam
        .getByRole('button', { name: '取消', exact: true })
        .click();
      await expect(createTeam).toBeHidden();

      // 创建 Agent：弹窗留在原处。
      await page
        .getByRole('button', { name: '创建 Agent', exact: true })
        .click();
      const createWorker = page.getByRole('dialog', { name: '创建 Worker' });
      await createWorker.getByPlaceholder('worker-name').fill('ro-worker');
      await createWorker
        .getByRole('button', { name: '创建', exact: true })
        .click();
      await expect(
        page.getByText(`Worker "ro-worker" 创建失败: ${denied('create')}`),
      ).toBeVisible();
      await expect(createWorker).toBeVisible();
      expect(await statuses('workers.create')).toEqual([403]);
      await createWorker
        .getByRole('button', { name: '取消', exact: true })
        .click();
      await expect(createWorker).toBeHidden();

      // Worker 模型：弹窗里报错并留在原处。
      await selectWorker(page, detail, ALPHA_LEAD);
      await detail
        .getByRole('region', { name: '模型' })
        .getByRole('button', { name: '编辑模型' })
        .click();
      const edit = page.getByRole('dialog', { name: '编辑模型 - alpha-lead' });
      await edit.getByRole('combobox', { name: '请求模型别名' }).fill('gpt-4o');
      await edit.getByRole('button', { name: '保存', exact: true }).click();
      await expect(edit.getByRole('alert')).toContainText(denied('update'));
      await expect(
        page.getByText(`Worker "alpha-lead" 更新失败: ${denied('update')}`),
      ).toBeVisible();
      await expect(edit).toBeVisible();
      expect(await statuses('workers.update')).toEqual([403]);

      detail = await reloadTeamAgents(page);
      await selectAlphaTeam(page, detail);
      await expect(detail.getByRole('textbox', { name: '描述' })).toHaveValue(
        '前端与后端交付小队',
      );
      await expect(page.getByTestId('team-topology-header')).toContainText(
        '4 名成员',
      );
      await expect(alphaMembers(page).getByRole('listitem')).toHaveCount(4);
      await expect(
        teamList(page).getByRole('button', { name: /ro-team/ }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: '未归属团队的 Worker（4）' }),
      ).toBeVisible();
      await selectWorker(page, detail, ALPHA_LEAD);
      await expect(detail.getByRole('region', { name: '模型' })).toContainText(
        'qwen3-coder-plus',
      );

      expect(await teamsAndWorkers()).toEqual(before);
      expect(pageErrors).toEqual([]);
    });

    test(`TA-07c ${account} Worker 休眠与审批模式：按服务端级别放行（operator 生效，viewer 被拒且后端不变）`, async ({
      page,
      pageErrors,
    }) => {
      const allowed = account === 'operator';
      const status = allowed ? 200 : 403;
      const sleepToast = allowed
        ? 'Worker "tester" 已休眠'
        : `Worker "tester" 休眠失败: ${denied('sleep')}`;
      const phaseText = allowed ? '休眠中' : '运行中';
      const modeText = allowed
        ? '当前模式: 严格（STRICT）'
        : '当前模式: 自动（AUTO）';

      let detail = await openTeamAgentsAs(page, account);
      await selectWorker(page, detail, TESTER);
      await expect(
        alphaMembers(page).getByRole('button', { name: TESTER.row }),
      ).toContainText('运行中');
      await detail.getByRole('button', { name: '休眠', exact: true }).click();
      await expect(page.getByText(sleepToast)).toBeVisible();
      await expect(
        alphaMembers(page).getByRole('button', { name: TESTER.row }),
      ).toContainText(phaseText);
      expect(await statuses('workers.sleep')).toEqual([status]);

      await selectWorker(page, detail, ALPHA_LEAD);
      let dialog = await openCard(page, detail, '审批模式');
      await expect(dialog.getByText('当前模式: 自动（AUTO）')).toBeVisible();
      await dialog.getByText('严格模式', { exact: true }).click();
      await dialog.getByRole('button', { name: '应用: 严格模式' }).click();
      await expect
        .poll(() => statuses('workerRuntime.approval.update'))
        .toEqual([status]);
      await expect(dialog.getByText(modeText)).toBeVisible();
      await expect(
        dialog.getByText('无权限设置该级别（L2 不能设 OFF；team leader 只读）'),
      ).toHaveCount(allowed ? 0 : 1);

      detail = await reloadTeamAgents(page);
      await expect(
        alphaMembers(page).getByRole('button', { name: TESTER.row }),
      ).toContainText(phaseText);
      await selectWorker(page, detail, ALPHA_LEAD);
      dialog = await openCard(page, detail, '审批模式');
      await expect(dialog.getByText(modeText)).toBeVisible();

      const resources = await mockState<ResourcesState>('resources');
      expect(resources.workers.tester?.phase).toBe(
        allowed ? 'Sleeping' : 'Running',
      );
      const runtime = await mockState<WorkerRuntimeState>('workerRuntime');
      expect(runtime.workers['alpha-lead']?.approval.level).toBe(
        allowed ? 'STRICT' : 'AUTO',
      );
      expect(pageErrors).toEqual([]);
    });

    test(`TA-07d ${account} Worker 配置面：工具、技能、频道、LLM 调优、工作区文件、Coding CLI 的保存都被服务端拒绝并提示，后端一字未变`, async ({
      page,
      pageErrors,
    }) => {
      const before = await alphaLeadConfig();
      const detail = await openTeamAgentsAs(page, account);
      await selectWorker(page, detail, ALPHA_LEAD);

      // 工具：开关弹回，并整面转只读。
      let dialog = await openCard(page, detail, '工具');
      const browser = dialog.getByRole('switch', {
        name: '启用 browser',
        exact: true,
      });
      await browser.click();
      await expect(
        dialog.getByText('当前角色仅可查看工具设置，不能修改。'),
      ).toBeVisible();
      await expect(browser).not.toBeChecked();
      await expect(browser).toBeDisabled();
      expect(await statuses('workerConfig.tools.patch')).toEqual([403]);
      await closeCard(dialog);

      // 技能：保存被拒，也不会去重启 Worker。
      dialog = await openCard(page, detail, '技能');
      await dialog.getByRole('checkbox', { name: /^web-search/ }).click();
      await dialog.getByRole('button', { name: '保存分配' }).click();
      await expect(
        page.getByText(`Worker "alpha-lead" 更新失败: ${denied('update')}`),
      ).toBeVisible();
      expect(await statuses('workers.update')).toEqual([403]);
      expect(await statuses('workers.restart')).toEqual([]);
      await closeCard(dialog);

      // 频道：表单留着并显示拒绝原因。
      dialog = await openCard(page, detail, '频道');
      await dialog.getByRole('button', { name: 'QQ', exact: true }).click();
      await dialog.getByRole('textbox', { name: 'App ID *' }).fill('456');
      await dialog
        .getByRole('button', { name: '保存（热加载免重启）' })
        .click();
      await expect(
        dialog.getByText(`保存失败：${denied('update')}`),
      ).toBeVisible();
      expect(await statuses('workerRuntime.channels.update')).toEqual([403]);
      await closeCard(dialog);

      // LLM 调优。
      dialog = await openCard(page, detail, 'LLM 调优');
      await dialog.getByRole('spinbutton', { name: '最大重试次数' }).fill('7');
      await dialog.getByRole('button', { name: '保存改动' }).click();
      await expect(dialog.getByText(/API Error 403:/)).toContainText(
        denied('update').replaceAll('"', String.raw`\"`),
      );
      expect(await statuses('workers.update')).toEqual([403, 403]);
      await closeCard(dialog);

      // 工作区文件。
      dialog = await openCard(page, detail, '工作区文件');
      await dialog.getByRole('button', { name: /^notes\.txt/ }).click();
      await dialog
        .getByRole('textbox', { name: '编辑 notes.txt' })
        .fill('只读账号试图改文件\n');
      await dialog.getByRole('button', { name: '保存', exact: true }).click();
      await expect(
        dialog.getByText(
          '该 Controller 暂不支持在线编辑工作区文件，可下载后离线修改。',
        ),
      ).toBeVisible();
      expect(await statuses('workerRuntime.workspaceFiles.write')).toEqual([
        403,
      ]);
      await closeCard(dialog);

      // Coding CLI：被拒后整面转只读。
      dialog = await openCard(page, detail, 'Coding CLI');
      await dialog.getByRole('button', { name: '编辑 Qwen Code 配置' }).click();
      await dialog
        .getByRole('textbox', { name: '语音模型' })
        .fill('paraformer-v2');
      await dialog.getByRole('button', { name: '保存配置' }).click();
      await expect(
        dialog.getByText('当前角色仅可查看，不能修改编码 CLI', { exact: true }),
      ).toBeVisible();
      await expect(
        dialog.getByText('当前角色仅可查看，不能修改编码 CLI。'),
      ).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: '保存配置' }),
      ).toBeDisabled();
      expect(await statuses('workerConfig.codingCli.settings.put')).toEqual([
        403,
      ]);

      expect(await alphaLeadConfig()).toEqual(before);
      expect(pageErrors).toEqual([]);
    });
  });
}

test.describe('只读权限 · 团队与Agent · MCP 分配', () => {
  test('TA-07e operator Worker MCP 分配：有「编辑分配」入口，保存被服务端拒绝，弹窗留在原处并显示原因，后端不变', async ({
    page,
    pageErrors,
  }) => {
    const before = await teamsAndWorkers();
    const detail = await openTeamAgentsAs(page, 'operator');
    await selectWorker(page, detail, ALPHA_LEAD);
    const dialog = await openCard(page, detail, 'MCP');
    await dialog.getByRole('button', { name: '编辑分配' }).click();
    const assign = page.getByRole('dialog', { name: 'MCP 分配 — alpha-lead' });
    await assign.getByRole('button', { name: /个 MCP 服务器已选择/ }).click();
    const picker = page.getByRole('dialog', { name: '选择 MCP 服务器' });
    await picker.getByRole('button', { name: /^flaky-search/ }).click();
    await picker.getByRole('button', { name: '确定 (3 个)' }).click();
    await assign.getByRole('button', { name: '保存', exact: true }).click();
    await expect(
      assign.getByText('权限等级 2 不允许 "update" 操作'),
    ).toBeVisible();
    await expect(assign).toBeVisible();
    expect(await statuses('workers.update')).toEqual([403]);
    await assign.getByRole('button', { name: '取消', exact: true }).click();
    await expect(assign).toBeHidden();
    await expect(dialog.getByRole('paragraph').first()).toContainText(
      '2 个声明 server',
    );

    expect(await teamsAndWorkers()).toEqual(before);
    expect(pageErrors).toEqual([]);
  });

  test('TA-07f viewer Worker MCP：能看声明列表，没有「编辑分配」入口，不发任何写请求', async ({
    page,
    pageErrors,
  }) => {
    const detail = await openTeamAgentsAs(page, 'viewer');
    await selectWorker(page, detail, ALPHA_LEAD);
    const dialog = await openCard(page, detail, 'MCP');
    await expect(
      dialog.getByRole('listitem').filter({ hasText: 'ctx7' }),
    ).toContainText(/声明\s*http\s*http:\/\/mcp/);
    await expect(dialog.getByRole('button', { name: '刷新' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '编辑分配' })).toHaveCount(
      0,
    );
    expect(await writeSummary()).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('只读权限 · 团队与Agent · 管理员对照', () => {
  test('TA-07g admin 团队与Agent：同样的位置有 Manager 分组、「拉起就绪」、可点的千锻、删除团队、删除 Worker，运行配置可改（证明 TA-07a 的隐藏确实来自级别）', async ({
    page,
    pageErrors,
  }) => {
    const detail = await openTeamAgents(page);
    await expect(
      teamList(page).getByText('Managers', { exact: true }),
    ).toBeVisible();
    await expect(
      teamList(page).getByRole('button', { name: /^default Manager/ }),
    ).toBeVisible();

    await selectAlphaTeam(page, detail);
    await expect(
      page.getByRole('button', { name: '拉起就绪', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: '千锻', exact: true }),
    ).toBeEnabled();
    await detail.getByRole('button', { name: '危险区' }).click();
    await expect(
      detail.getByRole('button', { name: '删除团队', exact: true }),
    ).toBeVisible();
    await expect(
      detail.getByText('删除团队需要管理员（L1）权限。'),
    ).toHaveCount(0);

    await selectWorker(page, detail, ALPHA_LEAD);
    await expect(
      detail.getByRole('button', { name: '删除', exact: true }),
    ).toBeVisible();
    let dialog = await openCard(page, detail, '运行配置');
    await expect(
      dialog.getByRole('spinbutton', { name: 'Shell 超时' }),
    ).toBeEnabled();
    await expect(
      dialog.getByText(
        '只读：运行配置需要 L1 写权限（团队 Leader / 策略限制）',
      ),
    ).toHaveCount(0);
    await closeCard(dialog);
    dialog = await openCard(page, detail, 'MCP');
    await expect(
      dialog.getByRole('button', { name: '编辑分配' }),
    ).toBeVisible();

    expect(await writeSummary()).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
