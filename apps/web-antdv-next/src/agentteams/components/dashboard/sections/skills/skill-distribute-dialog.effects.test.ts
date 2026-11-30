import type { FakeOptions, Sent } from './skills-test-server';

import {
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it } from 'vitest';

import SkillDistributeDialog from './skill-distribute-dialog.vue';
import {
  button,
  clean,
  mountWithServer,
  setFiles,
  skillZip,
  unmountAll,
  waitFor,
} from './skills-test-server';

// 真实 hooks（useWorkers / useWorkerSkills / useUploadWorkerSkill）+ 假服务端：
// 分发成功后「该 Worker 已有技能」是否随服务端的新状态刷新，以及三种半成功 /
// 失败结果各自的提示。原版 7 个用例在 `skill-distribute-dialog.test.ts`。

const WORKERS = '/api/agentteams/workers';

afterEach(unmountAll);

const dialog = () => must('[role="dialog"]');

function render(options: FakeOptions = {}) {
  return mountWithServer(SkillDistributeDialog, { dialogOpen: true }, options);
}

async function chooseWorker(name: string): Promise<void> {
  await waitFor(
    () =>
      [...must<HTMLSelectElement>('[role="dialog"] select').options].some(
        (el) => el.value === name,
      ),
    'Worker 选项出现',
  );
  const select = must<HTMLSelectElement>('[role="dialog"] select');
  select.value = name;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
}

function chooseFile(file: File): void {
  setFiles(must<HTMLInputElement>('[role="dialog"] input[type="file"]'), file);
}

function existingSkills(): string[] {
  return queryAll('[role="dialog"] [data-slot="badge"]').map((el) => clean(el));
}

function box(color: 'amber' | 'green' | 'red'): string[] {
  return queryAll(`[role="dialog"] .border-${color}-200 p`).map((el) =>
    clean(el),
  );
}

const isWrite = (req: Sent) => req.method !== 'GET';

