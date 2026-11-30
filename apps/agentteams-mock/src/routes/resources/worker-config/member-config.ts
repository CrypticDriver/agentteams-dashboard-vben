import type { MockContext } from '../../../context';
import type {
  MemberConfigEntry,
  SurfaceField,
} from '../../../state/slices/worker-config';
import type { Ctx, JsonObject } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { param, query, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import {
  ensureMemberConfig,
  pick,
} from '../../../state/slices/worker-config/store';
import { isRecord } from '../../../types';
import {
  BASE,
  deepEqual,
  invalidWorkerName,
  isValidNameSegment,
  localFail,
  upstream,
} from './shared';

/**
 * 盘点 03 §4.2 / §4.3：member-config（openclaw / hermes，rev 乐观锁 + 回滚）与 runtime surface。
 *
 * 错误体是 Controller member-config 面的 `{ error: "<机器码>", ...detail }`。
 */

const MASK = '***';

interface Leaf {
  field: SurfaceField;
  /** 具体的点分路径（通配段已代入实际键）。 */
  key: string;
  path: string[];
  value: unknown;
}

interface Resolved {
  entry: MemberConfigEntry;
  fields: SurfaceField[];
}

function matchField(
  fields: SurfaceField[],
  path: string[],
): SurfaceField | undefined {
  return fields.find((field) => {
    const segments = field.key.split('.');
    return (
      segments.length === path.length &&
      segments.every((segment, i) => segment === '*' || segment === path[i])
    );
  });
}

function hasDeeperField(fields: SurfaceField[], path: string[]): boolean {
  return fields.some((field) => {
    const segments = field.key.split('.');
    return (
      segments.length > path.length &&
      path.every((part, i) => segments[i] === '*' || segments[i] === part)
    );
  });
}

/** 把嵌套 patch 拆成叶子；surface 没声明的路径记进 unknown。 */
function collectLeaves(
  fields: SurfaceField[],
  node: JsonObject,
  prefix: string[],
  leaves: Leaf[],
  unknown: string[],
): void {
  for (const [name, value] of Object.entries(node)) {
    const path = [...prefix, name];
    const field = name === '__proto__' ? undefined : matchField(fields, path);
    if (field) {
      leaves.push({ field, key: path.join('.'), path, value });
    } else if (
      name !== '__proto__' &&
      isRecord(value) &&
      hasDeeperField(fields, path)
    ) {
      collectLeaves(fields, value, path, leaves, unknown);
    } else {
      unknown.push(path.join('.'));
    }
  }
}

function getPath(doc: JsonObject, path: string[]): unknown {
  let current: unknown = doc;
  for (const part of path) {
    if (!isRecord(current) || !Object.hasOwn(current, part)) return undefined;
    current = current[part];
  }
  return current;
}

function setPath(doc: JsonObject, path: string[], value: unknown): void {
  let cursor = doc;
  for (const part of path.slice(0, -1)) {
    const child = Object.hasOwn(cursor, part) ? cursor[part] : undefined;
    if (isRecord(child)) {
      cursor = child;
    } else {
      const created: JsonObject = {};
      cursor[part] = created;
      cursor = created;
    }
  }
  const last = path.at(-1);
  if (last !== undefined) cursor[last] = structuredClone(value);
}

/** 字段 key（可含 `*`）在文档里对应的具体路径。 */
function expand(
  doc: unknown,
  segments: string[],
  prefix: string[],
): string[][] {
  const [head, ...rest] = segments;
  if (head === undefined) return [prefix];
  if (head !== '*') {
    const child =
      isRecord(doc) && Object.hasOwn(doc, head) ? doc[head] : undefined;
    return expand(child, rest, [...prefix, head]);
  }
  if (!isRecord(doc)) return [];
  return Object.keys(doc).flatMap((name) =>
    expand(doc[name], rest, [...prefix, name]),
  );
}

/** 读接口的 values：敏感叶子恒为 `"***"`。 */
function masked(values: JsonObject, fields: SurfaceField[]): JsonObject {
  const out = structuredClone(values);
  for (const field of fields) {
    if (field.sensitive !== true) continue;
    for (const path of expand(out, field.key.split('.'), [])) {
      const value = getPath(out, path);
      if (value !== undefined && value !== null && value !== '') {
        setPath(out, path, MASK);
      }
    }
  }
  return out;
}

/** 需重启的字段里，磁盘值与运行快照不同的那些（按 surface 声明顺序）。 */
function pendingRestartOf(
  entry: MemberConfigEntry,
  fields: SurfaceField[],
): string[] {
  const pending: string[] = [];
  for (const field of fields) {
    if (field.applies !== 'restart') continue;
    const segments = field.key.split('.');
    const paths = [
      ...expand(entry.values, segments, []),
      ...expand(entry.running, segments, []),
    ];
    for (const path of paths) {
      const key = path.join('.');
      if (pending.includes(key)) continue;
      if (
        !deepEqual(getPath(entry.values, path), getPath(entry.running, path))
      ) {
        pending.push(key);
      }
    }
  }
  return pending;
}

function refreshApplied(
  entry: MemberConfigEntry,
  fields: SurfaceField[],
): void {
  entry.pendingRestart = pendingRestartOf(entry, fields);
  entry.applied = entry.pendingRestart.length > 0 ? 'pending' : 'applied';
}

function isStringList(value: unknown): boolean {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

/** 类型 / 枚举 / 端口范围校验；通过返回 undefined，否则返回 detail 文案。 */
function invalidDetail(leaf: Leaf): string | undefined {
  const { field, value } = leaf;
  if (field.sensitive === true && value === MASK) return undefined;
  if (
    field.enum &&
    !(typeof value === 'string' && field.enum.includes(value))
  ) {
    return `must be one of: ${field.enum.join(', ')}`;
  }
  switch (field.type) {
    case 'array': {
      return Array.isArray(value) ? undefined : 'expected an array';
    }
    case 'bool':
    case 'boolean': {
      return typeof value === 'boolean' ? undefined : 'expected a boolean';
    }
    case 'enum':
    case 'secret':
    case 'string': {
      return typeof value === 'string' ? undefined : 'expected a string';
    }
    case 'float':
    case 'int':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 'expected a number';
      }
      if (field.type === 'int' && !Number.isInteger(value)) {
        return 'expected an integer';
      }
      if (
        leaf.key.endsWith('.port') &&
        (!Number.isInteger(value) || value < 1 || value > 65_535)
      ) {
        return 'port must be an integer between 1 and 65535';
      }
      return undefined;
    }
    case 'object':
    case 'record': {
      return isRecord(value) ? undefined : 'expected an object';
    }
    case 'string-list': {
      return isStringList(value) ? undefined : 'expected a list of strings';
    }
    default: {
      return undefined;
    }
  }
}

