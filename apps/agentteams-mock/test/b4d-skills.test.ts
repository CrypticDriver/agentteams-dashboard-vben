import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';

import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, loginAs, text } from './helpers';

const SKILL_MD = [
  '---',
  'name: pdf-export',
  'description: "把页面导出成 PDF"',
  '---',
  '',
  '# PDF 导出',
  '',
].join('\n');

const skills = (worker: string, query = ''): string =>
  `/api/agentteams/workers/${worker}/skills/${query}`;
const PACKAGES = '/api/agentteams/packages/';

let mock: MockAppInstance;
let admin: Client;
let operator: Client;
let viewer: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  operator = await loginAs(mock.app, 'operator');
  viewer = await loginAs(mock.app, 'viewer');
  // 上传成功后的自动重启走真实的重启编排；把等待调短，免得每条上传都等 1.5s。
  mock.ctx.state.resources.timing.restartMs = 5;
});

afterEach(() => {
  mock.ctx.reset();
});

/** 压一个技能包：`files` 的键是包内路径。 */
function zipOf(files: Record<string, string | Uint8Array>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(files)) {
    entries[path] = typeof data === 'string' ? strToU8(data) : data;
  }
  return zipSync(entries);
}

function packageForm(
  bytes: Uint8Array,
  fileName = 'pdf-export.zip',
  runtime?: string,
): FormData {
  const form = new FormData();
  form.append(
    'file',
    new File([Buffer.from(bytes)], fileName, { type: 'application/zip' }),
  );
  if (runtime !== undefined) form.append('runtime', runtime);
  return form;
}

const goodPackage = (): Uint8Array =>
  zipOf({
    'README.md': '压缩包顶层的说明，不属于技能',
    'pdf-export/SKILL.md': SKILL_MD,
    'pdf-export/scripts/run.sh': '#!/bin/sh\necho ok\n',
    'pdf-export/assets/font.bin': new Uint8Array([0, 255, 1, 254, 128]),
  });

async function patchRuntime(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body,
  });
  expect(reply.status).toBe(200);
}

function mainBucket(): Record<string, unknown> {
  const { storage } = mock.ctx.state.assets;
  return storage.buckets[storage.mainBucket]?.objects ?? {};
}

function keysUnder(prefix: string): string[] {
  return Object.keys(mainBucket())
    .filter((key) => key.startsWith(prefix))
    .toSorted();
}

function newAudits(): unknown[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map((event) => event.details);
}

describe('worker 技能列表', () => {
  it('列出 agents/{name}/skills/ 下的一级目录名；没有则为空', async () => {
    const reply = await viewer.get(skills('alpha-lead'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.body).toEqual({ skills: ['web-search'] });
    expect(await bodyOf(viewer.get(skills('coder')))).toEqual({ skills: [] });
    // 不查 Worker 是否存在。
    expect(await bodyOf(viewer.get(skills('ghost')))).toEqual({ skills: [] });
  });

  it('非法名 400、MinIO 未配置 503', async () => {
    const badName = await admin.get(
      '/api/agentteams/workers/bad%20name/skills/',
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });
    await patchRuntime({ toggles: { minioConfigured: false } });
    const off = await admin.get(skills('alpha-lead'));
    expect(off.status).toBe(503);
    expect(off.body).toEqual({ error: 'MinIO 未配置' });
  });
});

