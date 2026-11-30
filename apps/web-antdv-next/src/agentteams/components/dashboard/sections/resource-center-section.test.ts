import type { SkillEntry } from '@/lib/skill-center-types';

import type { FakeOptions, FakeServer } from './skills/skills-test-server';

import { defineComponent, h } from 'vue';

import SectionErrorBoundary from '@/components/dashboard/section-error-boundary.vue';
import {
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import ResourceCenterSection from './resource-center-section.vue';
import {
  button,
  buttons,
  clean,
  DEPLOY,
  mountWithServer,
  NACOS_CONFIG,
  setFiles,
  skillZip,
  unmountAll,
  waitFor,
} from './skills/skills-test-server';

// 「技能」页整页用例：真实 hooks + 真实接口层，只把 fetch 换成有状态的假服务端
// （语义照模拟服务实测，见 `skills/skills-test-server.ts`）。验的是「保存后实际
// 生效」——写操作成功后查询失效并重新读取，界面显示的是服务端的新状态；以及
// 只读 / 可操作 / 管理员三种等级下界面门控一致（原版这一页没有任何前端门控，
// 拒绝由服务端 403 给出）。

const SKILLS = '/api/agentteams/skills';
const MCPS = '/api/agentteams/mcps';
const LATER = '2026-11-30T09:00:00.000Z';

afterEach(unmountAll);

const dialog = () => must('[role="dialog"]');
const dialogText = () => clean(dialog());
const dialogGone = () => query('[role="dialog"]') === null;
const alertDialog = () => must('[role="alertdialog"]');

function rows(): HTMLElement[] {
  return queryAll('tbody tr');
}

function firstCell(row: Element): string {
  const cell = row.querySelector('td');
  return cell ? clean(cell) : '';
}

function row(name: string): HTMLElement {
  const found = rows().find((el) => firstCell(el) === name);
  if (!found) throw new Error(`找不到行：${name}`);
  return found;
}

function cells(name: string): string[] {
  return [...row(name).querySelectorAll('td')].map((el) => clean(el));
}

function rowNames(): string[] {
  return rows().map((el) => firstCell(el));
}

function rowButtons(name: string): HTMLButtonElement[] {
  return [...row(name).querySelectorAll<HTMLButtonElement>('button')];
}

function rowAction(name: string, index: number): HTMLButtonElement {
  const found = rowButtons(name)[index];
  if (!found) throw new Error(`找不到 ${name} 的第 ${index} 个操作按钮`);
  return found;
}

const searchBox = () =>
  must<HTMLInputElement>('input[placeholder="搜索技能..."]');
const sourceSelect = () => must<HTMLSelectElement>('select');

function field(placeholder: string): HTMLInputElement {
  return must<HTMLInputElement>(
    `[role="dialog"] input[placeholder="${placeholder}"]`,
  );
}

function selectFile(file: File): void {
  setFiles(must<HTMLInputElement>('[role="dialog"] input[type="file"]'), file);
}

function render(options: FakeOptions = {}) {
  return mountWithServer(ResourceCenterSection, {}, options);
}

async function renderLoaded(options: FakeOptions = {}) {
  const page = await render(options);
  await waitFor(
    () => rowNames().includes('github-mcp') && rowNames().length > 2,
    '技能与 MCP 行出现',
  );
  return page;
}

function skillQueries(server: FakeServer): string[] {
  return server.sent
    .filter((r) => r.method === 'GET' && r.path === SKILLS)
    .map((r) => r.search);
}

/** 打开上传弹窗 → 选文件 → 解析预览 → 点「上传」。 */
async function uploadPackage(file: File): Promise<void> {
  userClick(button('上传技能'));
  await waitFor(() => !dialogGone(), '上传弹窗打开');
  selectFile(file);
  await settle(0);
  userClick(button('解析预览', dialog()));
  await waitFor(() => !button('上传', dialog()).disabled, '上传按钮可用');
  userClick(button('上传', dialog()));
}

async function openDistribute(name: string): Promise<void> {
  userClick(rowAction(name, 0));
  await waitFor(() => !dialogGone(), '分发弹窗打开');
  await waitFor(
    () => buttons('coder(openclaw)', dialog()).length === 1,
    'Worker 列表出现',
  );
}

async function openNacos(): Promise<void> {
  userClick(button('配置 Nacos'));
  await waitFor(() => !dialogGone(), 'Nacos 弹窗打开');
  await settle();
}

describe('技能页：列表', () => {
  it('标题与描述；技能行（名称 / 描述 / 来源徽标 / 文件数）后面跟 MCP 行；首屏请求第 1 页、每页 20', async () => {
    const { server } = await renderLoaded();

    expect(clean(must('h1'))).toBe('技能');
    expect(document.body.textContent).toContain(
      '浏览、管理和分配团队可用的技能',
    );
    expect(queryAll('thead th').map((el) => clean(el))).toEqual([
      '技能名称',
      '描述',
      '来源',
      '文件数',
      '操作',
    ]);

    expect(rowNames()).toEqual([
      'deploy-checklist',
      'nacos-code-review',
      'release-notes',
      'web-search',
      'github-mcp',
      'filesystem-sse',
    ]);
    expect(cells('deploy-checklist').slice(0, 4)).toEqual([
      'deploy-checklist',
      '发布前检查清单',
      '自定义',
      '3',
    ]);
    expect(cells('nacos-code-review').slice(0, 4)).toEqual([
      'nacos-code-review',
      '代码评审规范',
      'corp-nacos',
      '2',
    ]);
    expect(cells('web-search').slice(0, 4)).toEqual([
      'web-search',
      '联网搜索',
      '内置',
      '0',
    ]);
    expect(cells('github-mcp')).toEqual([
      'github-mcp',
      'https://gateway.example/mcp-servers/github/mcp',
      'MCP',
      '—',
      'streaminghttp',
    ]);
    expect(cells('filesystem-sse')[4]).toBe('sse');

    expect(skillQueries(server)).toEqual(['page=1&pageSize=20']);
    expect(server.count('GET', MCPS)).toBe(1);
    // 总数不超过一页：不显示分页条。
    expect(document.body.textContent).not.toContain('上一页');
    expect(server.writes()).toEqual([]);
  });

  it('Nacos 技能没有别名时来源徽标显示「Nacos」', async () => {
    await renderLoaded({
      skills: [
        {
          name: 'plain-nacos',
          description: '',
          source: 'nacos',
          createdAt: LATER,
          updatedAt: LATER,
          fileCount: 1,
        },
      ],
    });
    expect(cells('plain-nacos')[2]).toBe('Nacos');
  });

  it('操作按钮按来源：自定义 4 个（分发 / 详情 / 编辑 / 删除），Nacos 与内置只有分发 / 详情，MCP 行没有按钮', async () => {
    await renderLoaded();
    expect(rowButtons('deploy-checklist')).toHaveLength(4);
    expect(rowButtons('release-notes')).toHaveLength(4);
    expect(rowButtons('nacos-code-review')).toHaveLength(2);
    expect(rowButtons('web-search')).toHaveLength(2);
    expect(rowButtons('github-mcp')).toHaveLength(0);
    expect(rowAction('deploy-checklist', 0).title).toBe('分发到 Worker');
    expect(rowAction('deploy-checklist', 3).className).toContain(
      'text-destructive',
    );
  });

  it('搜索：关键字带到服务端并回到第 1 页，MCP 行按名称 / 地址在本地过滤；都搜不到显示「没有匹配的技能」', async () => {
    const { server } = await renderLoaded();

    typeInto(searchBox(), 'github');
    await waitFor(
      () => rowNames().join(',') === 'github-mcp',
      '只剩匹配的 MCP 行',
    );
    expect(skillQueries(server).at(-1)).toBe(
      'search=github&page=1&pageSize=20',
    );

    typeInto(searchBox(), 'FileSystem');
    await waitFor(
      () => rowNames().join(',') === 'filesystem-sse',
      '按地址匹配 MCP',
    );

    typeInto(searchBox(), 'deploy');
    await waitFor(
      () => rowNames().join(',') === 'deploy-checklist',
      '只剩匹配的技能',
    );

    typeInto(searchBox(), '查无此项');
    await waitFor(() => query('[role="status"]') !== null, '空态出现');
    const empty = must('[role="status"]');
    expect(clean(empty)).toBe('没有匹配的技能');
    expect(empty.querySelector('button')).toBeNull();
    expect(query('table')).toBeNull();
  });

  it('来源筛选：带 source 重新请求并回到第 1 页；MCP 行不受来源筛选影响', async () => {
    const { server } = await renderLoaded();
    expect([...sourceSelect().options].map((el) => clean(el))).toEqual([
      '全部',
      '内置',
      '自定义',
      'Nacos',
    ]);

    sourceSelect().value = 'nacos';
    sourceSelect().dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(
      () =>
        rowNames().join(',') === 'nacos-code-review,github-mcp,filesystem-sse',
      '只剩 Nacos 技能与 MCP 行',
    );
    expect(skillQueries(server).at(-1)).toBe('source=nacos&page=1&pageSize=20');

    sourceSelect().value = 'all';
    sourceSelect().dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => rowNames().length === 6, '回到全部');
    expect(skillQueries(server).at(-1)).toBe('page=1&pageSize=20');
  });

  it('分页：超过 20 条才显示；上一页 / 下一页的禁用条件与请求页码；改搜索词回到第 1 页', async () => {
    const many: SkillEntry[] = Array.from({ length: 25 }, (_, i) => ({
      name: `skill-${String(i + 1).padStart(2, '0')}`,
      description: `第 ${i + 1} 个`,
      source: 'custom',
      createdAt: LATER,
      updatedAt: LATER,
      fileCount: 1,
    }));
    const { server } = await render({ mcps: [], skills: many });
    await waitFor(() => rowNames().length === 20, '第 1 页 20 行');

    expect(document.body.textContent).toContain('共 25 项，第 1/2 页');
    expect(button('上一页').disabled).toBe(true);
    expect(button('下一页').disabled).toBe(false);

    userClick(button('下一页'));
    await waitFor(() => rowNames().length === 5, '第 2 页 5 行');
    expect(rowNames()[0]).toBe('skill-21');
    expect(skillQueries(server).at(-1)).toBe('page=2&pageSize=20');
    expect(document.body.textContent).toContain('共 25 项，第 2/2 页');
    expect(button('下一页').disabled).toBe(true);
    expect(button('上一页').disabled).toBe(false);

    userClick(button('上一页'));
    await waitFor(() => rowNames()[0] === 'skill-01', '回到第 1 页');

    userClick(button('下一页'));
    await waitFor(() => rowNames()[0] === 'skill-21', '再到第 2 页');
    typeInto(searchBox(), 'skill-0');
    await waitFor(() => rowNames().length === 9, '搜索结果');
    expect(skillQueries(server).at(-1)).toBe(
      'search=skill-0&page=1&pageSize=20',
    );
    expect(document.body.textContent).not.toContain('上一页');
  });

  it('什么都没有：空态「暂无技能」带说明与「上传技能」按钮，点它打开上传弹窗', async () => {
    await render({ mcps: [], skills: [] });
    await waitFor(() => query('[role="status"]') !== null, '空态出现');
    const empty = must('[role="status"]');
    expect(clean(empty)).toContain('暂无技能');
    expect(clean(empty)).toContain('技能可以从本地包上传，也可以下发给 Worker');
    expect(query('table')).toBeNull();

    userClick(button('上传技能', empty));
    await waitFor(() => !dialogGone(), '上传弹窗打开');
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('上传技能包');
  });

  it('技能列表读取失败：显示错误框与服务端原因，表格（含 MCP 行）、空态、分页都不显示', async () => {
    const page = await render();
    await waitFor(() => rowNames().length === 6, '首屏');
    page.server.replyOnce(
      (req) => req.method === 'GET' && req.path === SKILLS,
      () => Response.json({ error: 'controller down' }, { status: 502 }),
    );
    typeInto(searchBox(), 'x');
    await waitFor(
      () => document.body.textContent?.includes('获取技能列表失败') === true,
      '错误框出现',
    );
    expect(document.body.textContent).toContain(
      'API Error 502: {"error":"controller down"}',
    );
    expect(query('table')).toBeNull();
    expect(query('[role="status"]')).toBeNull();

    // 换一个查询条件、读取成功后恢复。
    typeInto(searchBox(), '');
    await waitFor(() => rowNames().length === 6, '恢复');
    expect(document.body.textContent).not.toContain('获取技能列表失败');
  });

  it('两个「刷新」：页头的只重新读取 MCP 列表；工具栏的重新读取技能并连带 MCP 列表', async () => {
    const { server } = await renderLoaded();
    const [header, toolbar] = buttons('刷新');
    if (!header || !toolbar) throw new Error('应有两个刷新按钮');

    userClick(header);
    await waitFor(() => server.count('GET', MCPS) === 2, 'MCP 重新读取');
    await settle(30);
    expect(server.count('GET', SKILLS)).toBe(1);

    await waitFor(() => !toolbar.disabled, '工具栏刷新可点');
    userClick(toolbar);
    await waitFor(
      () =>
        server.count('GET', SKILLS) === 2 && server.count('GET', MCPS) === 3,
      '技能与 MCP 都重新读取',
    );
  });

  it('刷新后显示的是服务端当前数据（别处新增 / 删除的技能）', async () => {
    const { server } = await renderLoaded();
    server.state.skills.delete('release-notes');
    server.state.skills.set('added-elsewhere', {
      ...DEPLOY,
      name: 'added-elsewhere',
      description: '别处加的',
    });
    const toolbar = buttons('刷新')[1];
    if (!toolbar) throw new Error('找不到工具栏刷新');
    userClick(toolbar);
    await waitFor(() => rowNames().includes('added-elsewhere'), '新行出现');
    expect(rowNames()).not.toContain('release-notes');
  });
});

