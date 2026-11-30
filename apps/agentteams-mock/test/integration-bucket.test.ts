import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';

import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, list, loginAs, text } from './helpers';

/**
 * 接缝 4：Worker / Team 文件区（B4d）与桶浏览器、技能中心（B5a）看到的是同一个主桶，
 * 而且种子对象启动时就在桶里（不需要先访问哪条文件路由）。
 */
const API = '/api/agentteams';
const MAIN = 'agentteams-fs';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

/** 桶浏览器某一层的 key 列表。 */
async function browse(prefix: string, bucket = MAIN): Promise<string[]> {
  const reply = await admin.get(
    `${API}/storage/buckets/${bucket}/objects/?prefix=${encodeURIComponent(prefix)}`,
  );
  expect(reply.status).toBe(200);
  return list(reply.body, 'objects').map((object) => text(object, 'key'));
}

/** Worker 文件区某一层的 key 列表。 */
async function workerFiles(worker: string, prefix = ''): Promise<string[]> {
  const reply = await admin.get(
    `${API}/workers/${worker}/files/?prefix=${encodeURIComponent(prefix)}`,
  );
  expect(reply.status).toBe(200);
  return list(reply.body, 'objects').map((object) => text(object, 'key'));
}

function fileForm(name: string, content: string): FormData {
  const form = new FormData();
  form.append('file', new File([Buffer.from(content)], name));
  return form;
}

describe('种子对象启动时就在主桶里', () => {
  it('全新启动、不碰任何 Worker 文件路由：桶浏览器直接列出 Worker / Team 的文件与 Worker 技能', async () => {
    // 这一条里第一个业务请求就是桶浏览器。
    expect(await browse('alpha-lead/')).toEqual([
      'alpha-lead/AGENTS.md',
      'alpha-lead/SOUL.md',
      'alpha-lead/logs/',
      'alpha-lead/output/',
    ]);
    expect(await browse('alpha-lead/output/')).toEqual([
      'alpha-lead/output/diagram.png',
      'alpha-lead/output/report.html',
    ]);
    expect(await browse('coder/')).toEqual(['coder/AGENTS.md']);
    expect(await browse('teams/alpha/')).toEqual([
      'teams/alpha/readme.md',
      'teams/alpha/shared/',
    ]);
    expect(await browse('agents/alpha-lead/skills/web-search/')).toEqual([
      'agents/alpha-lead/skills/web-search/SKILL.md',
      'agents/alpha-lead/skills/web-search/run.sh',
    ]);
    // 收件箱是空的：没有「待并入」的对象。
    expect(mock.ctx.state.workerRuntime.objects).toEqual({});
  });

  it('桶浏览器与 Worker 文件区是同一份：两边下载到的内容一致', async () => {
    const key = encodeURIComponent('alpha-lead/SOUL.md');
    const viaBucket = await admin.get(
      `${API}/storage/download/?bucket=${MAIN}&key=${key}`,
    );
    const viaWorker = await admin.get(
      `${API}/workers/alpha-lead/files/download/?key=${key}`,
    );
    expect(viaWorker.status).toBe(200);
    expect(viaBucket.status).toBe(200);
    expect(viaBucket.text).toBe(viaWorker.text);
    expect(viaWorker.text).toContain('# SOUL');
  });

  it('seed: empty：主桶是空的，Worker 文件区也是空的', async () => {
    const reset = await admin.post('/__mock/reset', {
      body: { seed: 'empty' },
    });
    expect(reset.status).toBe(200);
    expect(await browse('')).toEqual([]);
    expect(
      Object.keys(
        mock.ctx.state.assets.storage.buckets[MAIN]?.objects ?? { x: 1 },
      ),
    ).toEqual([]);
    expect(mock.ctx.state.workerRuntime.objects).toEqual({});
    expect(await workerFiles('alpha-lead')).toEqual([]);
  });

  it('reset 回缺省种子后对象又都在', async () => {
    await admin.post('/__mock/reset', { body: { seed: 'empty' } });
    await admin.post('/__mock/reset', { body: { seed: 'default' } });
    admin = await loginAs(mock.app, 'admin');
    expect(await browse('coder/')).toEqual(['coder/AGENTS.md']);
  });
});

