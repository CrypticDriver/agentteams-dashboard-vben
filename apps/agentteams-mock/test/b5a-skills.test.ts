import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

const API = '/api/agentteams';
const NOW = '2026-01-15T08:00:00.000Z';
const LATER = '2026-01-15T08:01:00.000Z';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patchAssets(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/assets', { body });
  expect(reply.status).toBe(200);
}

function denial(
  level: number,
  action: string,
  resourceName: string,
): Record<string, unknown> {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" skill 操作`,
    action,
    resourceType: 'skill',
    resourceName,
  };
}

const BINARY = new Uint8Array([0, 1, 2, 255, 254, 128, 13, 10, 0]);

function skillMd(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;
}

function packageOf(
  entries: Record<string, string | Uint8Array>,
  filename = 'skill.zip',
  overwrite = false,
): FormData {
  const files: Record<string, Uint8Array> = {};
  for (const [path, content] of Object.entries(entries)) {
    files[path] = typeof content === 'string' ? strToU8(content) : content;
  }
  const form = new FormData();
  form.set('file', new File([zipSync(files)], filename));
  if (overwrite) form.set('overwrite', 'true');
  return form;
}

const upload = (client: Client, form: FormData) =>
  client.post(`${API}/skills/`, { body: form });

/** 以二进制方式下载（helpers 的 Client 只给文本）。 */
async function download(
  client: Client,
  path: string,
): Promise<{ bytes: Uint8Array; headers: Headers; status: number }> {
  const response = await mock.app.request(path, {
    headers: { cookie: `at_dash_sess=${client.cookie('at_dash_sess') ?? ''}` },
  });
  return {
    status: response.status,
    headers: response.headers,
    bytes: new Uint8Array(await response.arrayBuffer()),
  };
}

const names = (body: unknown): string[] =>
  list(body, 'skills').map((skill) => text(skill, 'name'));

const decode = (bytes: Uint8Array | undefined): string =>
  new TextDecoder().decode(bytes);

describe('技能列表与详情 (#16 #18)', () => {
  it('种子：元数据盖过同名内置技能，按名字排序', async () => {
    const reply = await admin.get(`${API}/skills/`);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'total')).toBe(4);
    expect(
      list(reply.body, 'skills').map((skill) => [
        text(skill, 'name'),
        text(skill, 'source'),
        at(skill, 'fileCount'),
      ]),
    ).toEqual([
      ['deploy-checklist', 'custom', 3],
      ['nacos-code-review', 'nacos', 2],
      ['release-notes', 'custom', 2],
      ['web-search', 'builtin', 2],
    ]);
    expect(at(reply.body, 'skills', 0)).toMatchObject({
      description: '上线前检查清单',
      version: '1.2.0',
    });
    expect(at(reply.body, 'skills', 1)).toMatchObject({
      sourceAlias: 'corp-nacos',
      nacosVersion: '0.4.1',
    });
    // 内置技能没有元数据：描述取自 SKILL.md，时间是请求时刻。
    expect(at(reply.body, 'skills', 3)).toEqual({
      name: 'web-search',
      description: '联网检索并给出引用',
      source: 'builtin',
      createdAt: NOW,
      updatedAt: NOW,
      fileCount: 2,
    });
  });

  it('来源过滤、搜索（名字 / 描述，不分大小写）、分页', async () => {
    const get = (query: string) => admin.get(`${API}/skills/?${query}`);
    expect(names(await bodyOf(get('source=custom')))).toEqual([
      'deploy-checklist',
      'release-notes',
    ]);
    expect(names(await bodyOf(get('source=builtin')))).toEqual(['web-search']);
    expect(names(await bodyOf(get('search=NACOS')))).toEqual([
      'nacos-code-review',
    ]);
    expect(
      names(await bodyOf(get(`search=${encodeURIComponent('检索')}`))),
    ).toEqual(['web-search']);
    const page = await get('page=2&pageSize=1');
    expect(names(page.body)).toEqual(['nacos-code-review']);
    expect(at(page.body, 'total')).toBe(4);
    expect(await bodyOf(get('search=zzz'))).toEqual({ skills: [], total: 0 });
  });

  it('详情：元数据 + 顶层文件；纯内置技能与不存在的都是 404', async () => {
    const reply = await admin.get(`${API}/skills/deploy-checklist/`);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'skill')).toMatchObject({
      name: 'deploy-checklist',
      description: '上线前检查清单',
      source: 'custom',
      version: '1.2.0',
      fileCount: 3,
    });
    expect(at(reply.body, 'files')).toEqual(['README.md', 'SKILL.md']);

    for (const name of ['web-search', 'nope']) {
      const missing = await admin.get(`${API}/skills/${name}/`);
      expect(missing.status).toBe(404);
      expect(missing.body).toEqual({ error: '技能不存在' });
    }
    const invalid = await admin.get(
      `${API}/skills/${encodeURIComponent('a b')}/`,
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '非法技能名称' });
  });

  it('空种子：没有技能', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    const fresh = await loginAs(mock.app, 'admin');
    expect(await bodyOf(fresh.get(`${API}/skills/`))).toEqual({
      skills: [],
      total: 0,
    });
  });
});