describe('技能页：上传', () => {
  it('上传新技能包：成功后弹窗关闭，列表重新读取并出现服务端落库的那一行', async () => {
    const { server } = await renderLoaded();
    await uploadPackage(skillZip('incident-runbook', '故障处置手册'));

    await waitFor(() => rowNames().includes('incident-runbook'), '新行出现');
    expect(cells('incident-runbook').slice(0, 4)).toEqual([
      'incident-runbook',
      '故障处置手册',
      '自定义',
      '2',
    ]);
    await waitFor(dialogGone, '上传弹窗关闭');

    const posts = server.sent.filter((r) => r.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.path).toBe(SKILLS);
    expect(posts[0]?.form?.file.name).toBe('incident-runbook.zip');
    expect(posts[0]?.form?.overwrite).toBe(false);
    expect(server.state.skills.get('incident-runbook')?.source).toBe('custom');
    // 自定义技能的新行带编辑 / 删除。
    expect(rowButtons('incident-runbook')).toHaveLength(4);
  });

  it('上传成功由页面关掉弹窗后，再次打开仍带着上一次选的文件与预览（原版行为）', async () => {
    await renderLoaded();
    await uploadPackage(skillZip('incident-runbook', '故障处置手册'));
    await waitFor(dialogGone, '上传弹窗关闭');

    userClick(button('上传技能'));
    await waitFor(() => !dialogGone(), '上传弹窗再次打开');
    expect(dialogText()).toContain('incident-runbook.zip');
    expect(dialogText()).toContain('故障处置手册');
    expect(button('上传', dialog()).disabled).toBe(false);
  });

  it('同名冲突：弹出确认，「覆盖上传」后列表显示覆盖后的描述与文件数', async () => {
    const { server } = await renderLoaded();
    await uploadPackage(skillZip('deploy-checklist', '新版发布清单'));

    await waitFor(() => query('[role="alertdialog"]') !== null, '冲突确认');
    expect(clean(alertDialog())).toContain(
      '技能 deploy-checklist 已存在（版本 1.2.0）。',
    );
    // 还没覆盖：服务端与列表都是旧值，上传弹窗还开着。
    expect(server.state.skills.get('deploy-checklist')?.description).toBe(
      '发布前检查清单',
    );
    expect(cells('deploy-checklist')[1]).toBe('发布前检查清单');
    expect(dialogGone()).toBe(false);

    userClick(button('覆盖上传', alertDialog()));
    await waitFor(
      () => cells('deploy-checklist')[1] === '新版发布清单',
      '列表显示新描述',
    );
    expect(cells('deploy-checklist')[3]).toBe('2');
    await waitFor(dialogGone, '上传弹窗关闭');

    const posts = server.sent.filter((r) => r.method === 'POST');
    expect(posts.map((r) => r.form?.overwrite)).toEqual([false, true]);
  });

  it('冲突确认点「取消」：不覆盖，服务端与列表不变，上传弹窗保留', async () => {
    const { server } = await renderLoaded();
    await uploadPackage(skillZip('deploy-checklist', '新版发布清单'));
    await waitFor(() => query('[role="alertdialog"]') !== null, '冲突确认');

    userClick(must('[role="alertdialog"] [data-slot="alert-dialog-cancel"]'));
    await waitFor(() => query('[role="alertdialog"]') === null, '确认框关闭');
    expect(server.sent.filter((r) => r.method === 'POST')).toHaveLength(1);
    expect(cells('deploy-checklist')[1]).toBe('发布前检查清单');
    expect(dialogGone()).toBe(false);
  });

  it('与 Nacos 技能同名：确认覆盖后服务端 403，错误框只有状态码（原因在接口层丢失，原版行为），列表不变', async () => {
    const { server } = await renderLoaded();
    await uploadPackage(skillZip('nacos-code-review', '想覆盖 Nacos 技能'));
    await waitFor(() => query('[role="alertdialog"]') !== null, '冲突确认');
    userClick(button('覆盖上传', alertDialog()));

    await waitFor(() => dialogText().includes('上传技能失败'), '错误框出现');
    expect(clean(must('[role="dialog"] .text-red-700'))).toBe(
      '上传技能失败: 403',
    );
    expect(server.state.skills.get('nacos-code-review')?.source).toBe('nacos');
    expect(cells('nacos-code-review')[1]).toBe('代码评审规范');
  });

  it('文件不是合法的技能包：解析预览给出原因，「上传」保持禁用，不发请求', async () => {
    const { server } = await renderLoaded();
    userClick(button('上传技能'));
    await waitFor(() => !dialogGone(), '上传弹窗打开');
    selectFile(new File(['not a zip'], 'broken.zip'));
    await settle(0);
    userClick(button('解析预览', dialog()));
    await waitFor(
      () => query('[role="dialog"] .text-red-700') !== null,
      '解析错误出现',
    );
    expect(button('上传', dialog()).disabled).toBe(true);
    expect(server.writes()).toEqual([]);
  });
});

