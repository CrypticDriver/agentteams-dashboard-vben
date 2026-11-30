import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sha256 } from '../src/state/slices/catalog/seed-millforge';
import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

const forge = (path: string): string => `/api/agentteams/millforge/${path}`;

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const BOOT_ISO = '2026-01-15T08:00:00.000Z';
const LEAD_SOUL =
  '# LEAD SOUL (seed)\n你是 alpha 的负责人，负责拆解任务并验收。';
const UNSUPPORTED = { error: '不支持的千锻端点' };
const UNREACHABLE = {
  error: '工作台插件 connector 不可达（AGENTTEAMS_MILLFORGE_URL）',
  detail: 'fetch failed',
};
const TEMPLATE = {
  pack: 'millforge',
  team: 'alpha',
  template: { id: 'web-squad', members: { leader: 1, workers: 2, critic: 1 } },
};

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

function denied(level: number, name: string) {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "update" millforge 操作`,
    action: 'update',
    resourceType: 'millforge',
    resourceName: name,
  };
}

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patchCatalog(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/catalog', { body });
  expect(reply.status).toBe(200);
}

/** 编译一次并返回 build_id。 */
async function build(body: unknown = TEMPLATE): Promise<string> {
  const reply = await admin.post(forge('compile/'), { body });
  expect(reply.status).toBe(200);
  return text(reply.body, 'build_id');
}

function soulOf(name: string): string {
  return mock.ctx.state.resources.souls[name] ?? '';
}

function runtimeAudit(): string[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map((event) => event.action);
}

describe('millforge/index：发布索引（Controller 薄代理，03 §9.3）', () => {
  it('缺省 beta + github；通道 / 源 / 仓库按查询参数回显', async () => {
    const reply = await admin.get(forge('index/'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toMatchObject({
      schema: 1,
      channel: 'beta',
      source: 'github',
      repo: 'LUOSENGWA/millforge',
      fetched_at: BOOT_ISO,
    });
    const modules = at(reply.body, 'modules');
    expect(Object.keys(modules as object)).toEqual([
      'teamharness',
      'up-to-date-mod',
      'inconsistent-mod',
      'agentteams-matrix',
      'no-latest-mod',
      'looprunner',
      'qwenpaw-qwencode-bridge',
    ]);
    expect(at(modules, 'teamharness')).toEqual({
      kind: 'plugin',
      latest: '0.2.0',
      versions: {
        '0.1.0': { artifacts: [{ name: 'a.zip', sha256: 'a' }] },
        '0.2.0': { artifacts: [{ name: 'b.zip', sha256: 'b' }] },
      },
    });
    expect(at(modules, 'looprunner')).toEqual({
      kind: 'runner',
      latest: null,
      note: 'reserved',
    });

    const stable = await bodyOf(admin.get(forge('index/?channel=stable')));
    expect(at(stable, 'channel')).toBe('stable');
    expect(at(stable, 'modules', 'teamharness', 'latest')).toBe('0.1.0');
    expect(
      at(stable, 'modules', 'qwenpaw-qwencode-bridge', 'versions', '0.2.5'),
    ).toEqual({});

    const alpha = await bodyOf(
      admin.get(forge('index/?channel=alpha&source=gitcode&repo=me/fork')),
    );
    expect(alpha).toMatchObject({
      channel: 'alpha',
      source: 'gitcode',
      repo: 'me/fork',
    });
    expect(Object.keys(at(alpha, 'modules') as object)).toHaveLength(2);
  });

  it('非法参数 400；旧 Controller 404；Controller 不可达 502', async () => {
    const channel = await admin.get(forge('index/?channel=nightly'));
    expect(channel.status).toBe(400);
    expect(channel.body).toEqual({ message: 'invalid channel: nightly' });
    const source = await admin.get(forge('index/?source=gitlab'));
    expect(source.status).toBe(400);
    expect(source.body).toEqual({ message: 'invalid source: gitlab' });

    await patchCatalog({ millforge: { indexSupported: false } });
    const legacy = await admin.get(forge('index/'));
    expect(legacy.status).toBe(404);
    expect(legacy.body).toEqual({ message: '404 page not found' });

    await control('/__mock/deployment', { controllerHealthy: false });
    const down = await admin.get(forge('index/'));
    expect(down.status).toBe(502);
    expect(at(down.body, 'error')).toBe(
      '后端地址全部不可达 (all 1 backend address(es) unreachable)',
    );
  });

  it('没有权限门；不受 connector 可达性影响；seed=empty → 空 modules', async () => {
    await patchCatalog({ millforge: { connectorReachable: false } });
    const observer = await loginAs(mock.app, 'observer');
    expect(await statusOf(observer.get(forge('index/')))).toBe(200);

    await control('/__mock/reset', { seed: 'empty' });
    expect(at(await bodyOf(admin.get(forge('index/'))), 'modules')).toEqual({});
  });
});

describe('millforge connector：白名单、读端点（03 §9.4）', () => {
  it('gET source / packs / injections 返回种子数据并带防缓存头', async () => {
    const source = await admin.get(forge('source/'));
    expect(source.status).toBe(200);
    expect(source.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(source.body).toEqual({
      kind: 'github',
      repo: 'LUOSENGWA/millforge',
      custom_url: '',
      resolved_url: 'https://github.com/LUOSENGWA/millforge.git',
    });

    const packs = list(await bodyOf(admin.get(forge('packs/'))), 'packs');
    expect(packs.map((pack) => text(pack, 'pack'))).toEqual([
      'millforge',
      'broken-pack',
    ]);
    expect(packs[0]).toMatchObject({
      meta: { ref: 'main', commit: 'abcdef1234567' },
      parse_error: null,
    });
    expect(list(packs[0], 'index', 'teams')).toHaveLength(3);
    expect(list(packs[0], 'index', 'skeletons')).toHaveLength(3);
    expect(packs[1]).toMatchObject({
      index: null,
      parse_error: 'INDEX.yaml: line 12: mapping values are not allowed here',
    });

    const injections = list(
      await bodyOf(admin.get(forge('injections/'))),
      'injections',
    );
    expect(injections).toHaveLength(1);
    expect(injections[0]).toMatchObject({
      id: 'i-1',
      build_id: 'b-seed-0001',
      team: 'alpha',
      partial: true,
      core_skill: { status: 'skipped' },
    });
    expect(list(injections[0], 'souls')).toEqual([
      {
        worker: 'alpha-lead',
        role_id: 'lead-role',
        status: 'ok',
        verified: true,
        mode: 'overwrite',
        prev_sha256: sha256('old soul'),
      },
      {
        worker: 'coder',
        role_id: 'worker-role',
        status: 'error',
        error: 'soul write failed: worker coder returned HTTP 502',
        mode: 'apply',
      },
    ]);
  });

  it('gET packs/:pack/file：内容与字节数；缺 path 400；未知文件 / 包 404；非法包名 400', async () => {
    const reply = await admin.get(
      forge('packs/millforge/file/?path=skeletons/leader.md'),
    );
    expect(reply.status).toBe(200);
    const content = '# Leader skeleton\n你是团队负责人，负责拆解与验收。\n';
    expect(reply.body).toEqual({
      pack: 'millforge',
      path: 'skeletons/leader.md',
      size: new TextEncoder().encode(content).length,
      content,
    });

    const noPath = await admin.get(forge('packs/millforge/file/'));
    expect(noPath.status).toBe(400);
    expect(noPath.body).toEqual({ error: 'path is required' });
    const noFile = await admin.get(forge('packs/millforge/file/?path=nope.md'));
    expect(noFile.status).toBe(404);
    expect(noFile.body).toEqual({ error: 'file not found: nope.md' });
    const noPack = await admin.get(forge('packs/ghost/file/?path=a.md'));
    expect(noPack.status).toBe(404);
    expect(noPack.body).toEqual({ error: 'pack not found: ghost' });

    for (const bad of ['bad%20name', '...']) {
      const invalid = await admin.get(forge(`packs/${bad}/file/?path=a.md`));
      expect(invalid.status).toBe(400);
      expect(invalid.body).toEqual({ error: '非法模板包名' });
    }
  });

  it('白名单之外的路径或方法 400（先于权限门）；源没导出的 DELETE → 405', async () => {
    const alice = await loginAs(mock.app, 'alice');
    for (const pending of [
      admin.get(forge('nope/')),
      admin.get(forge('compile/')),
      admin.post(forge('source/')),
      admin.post(forge('packs/')),
      admin.put(forge('packs/millforge/file/')),
      admin.get(forge('packs/millforge/')),
      admin.post(forge('inject/extra/')),
      alice.put(forge('nope/')),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(400);
      expect(reply.body).toEqual(UNSUPPORTED);
    }
    expect(await statusOf(admin.delete(forge('source/')))).toBe(405);
  });

  it('权限：四个写端点只认 3 级（levelOnly），且先于可达性检查；只读端点 1 级可用', async () => {
    await patchCatalog({ millforge: { connectorReachable: false } });
    const alice = await loginAs(mock.app, 'alice');
    const observer = await loginAs(mock.app, 'observer');
    const writes: [() => Promise<{ body: unknown; status: number }>, string][] =
      [
        [
          () => alice.put(forge('source/'), { body: { kind: 'gitcode' } }),
          'source',
        ],
        [() => alice.post(forge('import/'), { body: {} }), 'import'],
        [() => alice.post(forge('inject/'), { body: {} }), 'inject'],
        [() => alice.post(forge('rollback/'), { body: {} }), 'rollback'],
      ];
    for (const [send, name] of writes) {
      const reply = await send();
      expect(reply.status).toBe(403);
      expect(reply.body).toEqual(denied(2, name));
    }
    const first = await observer.post(forge('inject/'), { body: {} });
    expect(first.status).toBe(403);
    expect(first.body).toEqual(denied(1, 'inject'));

    await patchCatalog({ millforge: { connectorReachable: true } });
    expect(await statusOf(observer.get(forge('source/')))).toBe(200);
    expect(await statusOf(observer.get(forge('packs/')))).toBe(200);
    expect(
      await statusOf(observer.post(forge('compile/'), { body: TEMPLATE })),
    ).toBe(200);
    expect(
      await statusOf(
        observer.post(forge('inject/preflight/'), {
          body: { build_id: 'b-1', mapping: {} },
        }),
      ),
    ).toBe(200);
    expect(
      await statusOf(observer.post(forge('prompt/'), { body: { pack: 'p' } })),
    ).toBe(200);
    expect(
      await statusOf(
        observer.post(forge('parse-team-json/'), { body: { text: '{}' } }),
      ),
    ).toBe(200);
  });

  it('connector 不可达：读写都是 503，状态不变', async () => {
    await patchCatalog({ millforge: { connectorReachable: false } });
    for (const pending of [
      admin.get(forge('source/')),
      admin.get(forge('packs/millforge/file/?path=skeletons/leader.md')),
      admin.put(forge('source/'), { body: { kind: 'gitcode' } }),
      admin.post(forge('compile/'), { body: TEMPLATE }),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(503);
      expect(reply.body).toEqual(UNREACHABLE);
    }
    expect(mock.ctx.state.catalog.millforge.source.kind).toBe('github');
    expect(mock.ctx.state.catalog.millforge.builds).toEqual({});
  });

  it('seed=empty：没有包、没有历史，source 仍是缺省值', async () => {
    await control('/__mock/reset', { seed: 'empty' });
    expect(await bodyOf(admin.get(forge('packs/')))).toEqual({ packs: [] });
    expect(await bodyOf(admin.get(forge('injections/')))).toEqual({
      injections: [],
    });
    expect(at(await bodyOf(admin.get(forge('source/'))), 'kind')).toBe(
      'github',
    );
  });
});

describe('millforge connector：source 与 import', () => {
  it('pUT source：合并写入并重算 resolved_url，后续 GET 可见', async () => {
    const gitcode = await admin.put(forge('source/'), {
      body: { kind: 'gitcode' },
    });
    expect(gitcode.status).toBe(200);
    expect(gitcode.body).toEqual({
      kind: 'gitcode',
      repo: 'LUOSENGWA/millforge',
      custom_url: '',
      resolved_url: 'https://gitcode.com/LUOSENGWA/millforge.git',
    });

    const repo = await admin.put(forge('source/'), {
      body: { repo: ' acme/forge ' },
    });
    expect(at(repo.body, 'resolved_url')).toBe(
      'https://gitcode.com/acme/forge.git',
    );

    const custom = await admin.put(forge('source/'), {
      body: { custom_url: 'https://git.example.test/team/my-pack.git' },
    });
    expect(custom.body).toEqual({
      kind: 'gitcode',
      repo: 'acme/forge',
      custom_url: 'https://git.example.test/team/my-pack.git',
      resolved_url: 'https://git.example.test/team/my-pack.git',
    });
    expect(await bodyOf(admin.get(forge('source/')))).toEqual(custom.body);

    const bad = await admin.put(forge('source/'), { body: { kind: 'svn' } });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: 'kind must be github or gitcode' });
    const invalid = await admin.put(forge('source/'), { body: 'oops' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: 'invalid request body' });
    expect(await bodyOf(admin.get(forge('source/')))).toEqual(custom.body);
  });

  it('pOST import：按当前 source 新增包，包列表与文件立刻可读', async () => {
    await admin.put(forge('source/'), {
      body: { custom_url: 'https://git.example.test/team/my-pack.git' },
    });
    const reply = await admin.post(forge('import/'), { body: { ref: 'v2' } });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      ok: true,
      pack: 'my-pack',
      url: 'https://git.example.test/team/my-pack.git',
      ref: 'v2',
      files: 9,
      has_compiler: true,
      has_core: true,
    });
    expect(text(reply.body, 'commit')).toMatch(/^[a-f0-9]{13}$/);

    const packs = list(await bodyOf(admin.get(forge('packs/'))), 'packs');
    expect(packs.map((pack) => text(pack, 'pack'))).toEqual([
      'millforge',
      'broken-pack',
      'my-pack',
    ]);
    expect(packs[2]).toMatchObject({
      meta: { ref: 'v2', imported_at: BOOT_ISO },
      parse_error: null,
    });
    expect(
      await statusOf(
        admin.get(forge('packs/my-pack/file/?path=domain/backend.md')),
      ),
    ).toBe(200);
    // 新包可以直接编译。
    expect(await build({ ...TEMPLATE, pack: 'my-pack' })).toBe('b-1');
  });

  it('pOST import：同名包整包覆盖（数量不变、元数据刷新）；缺省 ref=main', async () => {
    await control('/__mock/clock', { advance_ms: 60_000 });
    const reply = await admin.post(forge('import/'));
    expect(reply.body).toMatchObject({ pack: 'millforge', ref: 'main' });
    const packs = list(await bodyOf(admin.get(forge('packs/'))), 'packs');
    expect(packs).toHaveLength(2);
    expect(at(packs[0], 'meta', 'imported_at')).toBe(
      '2026-01-15T08:01:00.000Z',
    );
    expect(at(packs[0], 'meta', 'commit')).toBe(at(reply.body, 'commit'));
  });
});

describe('millforge connector：compile', () => {
  it('模板编译：角色按成员数展开，build_id 递增，SOUL 带 sha256', async () => {
    const reply = await admin.post(forge('compile/'), { body: TEMPLATE });
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toMatchObject({
      ok: true,
      build_id: 'b-1',
      pack: 'millforge',
      team: 'alpha',
      lang: 'zh',
      source: 'template',
      fragments: ['core/baseline'],
      spawn_specs: [],
    });
    const roles = list(reply.body, 'roles');
    expect(
      roles.map((role) => `${text(role, 'role')}:${text(role, 'kind')}`),
    ).toEqual([
      'lead-role:leader',
      'worker-role:worker',
      'worker-role-2:worker',
      'critic-role:critic',
    ]);
    expect(roles[0]).toMatchObject({
      lines: 100,
      budget: 200,
      budget_ok: true,
    });
    expect(text(roles[0], 'soul')).toContain('- team: alpha');
    expect(at(roles[0], 'soul_sha256')).toBe(sha256(text(roles[0], 'soul')));

    expect(await build({ ...TEMPLATE, lang: 'en' })).toBe('b-2');
  });

  it('自定义 team.json：角色取 roles[]，kind 缺省首个 leader 其余 worker', async () => {
    const reply = await admin.post(forge('compile/'), {
      body: {
        pack: 'millforge',
        team: 'custom',
        team_json: {
          name: 'custom',
          roles: [
            { role: 'pm' },
            { role: 'dev' },
            { role: 'qa', kind: 'critic' },
            { role: 'dev' },
            { kind: 'worker' },
          ],
        },
      },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'source')).toBe('custom');
    expect(
      list(reply.body, 'roles').map(
        (role) => `${text(role, 'role')}:${text(role, 'kind')}`,
      ),
    ).toEqual(['pm:leader', 'dev:worker', 'qa:critic']);
  });

  it('失败出口：400 / 404 / 三种 422；-overbudget 仍 200 但首个角色超预算', async () => {
    const cases: [unknown, number, unknown][] = [
      ['oops', 400, { error: 'invalid request body' }],
      [{ pack: 'millforge' }, 400, { error: 'pack and team are required' }],
      [
        { pack: 'millforge', team: 'x' },
        400,
        { error: 'exactly one of template / team_json is required' },
      ],
      [
        { ...TEMPLATE, team_json: { roles: [] } },
        400,
        { error: 'exactly one of template / team_json is required' },
      ],
      [{ ...TEMPLATE, pack: 'ghost' }, 404, { error: 'pack not found: ghost' }],
      [
        { ...TEMPLATE, pack: 'broken-pack' },
        422,
        {
          stage: 'index',
          error: 'pack INDEX is not usable',
          stderr_tail:
            'INDEX.yaml: line 12: mapping values are not allowed here',
        },
      ],
      [
        { ...TEMPLATE, team: 'squad-fail' },
        422,
        { stage: 'compile', error: 'boom', stderr_tail: 'line1' },
      ],
      [
        {
          pack: 'millforge',
          team: 'x',
          template: { members: { leader: 0, workers: 0 } },
        },
        422,
        { stage: 'validate', error: 'team has no roles', stderr_tail: '' },
      ],
    ];
    for (const [body, status, expected] of cases) {
      const reply = await admin.post(forge('compile/'), { body });
      expect(reply.status).toBe(status);
      expect(reply.body).toEqual(expected);
    }
    // 失败不占 build 号。
    const over = await admin.post(forge('compile/'), {
      body: { ...TEMPLATE, team: 'squad-overbudget' },
    });
    expect(over.status).toBe(200);
    expect(at(over.body, 'build_id')).toBe('b-1');
    expect(list(over.body, 'roles')[0]).toMatchObject({
      lines: 260,
      budget_ok: false,
    });
    expect(list(over.body, 'roles')[1]).toMatchObject({ budget_ok: true });
  });
});

describe('millforge connector：preflight → inject → rollback', () => {
  const MAPPING = { 'lead-role': 'alpha-lead', 'worker-role': 'coder' };

  it('preflight：只读，逐目标报告 differs / empty / error 与冲突数', async () => {
    const id = await build();
    const reply = await admin.post(forge('inject/preflight/'), {
      body: {
        build_id: id,
        mapping: {
          ...MAPPING,
          'worker-role-2': 'ghost',
          nope: 'tester',
          'critic-role': '',
        },
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ build_id: 'b-1', conflict_count: 1 });
    const targets = list(reply.body, 'targets');
    expect(targets).toHaveLength(4);
    expect(targets[0]).toMatchObject({
      worker: 'alpha-lead',
      role_id: 'lead-role',
      state: 'differs',
      prev_len: LEAD_SOUL.length,
      prev_head: LEAD_SOUL.slice(0, 80),
      prev_sha256: sha256(LEAD_SOUL),
    });
    expect(text(targets[0], 'new_sha256')).toMatch(/^[a-f0-9]{64}$/);
    expect(targets[1]).toMatchObject({
      worker: 'coder',
      state: 'empty',
      prev_len: 0,
      prev_head: '',
    });
    expect(at(targets[1], 'prev_sha256')).toBeUndefined();
    expect(targets[2]).toMatchObject({
      worker: 'ghost',
      state: 'error',
      error: 'worker ghost not found',
    });
    expect(targets[3]).toMatchObject({
      worker: 'tester',
      role_id: 'nope',
      state: 'error',
      error: 'unknown role nope',
    });
    expect(soulOf('alpha-lead')).toBe(LEAD_SOUL);

    const missing = await admin.post(forge('inject/preflight/'), {
      body: { build_id: 'b-404', mapping: {} },
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'build not found' });
  });

  it('inject：有冲突且未确认覆盖 → 409，什么都不写', async () => {
    const id = await build();
    const reply = await admin.post(forge('inject/'), {
      body: { build_id: id, team: 'alpha', mapping: MAPPING },
    });
    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({ error: 'soul differs; overwrite required' });
    expect(soulOf('alpha-lead')).toBe(LEAD_SOUL);
    expect(soulOf('coder')).toBe('');
    expect(
      list(await bodyOf(admin.get(forge('injections/'))), 'injections'),
    ).toHaveLength(1);
  });

  it('inject(overwrite) → 历史新增 → 再注入 unchanged → rollback 恢复 → 再 rollback 404', async () => {
    const id = await build();
    const compiled = mock.ctx.state.catalog.millforge.builds[id];
    const leadSoul = compiled?.roles[0]?.soul ?? '';

    const reply = await admin.post(forge('inject/'), {
      body: { build_id: id, team: 'alpha', mapping: MAPPING, overwrite: true },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      ok: true,
      build_id: 'b-1',
      team: 'alpha',
      partial: false,
      souls: [
        {
          worker: 'alpha-lead',
          role_id: 'lead-role',
          status: 'ok',
          verified: true,
          mode: 'overwrite',
          prev_sha256: sha256(LEAD_SOUL),
        },
        {
          worker: 'coder',
          role_id: 'worker-role',
          status: 'ok',
          verified: true,
          mode: 'apply',
        },
      ],
      created: [],
      core_skill: { status: 'skipped' },
    });
    expect(soulOf('alpha-lead')).toBe(leadSoul);
    expect(soulOf('coder')).toContain('# WORKER SOUL');

    // 历史：新的在前，id 接着种子往下排。
    const history = list(
      await bodyOf(admin.get(forge('injections/'))),
      'injections',
    );
    expect(history.map((item) => text(item, 'id'))).toEqual(['i-2', 'i-1']);
    expect(history[0]).toMatchObject({
      at: BOOT_ISO,
      build_id: 'b-1',
      partial: false,
    });

    // preflight 现在全是 same；不带 overwrite 再注入不再 409。
    const again = await bodyOf(
      admin.post(forge('inject/preflight/'), {
        body: { build_id: id, mapping: MAPPING },
      }),
    );
    expect(at(again, 'conflict_count')).toBe(0);
    expect(list(again, 'targets').map((row) => text(row, 'state'))).toEqual([
      'same',
      'same',
    ]);
    const repeat = await admin.post(forge('inject/'), {
      body: { build_id: id, team: 'alpha', mapping: MAPPING },
    });
    expect(repeat.status).toBe(200);
    expect(
      list(repeat.body, 'souls').map((entry) => text(entry, 'status')),
    ).toEqual(['unchanged', 'unchanged']);

    const rolled = await admin.post(forge('rollback/'), {
      body: { worker: 'alpha-lead' },
    });
    expect(rolled.status).toBe(200);
    expect(rolled.body).toEqual({
      ok: true,
      worker: 'alpha-lead',
      restored_sha256: sha256(LEAD_SOUL),
      backup_at: BOOT_ISO,
      verified: true,
    });
    expect(soulOf('alpha-lead')).toBe(LEAD_SOUL);
    const after = list(
      await bodyOf(admin.get(forge('injections/'))),
      'injections',
    );
    expect(after.map((item) => text(item, 'id'))).toEqual([
      'i-4',
      'i-3',
      'i-2',
      'i-1',
    ]);
    expect(list(after[0], 'souls')).toEqual([
      {
        worker: 'alpha-lead',
        role_id: '',
        status: 'ok',
        verified: true,
        mode: 'rollback',
      },
    ]);

    const none = await admin.post(forge('rollback/'), {
      body: { worker: 'alpha-lead' },
    });
    expect(none.status).toBe(404);
    expect(none.body).toEqual({ error: 'no backup' });
    // 首次写入（apply）不留备份。
    expect(
      await statusOf(
        admin.post(forge('rollback/'), { body: { worker: 'coder' } }),
      ),
    ).toBe(404);
  });

  it('rollback：种子自带 alpha-lead 的备份，可直接恢复', async () => {
    const reply = await admin.post(forge('rollback/'), {
      body: { worker: 'alpha-lead' },
    });
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'restored_sha256')).toBe(sha256('old soul'));
    expect(soulOf('alpha-lead')).toBe('old soul');
  });

  it('inject：逐项成败如实回报（partial），失败项不落地；超预算 422；未知 build 404', async () => {
    const id = await build();
    const reply = await admin.post(forge('inject/'), {
      body: {
        build_id: id,
        team: 'alpha',
        mapping: { 'worker-role': 'coder', 'worker-role-2': 'ghost' },
        core_skill: true,
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      ok: true,
      partial: true,
      souls: [
        { worker: 'coder', status: 'ok', mode: 'apply' },
        { worker: 'ghost', status: 'error', error: 'worker ghost not found' },
      ],
      core_skill: {
        status: 'ok',
        skill: 'millforge-core',
        assigned: ['coder'],
      },
    });
    expect(soulOf('ghost')).toBe('');

    const over = await build({ ...TEMPLATE, team: 'squad-overbudget' });
    const refused = await admin.post(forge('inject/'), {
      body: { build_id: over, team: 'alpha', mapping: {} },
    });
    expect(refused.status).toBe(422);
    expect(refused.body).toEqual({ error: 'budget check failed' });

    const missing = await admin.post(forge('inject/'), {
      body: { build_id: 'b-404' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'build not found' });
    const invalid = await admin.post(forge('inject/'), { body: 'oops' });
    expect(invalid.status).toBe(400);
  });

  it('新建模式：create_workers 建出的 Worker 在 Workers / Teams 各处可见，并广播 worker.created', async () => {
    const created: unknown[] = [];
    mock.ctx.events.on('worker.created', (payload) => created.push(payload));
    const id = await build();

    const reply = await admin.post(forge('inject/'), {
      body: {
        build_id: id,
        team: 'alpha',
        create_workers: [
          {
            name: 'forge-dev',
            role_id: 'worker-role',
            runtime: 'openclaw',
            model: 'qwen3-max',
            role: 'worker',
          },
          // 团队已有负责人：新来的降为普通成员。
          { name: 'forge-lead', role_id: 'lead-role', role: 'team_leader' },
          { name: 'Bad Name', role_id: 'worker-role' },
          { name: 'coder', role_id: 'worker-role' },
          { name: 'forge-x', role_id: 'nope' },
        ],
        core_skill: true,
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({
      partial: true,
      souls: [],
      created: [
        {
          name: 'forge-dev',
          role_id: 'worker-role',
          status: 'ok',
          verified: true,
          mode: 'apply',
        },
        { name: 'forge-lead', status: 'ok' },
        { name: 'Bad Name', status: 'error', error: 'invalid worker name' },
        {
          name: 'coder',
          status: 'error',
          error: 'worker coder already exists',
        },
        { name: 'forge-x', status: 'error', error: 'unknown role nope' },
      ],
      core_skill: { status: 'ok', assigned: ['forge-dev', 'forge-lead'] },
    });
    expect(created).toEqual([
      { name: 'forge-dev', runtime: 'openclaw' },
      { name: 'forge-lead', runtime: 'qwenpaw' },
    ]);

    const detail = await bodyOf(
      admin.get('/api/agentteams/workers/forge-dev/'),
    );
    expect(detail).toMatchObject({
      name: 'forge-dev',
      phase: 'Pending',
      runtime: 'openclaw',
      model: 'qwen3-max',
      team: 'alpha',
      role: 'worker',
    });
    expect(soulOf('forge-dev')).toContain('# WORKER SOUL');
    expect(
      at(
        await bodyOf(admin.get('/api/agentteams/workers/forge-lead/')),
        'role',
      ),
    ).toBe('worker');
    expect(
      at(await bodyOf(admin.get('/api/agentteams/workers/')), 'total'),
    ).toBe(14);
    const teams = (await bodyOf(
      admin.get('/api/agentteams/teams/'),
    )) as unknown[];
    expect(teams[0]).toMatchObject({
      leaderName: 'alpha-lead',
      totalWorkers: 6,
      workerNames: ['coder', 'reviewer', 'tester', 'forge-dev', 'forge-lead'],
    });
  });

  it('新建模式：团队不存在时 Worker 不入队；apply_soul=false 不写 SOUL', async () => {
    const id = await build();
    const reply = await admin.post(forge('inject/'), {
      body: {
        build_id: id,
        team: 'not-yet',
        apply_soul: false,
        mapping: { 'lead-role': 'alpha-lead' },
        create_workers: [{ name: 'forge-solo', role_id: 'worker-role' }],
      },
    });
    expect(reply.status).toBe(200);
    // apply_soul=false：mapping 被忽略（不会因为冲突 409，也不改写 SOUL）。
    expect(reply.body).toMatchObject({ partial: false, souls: [] });
    expect(soulOf('alpha-lead')).toBe(LEAD_SOUL);
    expect(soulOf('forge-solo')).toBe('');
    expect(
      await bodyOf(admin.get('/api/agentteams/workers/forge-solo/')),
    ).toMatchObject({ team: '', role: '', runtime: 'qwenpaw' });
  });
});

describe('millforge connector：prompt / parse-team-json / 审计', () => {
  it('prompt：把表单拼成提示词', async () => {
    const reply = await admin.post(forge('prompt/'), {
      body: {
        pack: 'millforge',
        form: {
          team_name: '增长小队',
          members: '1 负责人 + 2 成员',
          task_types: '数据分析',
          runtime: 'qwenpaw',
          pains: '交付慢',
        },
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ ok: true, pack: 'millforge' });
    const prompt = text(reply.body, 'prompt');
    expect(prompt).toContain('模板包 millforge');
    expect(prompt).toContain('- 团队名：增长小队');
    expect(prompt).toContain('- 痛点：交付慢');
  });

  it('parse-team-json：从 LLM 回复里抠出 JSON；逐项报告校验错误', async () => {
    const team = { name: 'growth', roles: [{ role: 'pm' }, { role: 'dev' }] };
    const good = await admin.post(forge('parse-team-json/'), {
      body: { text: `好的，结果如下：\n${JSON.stringify(team)}\n以上。` },
    });
    expect(good.status).toBe(200);
    expect(good.body).toEqual({ ok: true, team });

    const cases: [string, unknown[]][] = [
      ['完全不是 JSON', [{ path: '', message: 'invalid JSON' }]],
      ['{ broken', [{ path: '', message: 'invalid JSON' }]],
      [
        '{}',
        [
          { path: 'name', message: 'required' },
          { path: 'roles', message: 'required' },
        ],
      ],
      [
        JSON.stringify({ name: 'x', roles: [{ role: 'pm' }, {}] }),
        [{ path: 'roles.1.role', message: 'required' }],
      ],
    ];
    for (const [raw, errors] of cases) {
      const reply = await admin.post(forge('parse-team-json/'), {
        body: { text: raw },
      });
      expect(reply.status).toBe(200);
      expect(reply.body).toEqual({ ok: false, errors });
    }
  });

  it('connector 域不是 Controller 代理：写操作不产生代理审计', async () => {
    await admin.put(forge('source/'), { body: { kind: 'gitcode' } });
    await admin.post(forge('import/'));
    const id = await build();
    await admin.post(forge('inject/'), {
      body: {
        build_id: id,
        team: 'alpha',
        mapping: { 'worker-role': 'coder' },
      },
    });
    await admin.get(forge('index/'));
    expect(runtimeAudit()).toEqual([]);
  });
});
