export interface RequestLogEntry {
  /** 日志序号（reset 后从 1 重新计）。 */
  n: number;
  ts: number;
  method: string;
  /** 路由名（`matrix.sync` 等，05 §9.1）；未实现的路径为 `unimplemented`。 */
  route: string;
  path: string;
  room_id?: string;
  user_id?: string;
  query: Record<string, string>;
  /** 只记 JSON；multipart 记 `{ filename, content_type, size }`。 */
  body?: unknown;
  /** 请求仍在处理（挂起的 sync / hang 故障）时为 null。 */
  status: null | number;
  /** 命中的故障规则 id。 */
  fault?: string;
}

const MAX_ENTRIES = 1000;

export class RequestLog {
  private counter = 0;
  private entries: RequestLogEntry[] = [];

  begin(entry: Omit<RequestLogEntry, 'n' | 'status'>): RequestLogEntry {
    const full: RequestLogEntry = { n: ++this.counter, ...entry, status: null };
    this.entries.push(full);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }
    return full;
  }

  clear(): void {
    this.entries = [];
    this.counter = 0;
  }

  list(filter: {
    after?: number;
    route?: string;
    user?: string;
  }): RequestLogEntry[] {
    return this.entries.filter((entry) => {
      if (filter.after !== undefined && entry.n <= filter.after) return false;
      if (
        filter.route !== undefined &&
        !matchRoute(filter.route, entry.route)
      ) {
        return false;
      }
      if (filter.user !== undefined && entry.user_id !== filter.user) {
        return false;
      }
      return true;
    });
  }
}

/** 路由名匹配：`matrix.*` / `*` 为后缀通配，其余精确匹配。 */
export function matchRoute(pattern: string, route: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) return route.startsWith(pattern.slice(0, -1));
  return pattern === route;
}

export interface UnimplementedEntry {
  method: string;
  path: string;
  count: number;
  first_ts: number;
  last_ts: number;
}

/** 命中 501 兜底的 `/api/*` 请求（按 method + path 聚合）；不随 reset 清空。 */
export class UnimplementedLog {
  private readonly entries = new Map<string, UnimplementedEntry>();

  clear(): void {
    this.entries.clear();
  }

  list(): UnimplementedEntry[] {
    return [...this.entries.values()];
  }

  record(method: string, path: string, ts: number): void {
    const key = `${method} ${path}`;
    const hit = this.entries.get(key);
    if (hit) {
      hit.count += 1;
      hit.last_ts = ts;
      return;
    }
    this.entries.set(key, {
      method,
      path,
      count: 1,
      first_ts: ts,
      last_ts: ts,
    });
  }
}