describe('技能页：编辑', () => {
  it('改描述与版本后保存：只提交改动的字段，弹窗关闭，列表与详情显示服务端的新值', async () => {
    const { server } = await renderLoaded();
    const mcpReads = server.count('GET', MCPS);

    userClick(rowAction('deploy-checklist', 2));
    await waitFor(() => !dialogGone(), '编辑弹窗打开');
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('编辑技能');
    const name = must<HTMLInputElement>('[role="dialog"] input[disabled]');
    expect(name.value).toBe('deploy-checklist');
    expect(field('输入技能描述...').value).toBe('发布前检查清单');
    expect(field('例如: 1.0.0').value).toBe('1.2.0');

    typeInto(field('输入技能描述...'), '上线前逐项确认');
    typeInto(field('例如: 1.0.0'), '2.0.0');
    await settle(0);
    userClick(button('保存', dialog()));

    await waitFor(
      () => cells('deploy-checklist')[1] === '上线前逐项确认',
      '列表显示新描述',
    );
    await waitFor(dialogGone, '编辑弹窗关闭');
    expect(server.writes()).toEqual([
      expect.objectContaining({
        body: { description: '上线前逐项确认', version: '2.0.0' },
        method: 'PUT',
        path: `${SKILLS}/deploy-checklist`,
      }),
    ]);
    expect(server.state.skills.get('deploy-checklist')).toMatchObject({
      description: '上线前逐项确认',
      updatedAt: LATER,
      version: '2.0.0',
    });
    // 保存成功走的是工具栏「刷新」同一条路：MCP 列表也被重新读取。
    await waitFor(() => server.count('GET', MCPS) > mcpReads, 'MCP 重新读取');

    userClick(rowAction('deploy-checklist', 1));
    await waitFor(() => !dialogGone(), '详情弹窗打开');
    expect(dialogText()).toContain('上线前逐项确认');
    expect(dialogText()).toContain('2.0.0');
  });

  it('什么都没改就点保存：不发请求，弹窗关闭并刷新列表', async () => {
    const { server } = await renderLoaded();
    const reads = server.count('GET', SKILLS);
    userClick(rowAction('deploy-checklist', 2));
    await waitFor(() => !dialogGone(), '编辑弹窗打开');
    userClick(button('保存', dialog()));
    await waitFor(dialogGone, '编辑弹窗关闭');
    await waitFor(() => server.count('GET', SKILLS) > reads, '列表重新读取');
    expect(server.writes()).toEqual([]);
  });

  it('服务端拒绝（等级 2）：错误原样显示在弹窗里，弹窗不关，列表不变', async () => {
    const { server } = await renderLoaded({ level: 2 });
    userClick(rowAction('deploy-checklist', 2));
    await waitFor(() => !dialogGone(), '编辑弹窗打开');
    typeInto(field('输入技能描述...'), '改不了');
    await settle(0);
    userClick(button('保存', dialog()));

    await waitFor(
      () => query('[role="dialog"] p.text-destructive') !== null,
      '错误出现',
    );
    expect(clean(must('[role="dialog"] p.text-destructive'))).toBe(
      String.raw`更新技能失败: 403 {"success":false,"error":"权限等级 2 不允许 \"update\" skill 操作"}`,
    );
    expect(dialogGone()).toBe(false);
    expect(field('输入技能描述...').value).toBe('改不了');
    expect(cells('deploy-checklist')[1]).toBe('发布前检查清单');
    expect(server.state.skills.get('deploy-checklist')?.description).toBe(
      '发布前检查清单',
    );
  });
});