describe('技能上传 POST /skills (#17)', () => {
  it('上传 → 列表 / 详情 / 下载都读到；二进制文件逐字节往返', async () => {
    const reply = await upload(
      admin,
      packageOf({
        'README.txt': '压缩包顶层的说明，不属于技能',
        'log-triage/SKILL.md': skillMd('log-triage', '"日志分诊"'),
        'log-triage/bin/tool.bin': BINARY,
        'log-triage/prompts/首轮.md': '先看错误码\n',
      }),
    );
    expect(reply.status).toBe(201);
    expect(reply.body).toEqual({
      success: true,
      name: 'log-triage',
      description: '日志分诊',
      source: 'custom',
      createdAt: NOW,
      updatedAt: NOW,
      fileCount: 3,
    });

    const listed = await admin.get(`${API}/skills/`);
    expect(at(listed.body, 'total')).toBe(5);
    expect(names(listed.body)).toContain('log-triage');
    const detail = await admin.get(`${API}/skills/log-triage/`);
    expect(detail.body).toEqual({
      skill: {
        name: 'log-triage',
        description: '日志分诊',
        source: 'custom',
        createdAt: NOW,
        updatedAt: NOW,
        fileCount: 3,
      },
      files: ['SKILL.md'],
    });

    const zip = await download(admin, `${API}/skills/log-triage/download/`);
    expect(zip.status).toBe(200);
    expect(zip.headers.get('content-type')).toBe('application/zip');
    expect(zip.headers.get('content-disposition')).toBe(
      'attachment; filename="log-triage.zip"',
    );
    expect(zip.headers.get('content-length')).toBe(String(zip.bytes.length));
    const entries = unzipSync(zip.bytes);
    expect(Object.keys(entries).toSorted()).toEqual([
      'SKILL.md',
      'bin/tool.bin',
      'prompts/首轮.md',
    ]);
    expect([...(entries['bin/tool.bin'] ?? [])]).toEqual([...BINARY]);
    expect(decode(entries['prompts/首轮.md'])).toBe('先看错误码\n');
    expect(decode(entries['SKILL.md'])).toBe(
      skillMd('log-triage', '"日志分诊"'),
    );
  });

  it('重名 409 带现有元数据；overwrite=true 覆盖并保留 createdAt', async () => {
    const first = packageOf({
      'SKILL.md': skillMd('deploy-checklist', '新版检查清单'),
      'steps.md': 'v2\n',
    });
    const conflict = await upload(admin, first);
    expect(conflict.status).toBe(409);
    expect(at(conflict.body, 'error')).toBe('技能 "deploy-checklist" 已存在');
    expect(at(conflict.body, 'conflict')).toBe(true);
    expect(at(conflict.body, 'existing')).toMatchObject({
      name: 'deploy-checklist',
      description: '上线前检查清单',
      version: '1.2.0',
    });
    const createdAt = text(conflict.body, 'existing', 'createdAt');

    await control('/__mock/clock', { advance_ms: 60_000 });
    const overwritten = await upload(
      admin,
      packageOf(
        {
          'SKILL.md': skillMd('deploy-checklist', '新版检查清单'),
          'steps.md': 'v2\n',
        },
        'Deploy.ZIP',
        true,
      ),
    );
    expect(overwritten.status).toBe(201);
    expect(overwritten.body).toEqual({
      success: true,
      name: 'deploy-checklist',
      description: '新版检查清单',
      source: 'custom',
      createdAt,
      updatedAt: LATER,
      fileCount: 2,
    });
    const detail = await admin.get(`${API}/skills/deploy-checklist/`);
    expect(at(detail.body, 'skill', 'description')).toBe('新版检查清单');
    // 整份元数据被替换：旧的 version 不再保留。
    expect(at(detail.body, 'skill', 'version')).toBeUndefined();
    expect(at(detail.body, 'files')).toEqual(['SKILL.md', 'steps.md']);
    const zip = await download(
      admin,
      `${API}/skills/deploy-checklist/download/`,
    );
    const entries = unzipSync(zip.bytes);
    expect(decode(entries['steps.md'])).toBe('v2\n');
    expect(decode(entries['SKILL.md'])).toContain('新版检查清单');
    expect(entries['README.md']).toBeUndefined();
  });

  it('nacos 来源的技能不可覆盖', async () => {
    const reply = await upload(
      admin,
      packageOf(
        { 'SKILL.md': skillMd('nacos-code-review', '想盖掉它') },
        'x.zip',
        true,
      ),
    );
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({ error: 'Nacos 来源的技能不可覆盖' });
  });

  it('校验错误都是 400，且不落任何东西', async () => {
    const plain = await admin.post(`${API}/skills/`, { body: { file: 'x' } });
    expect(plain.status).toBe(400);
    expect(plain.body).toEqual({ error: '需要 multipart/form-data 请求' });

    const empty = new FormData();
    empty.set('overwrite', 'true');
    const noFile = await upload(admin, empty);
    expect(noFile.status).toBe(400);
    expect(noFile.body).toEqual({ error: '缺少技能包文件' });

    const cases: [FormData, string][] = [
      [
        packageOf({ 'SKILL.md': skillMd('x', 'y') }, 'skill.tar.gz'),
        '技能包须为 .zip 文件',
      ],
      [packageOf({ 'notes.md': 'no skill' }), '技能包缺少 SKILL.md 文件。'],
      [
        packageOf({ 'SKILL.md': '# 没有 frontmatter' }),
        'SKILL.md 缺少 frontmatter（文件须以 "---" 开头）。',
      ],
      [
        packageOf({ 'SKILL.md': '---\nname: x\n' }),
        'SKILL.md frontmatter 未闭合（缺少结尾的 "---"）。',
      ],
      [
        packageOf({ 'SKILL.md': '---\ndescription: y\n---\n' }),
        'SKILL.md frontmatter 缺少必填字段 name。',
      ],
      [
        packageOf({ 'SKILL.md': '---\nname: x\n---\n' }),
        'SKILL.md frontmatter 缺少必填字段 description。',
      ],
      [
        packageOf({ 'SKILL.md': skillMd('bad name', 'y') }),
        'SKILL.md 中的技能名 "bad name" 不合法（仅允许字母、数字、点、下划线、连字符）。',
      ],
    ];
    for (const [form, message] of cases) {
      const reply = await upload(admin, form);
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual({ error: message });
    }

    const garbage = new FormData();
    garbage.set('file', new File([strToU8('not a zip')], 'broken.zip'));
    const broken = await upload(admin, garbage);
    expect(broken.status).toBe(400);
    expect(text(broken.body, 'error')).toMatch(/^技能包不是合法的 ZIP 文件：/);

    const zeroBytes = new FormData();
    zeroBytes.set('file', new File([], 'empty.zip'));
    expect(await bodyOf(upload(admin, zeroBytes))).toEqual({
      error: '上传的技能包为空。',
    });

    expect(at(await bodyOf(admin.get(`${API}/skills/`)), 'total')).toBe(4);
  });
});