describe('SkillDistributeDialog（真实 hooks + 假服务端）', () => {
  it('Worker 下拉来自 Worker 列表；选中后读取并显示该 Worker 已有技能（带运行时），没有技能时不显示这一栏', async () => {
    const { server } = await render({
      workerFiles: { 'alpha-lead': ['coding-cli', 'web-search'] },
    });
    await chooseWorker('alpha-lead');
    await waitFor(() => existingSkills().length === 2, '已有技能出现');
    expect(clean(dialog())).toContain('该 Worker 已有技能');
    expect(existingSkills()).toEqual(['coding-cli', 'web-search']);
    expect(
      server.sent.find((r) => r.path === `${WORKERS}/alpha-lead/skills`)
        ?.search,
    ).toBe('runtime=qwenpaw');

    await chooseWorker('coder');
    await waitFor(
      () => server.count('GET', `${WORKERS}/coder/skills`) === 1,
      '读取 coder 的技能',
    );
    await settle();
    expect(clean(dialog())).not.toContain('该 Worker 已有技能');
    expect(server.writes()).toEqual([]);
  });

  it('分发成功：上传（不带运行时、不重启）→ 读最新 spec → 合并写回 → 重启；绿色结果框，已有技能随服务端新状态刷新', async () => {
    const { errorHandler, server } = await render({
      workerFiles: { 'alpha-lead': ['coding-cli'] },
    });
    await chooseWorker('alpha-lead');
    chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
    await settle(0);
    expect(clean(dialog())).toContain('deploy-checklist.zip');
    expect(button('分发技能', dialog()).disabled).toBe(false);

    userClick(button('分发技能', dialog()));
    await waitFor(() => box('green').length > 0, '成功结果出现');
    expect(box('green')).toEqual([
      'deploy-checklist',
      '发布前检查清单',
      '技能文件已写入，等待批量重启',
    ]);

    expect(
      server.sent
        .filter((r) => isWrite(r) || r.path === `${WORKERS}/alpha-lead`)
        .map((r) => `${r.method} ${r.path}?${r.search}`),
    ).toEqual([
      `POST ${WORKERS}/alpha-lead/skills?restart=false`,
      `GET ${WORKERS}/alpha-lead?`,
      `PUT ${WORKERS}/alpha-lead?`,
      `POST ${WORKERS}/alpha-lead/restart?`,
    ]);
    const upload = server.writes()[0];
    expect(upload?.form?.file.name).toBe('deploy-checklist.zip');
    expect(upload?.form?.runtime).toBeNull();
    expect(server.writes()[1]?.body).toEqual({
      skills: ['coding-cli', 'deploy-checklist'],
    });
    expect(server.state.workers.get('alpha-lead')?.skills).toEqual([
      'coding-cli',
      'deploy-checklist',
    ]);
    expect(server.restarts).toEqual(['alpha-lead']);

    // 查询失效后重新读取：已有技能里出现刚分发的那一个。
    await waitFor(
      () => existingSkills().includes('deploy-checklist'),
      '已有技能刷新',
    );
    expect(existingSkills()).toEqual(['coding-cli', 'deploy-checklist']);
    // 弹窗不自动关闭，选择保留，可以再次分发。
    expect(query('[role="dialog"]')).not.toBeNull();
    expect(button('分发技能', dialog()).disabled).toBe(false);
    expect(errorHandler).not.toHaveBeenCalled();
  });

  it('spec.skills 里已经有这个技能：不再写 spec，照常重启', async () => {
    const { server } = await render();
    await chooseWorker('alpha-lead');
    chooseFile(skillZip('coding-cli', '命令行编码'));
    await settle(0);
    userClick(button('分发技能', dialog()));
    await waitFor(() => box('green').length > 0, '成功结果出现');

    expect(server.writes().map((r) => `${r.method} ${r.path}`)).toEqual([
      `POST ${WORKERS}/alpha-lead/skills`,
      `POST ${WORKERS}/alpha-lead/restart`,
    ]);
    expect(server.state.workers.get('alpha-lead')?.skills).toEqual([
      'coding-cli',
    ]);
  });

  it('上传中：按钮显示「上传中...」并禁用，结束后恢复', async () => {
    const { server } = await render();
    await chooseWorker('coder');
    chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
    await settle(0);
    const release = server.hold(
      (req) => req.method === 'POST' && req.path === `${WORKERS}/coder/skills`,
    );
    userClick(button('分发技能', dialog()));
    await waitFor(
      () => query('[role="dialog"] svg.animate-spin') !== null,
      '进入上传中',
    );
    expect(button('上传中...', dialog()).disabled).toBe(true);
    expect(box('green')).toEqual([]);

    release();
    await waitFor(() => box('green').length > 0, '成功结果出现');
    expect(button('分发技能', dialog()).disabled).toBe(false);
  });

  it('文件已上传但 spec.skills 写入失败：黄色提示带文件数与原因，不重启；文件确实已在 Worker 上', async () => {
    const { server } = await render();
    await chooseWorker('coder');
    chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
    await settle(0);
    server.replyOnce(
      (req) => req.method === 'PUT' && req.path === `${WORKERS}/coder`,
      () => Response.json({ error: 'controller down' }, { status: 500 }),
    );
    userClick(button('分发技能', dialog()));
    await waitFor(() => box('amber').length > 0, '部分成功提示出现');

    expect(box('amber')).toEqual([
      '技能文件已上传，但声明式分配更新失败',
      'deploy-checklist · 2 个文件',
      'API Error 500: {"error":"controller down"}',
    ]);
    expect(box('green')).toEqual([]);
    expect(server.restarts).toEqual([]);
    expect(server.state.workers.get('coder')?.skills).toEqual([]);
    await waitFor(
      () => existingSkills().includes('deploy-checklist'),
      '已有技能刷新',
    );
  });

  it('文件与 spec 都写好但重启失败：黄色提示「技能已就位，但 Worker 重启未确认」带原因', async () => {
    const { server } = await render();
    await chooseWorker('coder');
    chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
    await settle(0);
    server.replyOnce(
      (req) => req.method === 'POST' && req.path === `${WORKERS}/coder/restart`,
      () =>
        Response.json(
          { error: '重启后未能唤醒 Worker', phase: null },
          { status: 502 },
        ),
    );
    userClick(button('分发技能', dialog()));
    await waitFor(() => box('amber').length > 0, '部分成功提示出现');

    expect(box('amber')).toEqual([
      '技能已就位，但 Worker 重启未确认',
      'deploy-checklist · 文件与 spec.skills 已写入',
      'Worker 重启失败: 502 {"error":"重启后未能唤醒 Worker","phase":null}',
    ]);
    expect(server.state.workers.get('coder')?.skills).toEqual([
      'deploy-checklist',
    ]);
  });

  it('重启返回 success=false：黄色提示显示服务端给的说明', async () => {
    const { server } = await render();
    await chooseWorker('coder');
    chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
    await settle(0);
    server.replyOnce(
      (req) => req.method === 'POST' && req.path === `${WORKERS}/coder/restart`,
      () => Response.json({ success: false, note: 'Pod 仍在重建' }),
    );
    userClick(button('分发技能', dialog()));
    await waitFor(() => box('amber').length > 0, '部分成功提示出现');
    expect(box('amber')[2]).toBe('Pod 仍在重建');
  });

  it.each([1, 2])(
    '等级 %i：界面不拦，服务端 403 的原因显示在红色错误框，服务端没有变化',
    async (level) => {
      const { errorHandler, server } = await render({ level });
      await chooseWorker('coder');
      chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
      await settle(0);
      expect(button('分发技能', dialog()).disabled).toBe(false);
      userClick(button('分发技能', dialog()));
      await waitFor(() => box('red').length > 0, '错误框出现');

      expect(box('red')).toEqual([
        `上传技能包失败: 403 {"success":false,"error":"权限等级 ${level} 不允许 \\"update\\" 操作"}`,
      ]);
      expect(server.writes()).toHaveLength(1);
      expect(server.restarts).toEqual([]);
      expect(server.state.workerFiles.get('coder')).toBeUndefined();
      expect(button('分发技能', dialog()).disabled).toBe(false);
      // 原版没接住这次拒绝：除了错误框，还会抛出未处理的拒绝。
      expect(errorHandler).toHaveBeenCalledTimes(1);
    },
  );

  it('点「取消」：清掉已选 Worker 与文件并发 update:dialogOpen(false)', async () => {
    const { wrapper } = await render();
    await chooseWorker('coder');
    chooseFile(skillZip('deploy-checklist', '发布前检查清单'));
    await settle(0);

    userClick(button('取消', dialog()));
    await settle(0);
    expect(wrapper.emitted('update:dialogOpen')).toEqual([[false]]);
    // 父组件没把 dialogOpen 收回去时弹窗还在，能看到已回到初始状态。
    expect(must<HTMLSelectElement>('[role="dialog"] select').value).toBe('');
    expect(clean(dialog())).toContain('拖拽 ZIP 文件到此处，或点击选择');
    expect(button('分发技能', dialog()).disabled).toBe(true);
  });
});