describe('技能页：删除', () => {
  it('确认框文案；点「删除」后服务端删除、列表重新读取，该行消失', async () => {
    const { server } = await renderLoaded();
    userClick(rowAction('release-notes', 3));
    await waitFor(() => query('[role="alertdialog"]') !== null, '确认框出现');
    const text = clean(alertDialog());
    expect(text).toContain('确认删除');
    expect(text).toContain('确定要删除技能"release-notes"吗？此操作不可撤销。');
    expect(text).toContain('注意：已使用此技能的 Worker 可能受影响。');
    expect(server.writes()).toEqual([]);

    userClick(button('删除', alertDialog()));
    await waitFor(() => !rowNames().includes('release-notes'), '行消失');
    expect(server.writes()).toEqual([
      expect.objectContaining({
        method: 'DELETE',
        path: `${SKILLS}/release-notes`,
      }),
    ]);
    expect(server.state.skills.has('release-notes')).toBe(false);
    await waitFor(() => query('[role="alertdialog"]') === null, '确认框关闭');
    expect(rowNames()).toContain('deploy-checklist');
  });

  it('确认框点「取消」：不发请求，行还在', async () => {
    const { server } = await renderLoaded();
    userClick(rowAction('release-notes', 3));
    await waitFor(() => query('[role="alertdialog"]') !== null, '确认框出现');
    userClick(must('[role="alertdialog"] [data-slot="alert-dialog-cancel"]'));
    await waitFor(() => query('[role="alertdialog"]') === null, '确认框关闭');
    expect(server.writes()).toEqual([]);
    expect(rowNames()).toContain('release-notes');
  });

  it('服务端拒绝（只读账号）：确认框照常关闭、界面没有任何提示，行还在（原版行为：失败只抛出未处理的拒绝）', async () => {
    const { errorHandler, server } = await renderLoaded({ level: 1 });
    userClick(rowAction('release-notes', 3));
    await waitFor(() => query('[role="alertdialog"]') !== null, '确认框出现');
    userClick(button('删除', alertDialog()));

    await waitFor(() => errorHandler.mock.calls.length > 0, '拒绝被抛出');
    expect(errorHandler.mock.calls[0]?.[0]).toMatchObject({
      message: String.raw`删除技能失败: 403 {"success":false,"error":"权限等级 1 不允许 \"delete\" skill 操作"}`,
    });
    await waitFor(() => query('[role="alertdialog"]') === null, '确认框关闭');
    expect(rowNames()).toContain('release-notes');
    expect(server.state.skills.has('release-notes')).toBe(true);
    expect(document.body.textContent).not.toContain('删除技能失败');
  });

  it('放在页面外壳的错误边界里：这类未处理的拒绝不会把整页换成「该模块遇到了问题」', async () => {
    const Wrapped = defineComponent({
      render: () =>
        h(SectionErrorBoundary, { sectionName: '技能' }, () =>
          h(ResourceCenterSection),
        ),
    });
    const { errorHandler } = await mountWithServer(Wrapped, {}, { level: 1 });
    await waitFor(() => rowNames().includes('release-notes'), '技能行出现');
    userClick(rowAction('release-notes', 3));
    await waitFor(() => query('[role="alertdialog"]') !== null, '确认框出现');
    userClick(button('删除', alertDialog()));

    await waitFor(() => errorHandler.mock.calls.length > 0, '拒绝被抛出');
    await settle();
    expect(document.body.textContent).not.toContain('该模块遇到了问题');
    expect(clean(must('h1'))).toBe('技能');
    expect(rowNames()).toContain('release-notes');
  });
});