describe('技能编辑与删除 (#19 #20)', () => {
  it('改描述 / 版本后列表与详情读到新值；空串也算数', async () => {
    await control('/__mock/clock', { advance_ms: 60_000 });
    const reply = await admin.put(`${API}/skills/release-notes/`, {
      body: { description: '生成发布说明', version: '0.2.0' },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      success: true,
      name: 'release-notes',
      description: '生成发布说明',
      version: '0.2.0',
      source: 'custom',
      updatedAt: LATER,
      fileCount: 2,
    });
    const detail = await admin.get(`${API}/skills/release-notes/`);
    expect(at(detail.body, 'skill')).toMatchObject({
      description: '生成发布说明',
      version: '0.2.0',
      updatedAt: LATER,
    });
    const listed = await admin.get(
      `${API}/skills/?search=${encodeURIComponent('发布说明')}`,
    );
    expect(names(listed.body)).toEqual(['release-notes']);

    await admin.put(`${API}/skills/release-notes/`, {
      body: { description: '' },
    });
    const cleared = await admin.get(`${API}/skills/release-notes/`);
    expect(at(cleared.body, 'skill', 'description')).toBe('');
    expect(at(cleared.body, 'skill', 'version')).toBe('0.2.0');
  });

  it('编辑的错误分支：请求体、404、nacos 403', async () => {
    const invalid = await admin.put(`${API}/skills/release-notes/`, {
      body: 'x',
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '请求体格式错误' });
    const missing = await admin.put(`${API}/skills/web-search/`, {
      body: { description: 'x' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: '技能不存在' });
    const nacos = await admin.put(`${API}/skills/nacos-code-review/`, {
      body: { description: 'x' },
    });
    expect(nacos.status).toBe(403);
    expect(nacos.body).toEqual({ error: 'Nacos 来源的技能不可编辑' });
  });

  it('删除自定义技能：详情 / 下载 404，同名内置技能重新露出来', async () => {
    const reply = await admin.delete(`${API}/skills/deploy-checklist/`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ success: true });

    expect(await statusOf(admin.get(`${API}/skills/deploy-checklist/`))).toBe(
      404,
    );
    const zip = await download(
      admin,
      `${API}/skills/deploy-checklist/download/`,
    );
    expect(zip.status).toBe(404);
    const listed = await admin.get(`${API}/skills/`);
    expect(at(listed.body, 'total')).toBe(4);
    expect(at(listed.body, 'skills', 0)).toEqual({
      name: 'deploy-checklist',
      description: '内置版上线检查（被同名自定义技能覆盖）',
      source: 'builtin',
      createdAt: NOW,
      updatedAt: NOW,
      fileCount: 1,
    });

    await admin.delete(`${API}/skills/release-notes/`);
    expect(names(await bodyOf(admin.get(`${API}/skills/`)))).toEqual([
      'deploy-checklist',
      'nacos-code-review',
      'web-search',
    ]);
    expect(await statusOf(admin.delete(`${API}/skills/release-notes/`))).toBe(
      404,
    );
  });

  it('nacos 来源的技能不可删除', async () => {
    const reply = await admin.delete(`${API}/skills/nacos-code-review/`);
    expect(reply.status).toBe(403);
    expect(reply.body).toEqual({ error: 'Nacos 来源的技能不可删除' });
    expect(names(await bodyOf(admin.get(`${API}/skills/`)))).toContain(
      'nacos-code-review',
    );
  });
});