describe('worker 技能上传', () => {
  it('上传 zip → 解包落到 agents/{name}/skills/<技能>/ → 列表读回', async () => {
    const reply = await admin.post(skills('alpha-lead'), {
      body: packageForm(goodPackage()),
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      success: true,
      skillName: 'pdf-export',
      description: '把页面导出成 PDF',
      filesCount: 3,
      prefix: 'agents/alpha-lead/skills/',
      runtime: 'openclaw',
      note: '已通知 Worker 加载新技能',
    });
    expect(await bodyOf(viewer.get(skills('alpha-lead')))).toEqual({
      skills: ['pdf-export', 'web-search'],
    });
    // 技能根目录之外的 README 不落盘；内容逐字节保留。
    expect(keysUnder('agents/alpha-lead/skills/pdf-export/')).toEqual([
      'agents/alpha-lead/skills/pdf-export/SKILL.md',
      'agents/alpha-lead/skills/pdf-export/assets/font.bin',
      'agents/alpha-lead/skills/pdf-export/scripts/run.sh',
    ]);
    const font = await admin.get(
      `/api/agentteams/workers/alpha-lead/files/download/?key=${encodeURIComponent(
        'agents/alpha-lead/skills/pdf-export/SKILL.md',
      )}`,
    );
    expect(font.status).toBe(200);
    expect(font.text).toBe(SKILL_MD);
    // 别的 Worker 不受影响。上传本身（BFF 直连 MinIO）不记审计；
    // 之后的自动重启是三次代理调用，各记一条。
    expect(await bodyOf(viewer.get(skills('coder')))).toEqual({ skills: [] });
    expect(newAudits()).toEqual([
      'POST /api/v1/workers/alpha-lead/sleep → upstream 200',
      'POST /api/v1/workers/alpha-lead/wake → upstream 200',
      'POST /api/v1/workers/alpha-lead/ensure-ready → upstream 200',
    ]);
  });

  it('runtime 回显、restart=false 与重启失败时的三种 note', async () => {
    const batch = await admin.post(skills('coder', '?restart=false'), {
      body: packageForm(goodPackage(), 'x.ZIP', 'hermes'),
    });
    expect(batch.status).toBe(200);
    expect(at(batch.body, 'runtime')).toBe('hermes');
    expect(at(batch.body, 'prefix')).toBe('agents/coder/skills/');
    expect(at(batch.body, 'note')).toBe('技能文件已写入，等待批量重启');

    await patchRuntime({ toggles: { skillRestartOk: false } });
    const slow = await admin.post(skills('coder'), {
      body: packageForm(goodPackage(), 'x.zip', ''),
    });
    expect(at(slow.body, 'runtime')).toBe('openclaw');
    expect(at(slow.body, 'note')).toBe(
      '技能已上传，Worker 最长约 5 分钟内自动发现',
    );
    expect(await bodyOf(admin.get(skills('coder')))).toEqual({
      skills: ['pdf-export'],
    });
  });

  it('sKILL.md 在包根目录、带 BOM、单引号也能解析', async () => {
    const reply = await admin.post(skills('tester'), {
      body: packageForm(
        zipOf({
          'SKILL.md':
            "﻿---\nname: 'root.skill_1'\ndescription: 根目录技能\n---\n",
          'tool.py': 'print(1)\n',
        }),
      ),
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'skillName')).toBe('root.skill_1');
    expect(at(reply.body, 'description')).toBe('根目录技能');
    expect(at(reply.body, 'filesCount')).toBe(2);
    expect(await bodyOf(admin.get(skills('tester')))).toEqual({
      skills: ['root.skill_1'],
    });
  });

  it('包校验失败 400，文案与源一致，且什么都不落盘', async () => {
    const upload = async (
      bytes: Uint8Array,
      fileName = 'a.zip',
    ): Promise<unknown> => {
      const reply = await admin.post(skills('tester'), {
        body: packageForm(bytes, fileName),
      });
      return [reply.status, reply.body];
    };
    expect(await upload(goodPackage(), 'a.tar.gz')).toEqual([
      400,
      { error: '技能包须为 .zip 文件' },
    ]);
    expect(await upload(new Uint8Array(0))).toEqual([
      400,
      { error: '上传的技能包为空。' },
    ]);
    const notZip = await admin.post(skills('tester'), {
      body: packageForm(strToU8('definitely not a zip archive')),
    });
    expect(notZip.status).toBe(400);
    expect(text(notZip.body, 'error')).toMatch(/^技能包不是合法的 ZIP 文件：/);

    expect(await upload(zipOf({ 'a/readme.md': 'x' }))).toEqual([
      400,
      { error: '技能包缺少 SKILL.md 文件。' },
    ]);
    expect(await upload(zipOf({ 'SKILL.md': '# 没有 frontmatter' }))).toEqual([
      400,
      { error: 'SKILL.md 缺少 frontmatter（文件须以 "---" 开头）。' },
    ]);
    expect(await upload(zipOf({ 'SKILL.md': '---\nname: a\n' }))).toEqual([
      400,
      { error: 'SKILL.md frontmatter 未闭合（缺少结尾的 "---"）。' },
    ]);
    expect(
      await upload(zipOf({ 'SKILL.md': '---\ndescription: d\n---\n' })),
    ).toEqual([400, { error: 'SKILL.md frontmatter 缺少必填字段 name。' }]);
    expect(await upload(zipOf({ 'SKILL.md': '---\nname: a\n---\n' }))).toEqual([
      400,
      { error: 'SKILL.md frontmatter 缺少必填字段 description。' },
    ]);
    expect(
      await upload(
        zipOf({ 'SKILL.md': '---\nname: 中文 名\ndescription: d\n---\n' }),
      ),
    ).toEqual([
      400,
      {
        error:
          'SKILL.md 中的技能名 "中文 名" 不合法（仅允许字母、数字、点、下划线、连字符）。',
      },
    ]);
    expect(
      await upload(zipOf({ 'SKILL.md': SKILL_MD, '../evil.sh': 'x' })),
    ).toEqual([
      400,
      { error: '技能包包含非法路径 "../evil.sh"（疑似路径穿越）。' },
    ]);
    expect(await bodyOf(admin.get(skills('tester')))).toEqual({ skills: [] });
  });

  it('缺文件 400、不是 multipart 400', async () => {
    const empty = await admin.post(skills('alpha-lead'), {
      body: new FormData(),
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: '缺少技能包文件' });

    const stringField = new FormData();
    stringField.append('file', 'text');
    expect(
      await bodyOf(admin.post(skills('alpha-lead'), { body: stringField })),
    ).toEqual({ error: '缺少技能包文件' });

    const notMultipart = await admin.post(skills('alpha-lead'), {
      body: { file: 'x' },
    });
    expect(notMultipart.status).toBe(400);
    expect(notMultipart.body).toEqual({
      error: '需要 multipart/form-data 请求',
    });
  });

  it('顺序：名称 → 等级门 → multipart → MinIO', async () => {
    const badName = await viewer.post(
      '/api/agentteams/workers/bad%20name/skills/',
      { body: packageForm(goodPackage()) },
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    const denied = (level: number): unknown => ({
      success: false,
      error: `权限等级 ${level} 不允许 "update" 操作`,
      action: 'update',
      resourceType: 'worker',
      resourceName: 'alpha-lead',
    });
    const byViewer = await viewer.post(skills('alpha-lead'), {
      body: { file: 'x' },
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1));
    const byOperator = await operator.post(skills('alpha-lead'), {
      body: packageForm(goodPackage()),
    });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2));
    expect(await bodyOf(viewer.get(skills('alpha-lead')))).toEqual({
      skills: ['web-search'],
    });

    await patchRuntime({ toggles: { minioConfigured: false } });
    expect(
      await bodyOf(admin.post(skills('alpha-lead'), { body: { file: 'x' } })),
    ).toEqual({ error: '需要 multipart/form-data 请求' });
    const off = await admin.post(skills('alpha-lead'), {
      body: packageForm(goodPackage()),
    });
    expect(off.status).toBe(503);
    expect(off.body).toEqual({ error: 'MinIO 未配置' });
  });
});