describe('技能页：Nacos 配置', () => {
  it('打开显示服务端配置（密码是打码值）；保存后配置重新读取，表单与同步状态反映服务端新状态，弹窗不关', async () => {
    const { server } = await renderLoaded();
    await openNacos();

    expect(field('nacos://host:port/namespace').value).toBe(
      NACOS_CONFIG.registryUrl,
    );
    expect(field('例如：公司 Nacos').value).toBe('corp-nacos');
    expect(field('public').value).toBe('public');
    expect(field('nacos').value).toBe('reader');
    expect(field('********').value).toBe('__nacos-saved__');
    expect(dialogText()).toContain('上次同步成功');
    // 模式是 Skill 注册中心：没有「API 路径前缀」一栏。
    expect(query('[role="dialog"] input[placeholder="/nacos"]')).toBeNull();
    const reads = server.count('GET', `${SKILLS}/nacos/config`);

    typeInto(field('例如：公司 Nacos'), '集团 Nacos');
    typeInto(field('public'), 'prod');
    await settle(0);
    userClick(button('保存', dialog()));

    await waitFor(
      () => server.count('GET', `${SKILLS}/nacos/config`) > reads,
      '配置重新读取',
    );
    await waitFor(
      () => !dialogText().includes('上次同步成功'),
      '同步状态被服务端清掉',
    );
    expect(server.writes()).toEqual([
      expect.objectContaining({
        body: {
          registryUrl: NACOS_CONFIG.registryUrl,
          namespace: 'prod',
          alias: '集团 Nacos',
          protocol: 'http',
          apiPrefix: '/nacos',
          mode: 'skills',
          username: 'reader',
          password: '__nacos-saved__',
        },
        method: 'PUT',
        path: `${SKILLS}/nacos/config`,
      }),
    ]);
    // 打码值回传：服务端保留原密码。
    expect(server.state.nacosConfig).toMatchObject({
      alias: '集团 Nacos',
      namespace: 'prod',
      password: 'stored-secret',
    });
    expect(server.state.nacosConfig?.lastSyncStatus).toBeUndefined();
    expect(dialogGone()).toBe(false);
    expect(field('例如：公司 Nacos').value).toBe('集团 Nacos');
    expect(field('public').value).toBe('prod');
    expect(button('保存', dialog()).disabled).toBe(false);

    // 关掉再开：读到的还是服务端的新值。
    userClick(button('取消', dialog()));
    await waitFor(dialogGone, 'Nacos 弹窗关闭');
    await openNacos();
    expect(field('例如：公司 Nacos').value).toBe('集团 Nacos');
    expect(field('public').value).toBe('prod');
  });

  it('从未配置：同步禁用；保存成功后配置重新读取，「同步」变为可用', async () => {
    const { server } = await renderLoaded({ nacosConfig: null });
    await openNacos();
    expect(field('nacos://host:port/namespace').value).toBe('');
    expect(button('同步', dialog()).disabled).toBe(true);
    expect(button('保存', dialog()).disabled).toBe(true);

    typeInto(field('nacos://host:port/namespace'), 'nacos://n1:8848/public');
    await settle(0);
    userClick(button('保存', dialog()));

    await waitFor(() => !button('同步', dialog()).disabled, '同步可用');
    expect(server.state.nacosConfig).toEqual({
      registryUrl: 'nacos://n1:8848/public',
      namespace: 'public',
      protocol: 'http',
      apiPrefix: '/nacos',
      mode: 'services',
    });
    expect(field('nacos://host:port/namespace').value).toBe(
      'nacos://n1:8848/public',
    );
  });

  it('地址格式不对：服务端 400 的原因显示在错误框，服务端配置不变', async () => {
    const { errorHandler, server } = await renderLoaded();
    await openNacos();
    typeInto(field('nacos://host:port/namespace'), 'http://not-nacos');
    await settle(0);
    userClick(button('保存', dialog()));

    await waitFor(
      () => dialogText().includes('更新 Nacos 配置失败'),
      '错误框出现',
    );
    expect(dialogText()).toContain(
      '更新 Nacos 配置失败: 400 {"error":"Nacos 注册中心 URL 格式无效（须为 nacos://host[:port]/namespace 格式）"}',
    );
    expect(server.state.nacosConfig?.registryUrl).toBe(
      NACOS_CONFIG.registryUrl,
    );
    expect(dialogText()).toContain('上次同步成功');
    // 原版没接住这次拒绝：除了错误框，还会抛出未处理的拒绝。
    expect(errorHandler).toHaveBeenCalledTimes(1);
  });

  it('同步：成功后技能列表与配置都重新读取，列表多出 Nacos 技能，同步时间更新', async () => {
    const { server } = await renderLoaded({
      nacosRemote: [
        { name: 'nacos-sql-audit', description: 'SQL 审核', version: '0.1.0' },
      ],
    });
    await openNacos();
    expect(dialogText()).toContain(
      new Date('2026-11-30T08:00:00.000Z').toLocaleString('zh-CN'),
    );

    userClick(button('同步', dialog()));
    await waitFor(() => rowNames().includes('nacos-sql-audit'), '新技能出现');
    expect(cells('nacos-sql-audit').slice(0, 3)).toEqual([
      'nacos-sql-audit',
      'SQL 审核',
      'corp-nacos',
    ]);
    expect(rowButtons('nacos-sql-audit')).toHaveLength(2);
    await waitFor(
      () => dialogText().includes(new Date(LATER).toLocaleString('zh-CN')),
      '同步时间更新',
    );
    expect(server.writes()).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: `${SKILLS}/nacos/sync`,
      }),
    ]);
    expect(dialogGone()).toBe(false);
  });

  it('同步被拒绝（等级 2）：界面没有任何错误提示，列表不变（原版行为：失败只抛出未处理的拒绝）', async () => {
    const { errorHandler } = await renderLoaded({
      level: 2,
      nacosRemote: [{ name: 'nacos-sql-audit', description: '', version: '1' }],
    });
    await openNacos();
    userClick(button('同步', dialog()));

    await waitFor(() => errorHandler.mock.calls.length > 0, '拒绝被抛出');
    expect(errorHandler.mock.calls[0]?.[0]).toMatchObject({
      message: expect.stringContaining('Nacos 同步失败: 403'),
    });
    expect(dialogText()).not.toContain('Nacos 同步失败');
    expect(rowNames()).not.toContain('nacos-sql-audit');
    expect(button('同步', dialog()).disabled).toBe(false);
  });
});