describe('两边的写互相可见', () => {
  it('上传 Worker 文件 → 桶浏览器里出现；桶浏览器删掉 → Worker 文件区里消失', async () => {
    const upload = await admin.post(
      `${API}/workers/alpha-lead/files/upload/?prefix=${encodeURIComponent('notes/')}`,
      { body: fileForm('todo.txt', 'hello') },
    );
    expect(upload.status).toBe(200);
    expect(at(upload.body, 'key')).toBe('alpha-lead/notes/todo.txt');
    expect(await browse('alpha-lead/notes/')).toEqual([
      'alpha-lead/notes/todo.txt',
    ]);
    // 没有 {name}/ 目录的 Worker 落到 agents/{name}/（源的规则），桶浏览器里也在那里。
    await admin.post(`${API}/workers/tester/files/upload/`, {
      body: fileForm('memo.txt', 'x'),
    });
    expect(await browse('agents/tester/')).toEqual(['agents/tester/memo.txt']);

    const remove = await admin.post(
      `${API}/storage/buckets/${MAIN}/bulk-delete/`,
      {
        body: {
          keys: [
            'alpha-lead/notes/todo.txt',
            'alpha-lead/AGENTS.md',
            'agents/tester/memo.txt',
          ],
        },
      },
    );
    expect(remove.status).toBe(200);
    expect(await workerFiles('tester')).toEqual([]);
    expect(await workerFiles('alpha-lead')).toEqual([
      'alpha-lead/logs/',
      'alpha-lead/output/',
      'alpha-lead/SOUL.md',
    ]);
  });

  it('控制面写进 workerRuntime.objects 的对象当场并入主桶', async () => {
    const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
      body: {
        objects: {
          'tester/injected.txt': {
            base64: Buffer.from('x').toString('base64'),
            contentType: 'text/plain',
            lastModified: '2026-01-15T00:00:00.000Z',
          },
        },
      },
    });
    expect(reply.status).toBe(200);
    expect(mock.ctx.state.workerRuntime.objects).toEqual({});
    // 第一个读它的是桶浏览器，不是 Worker 文件路由。
    expect(await browse('tester/')).toEqual(['tester/injected.txt']);
    expect(await workerFiles('tester')).toEqual(['tester/injected.txt']);
  });

  it('走 POST /packages 上传的全局技能出现在技能中心列表里（custom），Worker 技能上传的不出现', async () => {
    const before = await bodyOf(admin.get(`${API}/skills/`));
    expect(at(before, 'total')).toBe(4);

    const pkg = zipSync({
      'pdf-export/SKILL.md': strToU8(
        '---\nname: pdf-export\ndescription: 把页面导出成 PDF\n---\n\n# pdf-export\n',
      ),
      'pdf-export/scripts/run.sh': strToU8('#!/bin/sh\necho ok\n'),
    });
    const form = new FormData();
    form.append(
      'file',
      new File([Buffer.from(pkg)], 'pdf-export.zip', {
        type: 'application/zip',
      }),
    );
    const uploaded = await admin.post(`${API}/packages/`, { body: form });
    expect(uploaded.status).toBe(200);
    expect(at(uploaded.body, 'packageUri')).toBe('global:pdf-export');

    const after = await bodyOf(admin.get(`${API}/skills/`));
    expect(at(after, 'total')).toBe(5);
    const row = list(after, 'skills').find(
      (skill) => text(skill, 'name') === 'pdf-export',
    );
    expect(row).toMatchObject({
      name: 'pdf-export',
      source: 'custom',
      description: '把页面导出成 PDF',
    });
    expect(await browse('agents/global/skills/pdf-export/')).toEqual([
      'agents/global/skills/pdf-export/.agentteams-custom',
      'agents/global/skills/pdf-export/SKILL.md',
      'agents/global/skills/pdf-export/scripts/',
    ]);

    // Worker 自己的技能（种子里 alpha-lead 的 web-search 副本）只在 Worker 名下，
    // 技能中心里的 web-search 仍是全局内置那一份。
    expect(
      await bodyOf(admin.get(`${API}/workers/alpha-lead/skills/`)),
    ).toEqual({ skills: ['web-search'] });
    expect(
      list(after, 'skills')
        .filter((skill) => text(skill, 'name') === 'web-search')
        .map((skill) => text(skill, 'source')),
    ).toEqual(['builtin']);
  });
});
