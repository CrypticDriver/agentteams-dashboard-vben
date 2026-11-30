#!/usr/bin/env node
/**
 * 从 agentteams-docs/inventory/05-api-contract-matrix-auth-misc.md 的 8.5 节
 * 抽出种子夹具（jsonc 代码块），生成 src/state/seed/matrix-fixture.json。
 *
 * 夹具以盘点文档为唯一来源，不手抄；文档改了就重跑：
 *   node apps/agentteams-mock/scripts/extract-matrix-fixture.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const docPath = fileURLToPath(
  new URL(
    '../../../agentteams-docs/inventory/05-api-contract-matrix-auth-misc.md',
    import.meta.url,
  ),
);
const outPath = fileURLToPath(
  new URL('../src/state/seed/matrix-fixture.json', import.meta.url),
);

const lines = readFileSync(docPath, 'utf8').split('\n');
const start = lines.findIndex((l) => l.startsWith('### 8.5 '));
const end = lines.findIndex((l) => l.startsWith('### 8.6 '));
if (start === -1 || end === -1) throw new Error('8.5 / 8.6 heading not found');

const blocks = [];
let current = null;
for (const line of lines.slice(start, end)) {
  if (current === null) {
    if (line.trim() === '```json') current = [];
    continue;
  }
  if (line.trim() === '```') {
    blocks.push(current);
    current = null;
    continue;
  }
  // 只去掉整行注释；字符串里的 `//`（mxc://、https://）不动
  if (line.trim().startsWith('//')) continue;
  current.push(line);
}

const parsed = blocks.map((b, i) => {
  try {
    return JSON.parse(b.join('\n'));
  } catch (error) {
    throw new Error(`block #${i} is not valid JSON: ${error.message}`, {
      cause: error,
    });
  }
});

const usersBlock = parsed.find((b) => Array.isArray(b.users));
const mediaBlock = parsed.find((b) => Array.isArray(b.media));
const rooms = parsed.filter((b) => typeof b.room_id === 'string');
if (!usersBlock || !mediaBlock || rooms.length === 0) {
  throw new Error('fixture blocks missing');
}

const fixture = {
  server_name: usersBlock.server_name,
  homeserver: usersBlock.homeserver,
  users: usersBlock.users,
  media: mediaBlock.media,
  rooms,
};
writeFileSync(outPath, `${JSON.stringify(fixture, null, 2)}\n`);
process.stdout.write(
  `wrote ${outPath}: ${fixture.users.length} users, ${fixture.media.length} media, ${rooms.length} rooms, ${rooms.reduce((n, r) => n + r.events.length, 0)} handwritten events`,
);