describe('技能页：详情与分发到 Worker', () => {
  it('详情弹窗：名称、描述、来源、版本、文件数、创建时间；点「关闭」收起', async () => {
    await renderLoaded();
    userClick(rowAction('nacos-code-review', 1));
    await waitFor(() => !dialogGone(), '详情弹窗打开');
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('nacos-code-review');
    const text = dialogText();
    expect(text).toContain('描述代码评审规范');
    expect(text).toContain('来源Nacos (corp-nacos)');
    expect(text).toContain('版本—');
    expect(text).toContain('文件数 2');
    expect(text).toContain(
      `创建时间 ${new Date('2026-11-30T08:00:00.000Z').toLocaleString('zh-CN')}`,
    );

    userClick(button('关闭', dialog()));
    await waitFor(dialogGone, '详情弹窗关闭');
  });

  it('分发自定义技能到两个 Worker：逐个上传（带各自运行时、不重启）→ 合并 spec.skills → 重启；服务端状态随之改变', async () => {
    const { server } = await renderLoaded();
    userClick(rowAction('deploy-checklist', 0));
    await waitFor(() => !dialogGone(), '分发弹窗打开');
    expect(clean(must('[data-slot="dialog-title"]'))).toBe('分发技能到 Worker');
    expect(clean(must('[role="dialog"] p.font-mono.font-medium'))).toBe(
      'deploy-checklist',
    );
    await waitFor(
      () => buttons('alpha-lead(qwenpaw)', dialog()).length === 1,
      'Worker 列表出现',
    );

    userClick(button('alpha-lead(qwenpaw)', dialog()));
    userClick(button('coder(openclaw)', dialog()));
    await settle(0);
    userClick(button('分发到 2 个 Worker', dialog()));

    await waitFor(() => buttons('完成', dialog()).length === 1, '分发结束');
    expect(dialogText()).toContain(
      '技能 "deploy-checklist" 已分发到 2 个 Worker',
    );
    expect(dialogText()).not.toContain('失败');

    expect(
      server.writes().map((r) => `${r.method} ${r.path}?${r.search}`),
    ).toEqual([
      'POST /api/agentteams/workers/alpha-lead/skills?restart=false',
      'PUT /api/agentteams/workers/alpha-lead?',
      'POST /api/agentteams/workers/coder/skills?restart=false',
      'PUT /api/agentteams/workers/coder?',
      'POST /api/agentteams/workers/alpha-lead/restart?',
      'POST /api/agentteams/workers/coder/restart?',
    ]);
    const uploads = server.sent.filter((r) => r.form);
    expect(uploads.map((r) => r.form?.runtime)).toEqual([
      'qwenpaw',
      'openclaw',
    ]);
    expect(uploads.map((r) => r.form?.file.name)).toEqual([
      'deploy-checklist.zip',
      'deploy-checklist.zip',
    ]);
    // 合并而不是覆盖：alpha-lead 原有的 coding-cli 还在。
    expect(server.state.workers.get('alpha-lead')?.skills).toEqual([
      'coding-cli',
      'deploy-checklist',
    ]);
    expect(server.state.workers.get('coder')?.skills).toEqual([
      'deploy-checklist',
    ]);
    expect(server.state.workerFiles.get('coder')).toEqual(['deploy-checklist']);
    expect(server.restarts).toEqual(['alpha-lead', 'coder']);

    userClick(button('完成', dialog()));
    await waitFor(dialogGone, '分发弹窗关闭');
  });

  it('分发 Nacos 技能：自定义下载端点也能取到，不走 Nacos 回退', async () => {
    const { server } = await renderLoaded();
    await openDistribute('nacos-code-review');
    userClick(button('coder(openclaw)', dialog()));
    await settle(0);
    userClick(button('分发到 1 个 Worker', dialog()));
    await waitFor(() => buttons('完成', dialog()).length === 1, '分发结束');

    expect(server.count('GET', `${SKILLS}/nacos-code-review/download`)).toBe(1);
    expect(
      server.count('GET', `${SKILLS}/nacos/nacos-code-review/download`),
    ).toBe(0);
    expect(server.state.workers.get('coder')?.skills).toEqual([
      'nacos-code-review',
    ]);
  });

  it('分发内置技能：两个下载端点都 404，弹窗显示 Nacos 下载的错误并回到可重试状态，不写任何东西', async () => {
    const { server } = await renderLoaded();
    await openDistribute('web-search');
    userClick(button('coder(openclaw)', dialog()));
    await settle(0);
    userClick(button('分发到 1 个 Worker', dialog()));

    await waitFor(
      () => dialogText().includes('下载 Nacos 技能失败'),
      '下载错误出现',
    );
    expect(dialogText()).toContain(
      '下载 Nacos 技能失败: 404 {"error":"技能不存在"}',
    );
    expect(server.count('GET', `${SKILLS}/web-search/download`)).toBe(1);
    expect(server.count('GET', `${SKILLS}/nacos/web-search/download`)).toBe(1);
    expect(server.writes()).toEqual([]);
    expect(button('分发到 1 个 Worker', dialog()).disabled).toBe(false);
  });

  it('可操作账号（等级 2）分发：上传被 403，每个 Worker 记为失败并带原因，不改 spec、不重启', async () => {
    const { server } = await renderLoaded({ level: 2 });
    await openDistribute('deploy-checklist');
    userClick(button('alpha-lead(qwenpaw)', dialog()));
    userClick(button('coder(openclaw)', dialog()));
    await settle(0);
    userClick(button('分发到 2 个 Worker', dialog()));
    await waitFor(() => buttons('完成', dialog()).length === 1, '分发结束');

    expect(dialogText()).toContain(
      '技能 "deploy-checklist" 已分发到 0 个 Worker，2 个失败',
    );
    const failed = queryAll('[role="dialog"] .border-red-200.text-red-600');
    expect(failed.map((el) => clean(el))).toEqual([
      String.raw`alpha-lead上传技能包失败: 403 {"success":false,"error":"权限等级 2 不允许 \"update\" 操作"}`,
      String.raw`coder上传技能包失败: 403 {"success":false,"error":"权限等级 2 不允许 \"update\" 操作"}`,
    ]);
    expect(server.writes().map((r) => r.method)).toEqual(['POST', 'POST']);
    expect(server.restarts).toEqual([]);
    expect(server.state.workers.get('coder')?.skills).toEqual([]);
  });
});