describe('技能下载 GET /skills/[name]/download (#21)', () => {
  it('自定义技能：含子目录在内的全部文件，内容与桶里一致', async () => {
    const zip = await download(
      admin,
      `${API}/skills/deploy-checklist/download/`,
    );
    expect(zip.status).toBe(200);
    expect(zip.headers.get('content-type')).toBe('application/zip');
    const entries = unzipSync(zip.bytes);
    expect(Object.keys(entries).toSorted()).toEqual([
      'README.md',
      'SKILL.md',
      'scripts/check.sh',
    ]);
    expect(decode(entries['scripts/check.sh'])).toBe(
      '#!/bin/sh\nset -e\necho "preflight ok"\n',
    );
    // 两次下载逐字节一致。
    const again = await download(
      admin,
      `${API}/skills/deploy-checklist/download/`,
    );
    expect([...again.bytes]).toEqual([...zip.bytes]);
  });

  it('zip 的字节不随墙上时钟变：两次下载之间真实时间走了几秒，结果仍然一致', async () => {
    // 回归：之前 zipSync 没传 mtime，fflate 取 Date.now()（DOS 时间 2 秒一格），
    // 两次下载跨过偶数秒边界时条目头里的时间不同 → 并行跑全量时偶发失败。
    const realNow = Date.now();
    const wall = vi.spyOn(Date, 'now');
    try {
      const paths = [
        `${API}/skills/deploy-checklist/download/`,
        // 缓存被清空的 nacos 技能：现拉现打包那条路径。
        `${API}/skills/nacos-code-review/download/`,
      ];
      await admin.post(`${API}/storage/buckets/skills/bulk-delete/`, {
        body: {
          keys: ['nacos-code-review/SKILL.md', 'nacos-code-review/rules.md'],
        },
      });
      wall.mockReturnValue(realNow);
      const first = await Promise.all(
        paths.map((path) => download(admin, path)),
      );
      wall.mockReturnValue(realNow + 7000);
      const second = await Promise.all(
        paths.map((path) => download(admin, path)),
      );
      expect(first.map((zip) => zip.status)).toEqual([200, 200]);
      expect(second.map((zip) => [...zip.bytes])).toEqual(
        first.map((zip) => [...zip.bytes]),
      );
    } finally {
      wall.mockRestore();
    }
  });

  it('nacos 技能：有缓存直接给缓存，不需要注册中心在线', async () => {
    await patchAssets({ skills: { nacosRemote: { reachable: false } } });
    const zip = await download(
      admin,
      `${API}/skills/nacos-code-review/download/`,
    );
    expect(zip.status).toBe(200);
    expect(Object.keys(unzipSync(zip.bytes)).toSorted()).toEqual([
      'SKILL.md',
      'rules.md',
    ]);
  });

  it('文件被清空之后：自定义技能 404，nacos 技能现拉并缓存', async () => {
    const wipe = (keys: string[]) =>
      admin.post(`${API}/storage/buckets/skills/bulk-delete/`, {
        body: { keys },
      });
    await wipe(['release-notes/SKILL.md', 'release-notes/templates/note.md']);
    const custom = await admin.get(`${API}/skills/release-notes/download/`);
    expect(custom.status).toBe(404);
    expect(custom.body).toEqual({ error: '技能文件不存在' });

    await wipe(['nacos-code-review/SKILL.md', 'nacos-code-review/rules.md']);
    await patchAssets({ skills: { nacosRemote: { reachable: false } } });
    const failed = await admin.get(`${API}/skills/nacos-code-review/download/`);
    expect(failed.status).toBe(502);
    expect(failed.body).toEqual({
      error:
        '无法从 Nacos 获取技能 "nacos-code-review" 的内容。诊断: {"mode":"skills"}',
    });

    await patchAssets({ skills: { nacosRemote: { reachable: true } } });
    const fetched = await download(
      admin,
      `${API}/skills/nacos-code-review/download/`,
    );
    expect(fetched.status).toBe(200);
    const entries = unzipSync(fetched.bytes);
    expect(Object.keys(entries)).toEqual(['SKILL.md']);
    expect(decode(entries['SKILL.md'])).toContain('v0.4.2');
    // 已缓存：详情里能看到文件，注册中心再断也能下。
    expect(
      at(await bodyOf(admin.get(`${API}/skills/nacos-code-review/`)), 'files'),
    ).toEqual(['SKILL.md']);
    await patchAssets({ skills: { nacosRemote: { reachable: false } } });
    expect(
      await statusOf(admin.get(`${API}/skills/nacos-code-review/download/`)),
    ).toBe(200);
  });

  it('不存在 404、名字非法 400', async () => {
    const missing = await admin.get(`${API}/skills/web-search/download/`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: '技能不存在' });
    const invalid = await admin.get(
      `${API}/skills/${encodeURIComponent('a b')}/download/`,
    );
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: '非法技能名称' });
  });
});