describe('全局技能包上传 POST /packages', () => {
  it('落到 agents/global/skills/<技能>/ 并带自定义标记；返回 packageUri', async () => {
    const reply = await admin.post(PACKAGES, {
      body: packageForm(goodPackage()),
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      success: true,
      skillName: 'pdf-export',
      description: '把页面导出成 PDF',
      filesCount: 3,
      packageUri: 'global:pdf-export',
      note: '技能包已上传，可在 Worker 详情对话框中分发',
    });
    expect(keysUnder('agents/global/skills/pdf-export/')).toEqual([
      'agents/global/skills/pdf-export/.agentteams-custom',
      'agents/global/skills/pdf-export/SKILL.md',
      'agents/global/skills/pdf-export/assets/font.bin',
      'agents/global/skills/pdf-export/scripts/run.sh',
    ]);
    // 不落到任何 Worker 名下。
    expect(await bodyOf(viewer.get(skills('alpha-lead')))).toEqual({
      skills: ['web-search'],
    });
    expect(newAudits()).toEqual([]);
  });

  it('只看等级：L1 / L2 被拒，body 带 resourceType', async () => {
    const denied = (level: number): unknown => ({
      success: false,
      error: `权限等级 ${level} 不允许 "create" skill 操作`,
      action: 'create',
      resourceType: 'skill',
      resourceName: 'upload',
    });
    const byViewer = await viewer.post(PACKAGES, {
      body: packageForm(goodPackage()),
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1));
    const byOperator = await operator.post(PACKAGES, { body: { file: 'x' } });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2));
    expect(keysUnder('agents/global/skills/pdf-export/')).toEqual([]);
  });

  it('错误分支与 Worker 技能上传同源', async () => {
    const notMultipart = await admin.post(PACKAGES, { body: { file: 'x' } });
    expect(notMultipart.status).toBe(400);
    expect(notMultipart.body).toEqual({
      error: '需要 multipart/form-data 请求',
    });
    const empty = await admin.post(PACKAGES, { body: new FormData() });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: '缺少技能包文件' });
    const wrongExt = await admin.post(PACKAGES, {
      body: packageForm(goodPackage(), 'skill.tgz'),
    });
    expect(wrongExt.status).toBe(400);
    expect(wrongExt.body).toEqual({ error: '技能包须为 .zip 文件' });
    const noSkillMd = await admin.post(PACKAGES, {
      body: packageForm(zipOf({ 'a.txt': 'x' })),
    });
    expect(noSkillMd.status).toBe(400);
    expect(noSkillMd.body).toEqual({ error: '技能包缺少 SKILL.md 文件。' });

    await patchRuntime({ toggles: { minioConfigured: false } });
    const off = await admin.post(PACKAGES, {
      body: packageForm(goodPackage()),
    });
    expect(off.status).toBe(503);
    expect(off.body).toEqual({ error: 'MinIO 未配置' });
  });
});