describe('技能页：等级门控', () => {
  // 原版 `sections/skills/**` 与 `resource-center-section.tsx` 不读 userLevel：
  // 三种等级看到的控件完全一样，只读账号点了之后由服务端 403 拒绝。
  async function controls(level: number) {
    await renderLoaded({ level });
    const toolbar = ['刷新', '配置 Nacos', '上传技能'].map((name) => ({
      disabled: buttons(name).map((el) => el.disabled),
      name,
    }));
    const perRow = rowNames().map((name) => ({
      buttons: rowButtons(name).map((el) => el.disabled),
      name,
    }));
    await openNacos();
    const nacos = ['取消', '同步', '保存'].map((name) => ({
      disabled: button(name, dialog()).disabled,
      name,
    }));
    const inputs = queryAll<HTMLInputElement>('[role="dialog"] input').map(
      (el) => el.disabled,
    );
    unmountAll();
    return { inputs, nacos, perRow, toolbar };
  }

  it('只读（1）/ 可操作（2）/ 管理员（3）看到的按钮、可用状态完全相同', async () => {
    const admin = await controls(3);
    expect(admin.toolbar).toEqual([
      { disabled: [false, false], name: '刷新' },
      { disabled: [false], name: '配置 Nacos' },
      { disabled: [false], name: '上传技能' },
    ]);
    expect(
      admin.perRow.find((r) => r.name === 'deploy-checklist')?.buttons,
    ).toEqual([false, false, false, false]);
    expect(admin.nacos).toEqual([
      { disabled: false, name: '取消' },
      { disabled: false, name: '同步' },
      { disabled: false, name: '保存' },
    ]);
    expect(admin.inputs.every((disabled) => !disabled)).toBe(true);

    expect(await controls(2)).toEqual(admin);
    expect(await controls(1)).toEqual(admin);
  });

  it('只读账号上传：服务端 403，上传弹窗显示错误（原因在接口层丢失，只剩状态码），列表不变', async () => {
    const { server } = await renderLoaded({ level: 1 });
    await uploadPackage(skillZip('incident-runbook', '故障处置手册'));

    await waitFor(() => dialogText().includes('上传技能失败'), '错误框出现');
    expect(clean(must('[role="dialog"] .text-red-700'))).toBe(
      '上传技能失败: 403',
    );
    expect(dialogGone()).toBe(false);
    expect(rowNames()).not.toContain('incident-runbook');
    expect(server.state.skills.has('incident-runbook')).toBe(false);
  });

  it('只读账号保存 Nacos 配置：服务端 403 的原因显示在错误框，配置不变', async () => {
    const { server } = await renderLoaded({ level: 1 });
    await openNacos();
    typeInto(field('例如：公司 Nacos'), '改不了');
    await settle(0);
    userClick(button('保存', dialog()));

    await waitFor(
      () => dialogText().includes('更新 Nacos 配置失败'),
      '错误框出现',
    );
    expect(dialogText()).toContain(
      String.raw`更新 Nacos 配置失败: 403 {"success":false,"error":"权限等级 1 不允许 \"update\" skill.nacos.config 操作"}`,
    );
    expect(server.state.nacosConfig?.alias).toBe('corp-nacos');
  });

  it('只读账号分发：上传 403，Worker 记为失败，服务端没有任何变化', async () => {
    const { server } = await renderLoaded({ level: 1 });
    await openDistribute('deploy-checklist');
    userClick(button('coder(openclaw)', dialog()));
    await settle(0);
    userClick(button('分发到 1 个 Worker', dialog()));
    await waitFor(() => buttons('完成', dialog()).length === 1, '分发结束');

    expect(dialogText()).toContain('已分发到 0 个 Worker，1 个失败');
    expect(server.restarts).toEqual([]);
    expect(server.state.workerFiles.get('coder')).toBeUndefined();
    expect(server.state.workers.get('coder')?.skills).toEqual([]);
  });
});