describe('技能中心的权限与对象存储开关', () => {
  it('等级 1 / 2 能看能下载，不能上传 / 编辑 / 删除', async () => {
    for (const [name, level] of [
      ['viewer', 1],
      ['operator', 2],
    ] as const) {
      const client = await loginAs(mock.app, name);
      expect(await statusOf(client.get(`${API}/skills/`))).toBe(200);
      expect(await statusOf(client.get(`${API}/skills/release-notes/`))).toBe(
        200,
      );
      expect(
        await statusOf(client.get(`${API}/skills/release-notes/download/`)),
      ).toBe(200);

      const uploaded = await upload(
        client,
        packageOf({ 'SKILL.md': skillMd('sneaky', 'x') }),
      );
      expect(uploaded.status).toBe(403);
      expect(uploaded.body).toEqual(denial(level, 'create', 'upload'));
      const updated = await client.put(`${API}/skills/release-notes/`, {
        body: { description: 'x' },
      });
      expect(updated.status).toBe(403);
      expect(updated.body).toEqual(denial(level, 'update', 'release-notes'));
      const removed = await client.delete(`${API}/skills/release-notes/`);
      expect(removed.status).toBe(403);
      expect(removed.body).toEqual(denial(level, 'delete', 'release-notes'));
    }
    const listed = await admin.get(`${API}/skills/`);
    expect(names(listed.body)).toEqual([
      'deploy-checklist',
      'nacos-code-review',
      'release-notes',
      'web-search',
    ]);
    expect(at(listed.body, 'skills', 2, 'description')).toBe('');
  });

  it('对象存储没配：503（名字非法仍先报 400）', async () => {
    await patchAssets({ storage: { configured: false } });
    for (const pending of [
      admin.get(`${API}/skills/`),
      upload(admin, packageOf({ 'SKILL.md': skillMd('x', 'y') })),
      admin.get(`${API}/skills/release-notes/`),
      admin.put(`${API}/skills/release-notes/`, { body: {} }),
      admin.delete(`${API}/skills/release-notes/`),
      admin.get(`${API}/skills/release-notes/download/`),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(503);
      expect(reply.body).toEqual({ error: 'MinIO 未配置' });
    }
    expect(
      await statusOf(admin.get(`${API}/skills/${encodeURIComponent('a b')}/`)),
    ).toBe(400);
  });

  it('skills 桶被删掉后，列表会把它重新建出来', async () => {
    const assets = mock.ctx.state.assets.storage.buckets;
    Reflect.deleteProperty(assets, 'skills');
    const listed = await admin.get(`${API}/skills/`);
    expect(listed.status).toBe(200);
    expect(names(listed.body)).toEqual(['deploy-checklist', 'web-search']);
    const buckets = await admin.get(`${API}/storage/buckets/`);
    expect(
      list(buckets.body, 'buckets').map((bucket) => text(bucket, 'name')),
    ).toContain('skills');
  });
});