export function registerMemberConfig(ctx: MockContext): void {
  const { api, state } = ctx;
  const path = `${BASE}/members/:name/config`;

  /** 成员不存在 → 404；runtime 没有 surface adapter → 409 runtime_unknown。 */
  function resolve(c: Ctx, name: string): Resolved | Response {
    const slice = state.workerConfig;
    const worker = findWorker(state, name);
    if (!worker) {
      return upstream(
        c,
        { error: 'not_found', message: `member ${name} not found` },
        404,
      );
    }
    const surface = pick(slice.surfaces, worker.runtime);
    const entry = ensureMemberConfig(slice, name, worker.runtime);
    if (!surface || !entry) {
      return upstream(
        c,
        {
          error: 'runtime_unknown',
          runtime: worker.runtime,
          supported: Object.keys(slice.surfaces),
        },
        409,
      );
    }
    return { entry, fields: surface.faces.flatMap((face) => face.fields) };
  }

  /** 写入 / 回滚前：把当前文档按当前 rev 存进历史，并签发新 rev。 */
  function archive(entry: MemberConfigEntry): string {
    const replaced = entry.rev;
    entry.history.push({
      rev: replaced,
      values: structuredClone(entry.values),
    });
    const limit = Math.max(1, state.workerConfig.switches.historyLimit);
    while (entry.history.length > limit) entry.history.shift();
    entry.revSeq += 1;
    entry.rev = `rev-${entry.revSeq}`;
    return replaced;
  }

  function writeResult(
    resolved: Resolved,
    replaced: string,
    unsupported: { key: string; reason: string }[],
  ): JsonObject {
    const { entry, fields } = resolved;
    return {
      runtime: entry.runtime,
      rev: entry.rev,
      values: masked(entry.values, fields),
      applied: entry.applied,
      pendingRestart: entry.pendingRestart,
      unsupported,
      snapshot: { rev: replaced },
    };
  }

  api.get(
    path,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const denied = ctx.rbac.serverSide(c, 'view', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const resolved = resolve(c, name);
      if (resolved instanceof Response) return resolved;
      const { entry, fields } = resolved;
      return upstream(c, {
        runtime: entry.runtime,
        rev: entry.rev,
        values: masked(entry.values, fields),
        applied: entry.applied,
        pendingRestart: entry.pendingRestart,
      });
    },
    { name: 'workerConfig.memberConfig.get', audit: 'proxy' },
  );

  api.put(
    path,
    async (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      // 源转发到的上游路径不在 /api/v1 下，且带 `if-rev`（审计按它记）。
      const ifRev = query(c, 'if-rev');
      const suffix =
        ifRev === undefined ? '' : `?if-rev=${encodeURIComponent(ifRev)}`;
      proxyAuditPath(
        c,
        `/api/members/${encodeURIComponent(name)}/config${suffix}`,
      );
      const down = ctx.controllerDown(c);
      if (down) return down;
      const resolved = resolve(c, name);
      if (resolved instanceof Response) return resolved;
      const { entry, fields } = resolved;

      const body = await readJson(c);
      const patch = isRecord(body) ? body.patch : undefined;
      if (!isRecord(patch)) {
        return upstream(
          c,
          { error: 'invalid_body', detail: 'body must be {"patch": {...}}' },
          400,
        );
      }
      const expected = query(c, 'if-rev');
      if (expected !== undefined && expected !== entry.rev) {
        return upstream(
          c,
          { error: 'stale_rev', current: entry.rev, expected },
          409,
        );
      }

      const leaves: Leaf[] = [];
      const unknown: string[] = [];
      collectLeaves(fields, patch, [], leaves, unknown);
      if (unknown.length > 0) {
        return upstream(c, { error: 'unknown_field', fields: unknown }, 422);
      }
      const rejected =
        pick(state.workerConfig.switches.unsupportedKeys, entry.runtime) ?? {};
      const unsupported: { key: string; reason: string }[] = [];
      const writable: Leaf[] = [];
      for (const leaf of leaves) {
        const reason =
          pick(rejected, leaf.key) ?? pick(rejected, leaf.field.key);
        if (reason === undefined) writable.push(leaf);
        else unsupported.push({ key: leaf.key, reason });
      }
      if (writable.length === 0) {
        return upstream(c, { error: 'no_writable_keys', unsupported }, 422);
      }
      for (const leaf of writable) {
        const detail = invalidDetail(leaf);
        if (detail !== undefined) {
          return upstream(
            c,
            { error: 'invalid_value', key: leaf.key, detail },
            422,
          );
        }
      }

      const replaced = archive(entry);
      for (const leaf of writable) {
        // `"***"` = 保持原密钥。
        if (leaf.field.sensitive === true && leaf.value === MASK) continue;
        setPath(entry.values, leaf.path, leaf.value);
      }
      refreshApplied(entry, fields);
      return upstream(c, writeResult(resolved, replaced, unsupported));
    },
    { name: 'workerConfig.memberConfig.put', audit: 'proxy' },
  );

  api.post(
    `${path}/rollback`,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const rev = query(c, 'rev');
      if (rev === undefined) return localFail(c, '缺少 rev 参数');
      proxyAuditPath(
        c,
        `/api/members/${encodeURIComponent(name)}/config/rollback?rev=${encodeURIComponent(rev)}`,
      );
      const down = ctx.controllerDown(c);
      if (down) return down;
      const resolved = resolve(c, name);
      if (resolved instanceof Response) return resolved;
      const { entry, fields } = resolved;

      // 源路由注释：Controller 校验 rev，未知时回 409。
      const snapshot = entry.history.findLast((item) => item.rev === rev);
      if (!snapshot) {
        return upstream(
          c,
          { error: 'unknown_rev', rev, current: entry.rev },
          409,
        );
      }
      const values = structuredClone(snapshot.values);
      const replaced = archive(entry);
      entry.values = values;
      refreshApplied(entry, fields);
      return upstream(c, writeResult(resolved, replaced, []));
    },
    { name: 'workerConfig.memberConfig.rollback', audit: 'proxy' },
  );

  api.get(
    `${BASE}/runtimes/:runtime/surface`,
    (c) => {
      const runtime = param(c, 'runtime');
      if (!isValidNameSegment(runtime)) {
        return localFail(c, '非法运行时名');
      }
      const down = ctx.controllerDown(c);
      if (down) return down;
      const surface = pick(state.workerConfig.surfaces, runtime);
      if (!surface) return upstream(c, { error: 'unknown runtime' }, 404);
      return upstream(c, surface);
    },
    { name: 'workerConfig.surface.get', audit: 'proxy' },
  );
}
