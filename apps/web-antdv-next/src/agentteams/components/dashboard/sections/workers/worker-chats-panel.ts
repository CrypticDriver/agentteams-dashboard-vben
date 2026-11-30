export interface ChatSpec {
  id: string;
  name?: string;
  session_id?: string;
  user_id?: string;
  channel?: string;
  created_at?: string;
  updated_at?: string;
  pinned?: boolean;
  archived?: boolean;
  source?: string;
  /** 子代理会话判据（QwenPaw ChatSpec 运行时口径，可选；旧 runtime 不投影）。 */
  meta?: null | Record<string, unknown>;
  parent_session_id?: string;
  root_session_id?: string;
  status?: string;
}

export interface ChatMessage {
  id?: string;
  type?: string;
  role?: string;
  content: unknown;
  status?: string;
}

export interface ChatDetail {
  messages?: ChatMessage[];
  status?: string;
}

export type LoadState = 'error' | 'hidden' | 'loading' | 'ready';
export type ChatStatus = '' | 'idle' | 'running';

export function renderContentBlock(block: unknown): string {
  // content 块可含工具调用/结果（契约 extra=allow）——保守渲染，不猜 schema：
  // 文本块直出，工具块压成单行标签，其余 JSON 截断
  if (typeof block === 'string') return block;
  if (block && typeof block === 'object') {
    const b = block as Record<string, unknown>;
    if (typeof b.text === 'string') return b.text;
    const name =
      typeof b.name === 'string'
        ? b.name
        : typeof b.tool_name === 'string'
          ? b.tool_name
          : typeof b.type === 'string' && String(b.type).startsWith('tool')
            ? String(b.type)
            : '';
    if (name) return `🔧 ${name}`;
    try {
      const s = JSON.stringify(b);
      return s.length > 200 ? `${s.slice(0, 200)}…` : s;
    } catch {
      return '[不可序列化的内容块]';
    }
  }
  return String(block ?? '');
}

export function formatTs(ts?: string): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ── 子代理会话（spawn）——运行时口径（移植自工作台插件 WorkerChatsShared）──
// QwenPaw 没有 /spawns 运行时路由：spawn 就是普通聊天会话，靠 ChatSpec
// 的 meta.spawn / source / session_id 前缀 / 父子链接区分（旧 runtime
// 只有前三种，无父子字段 → 树退化为扁平列表，不虚构层级）。

/** 会话树键：session_id 优先（父子链接都指向它），缺省回退 chat id。 */
export function spawnChatKey(c: ChatSpec): string {
  return String(c.session_id || c.id || '');
}

/** 是否子代理会话（QwenPaw ChatSpec 判据并集）。 */
export function isSpawnChat(c: ChatSpec): boolean {
  const meta = c.meta && typeof c.meta === 'object' ? c.meta : {};
  const sid = spawnChatKey(c);
  return (
    meta.spawn === true ||
    meta.spawn === 'true' ||
    c.source === 'spawn' ||
    // QwenPaw SessionSource 枚举实值（models.py:23）：chat | cron | subagent。
    c.source === 'subagent' ||
    sid.startsWith('sub-') ||
    !!c.parent_session_id ||
    !!c.root_session_id
  );
}

/** 树行：chat + 缩进深度 + 是否有子节点（caret 判定）。 */
export interface SpawnChatRow {
  chat: ChatSpec;
  depth: number;
  hasChildren: boolean;
}

/**
 * spawn 会话 → 扁平树行。父 session 不在本列表（属普通智能体会话）→
 * 该 spawn 落根层；无 parent 字段的旧 runtime 全部落根层（扁平列表）。
 */
export function buildSpawnChatRows(
  chats: ChatSpec[],
  collapsed: ReadonlySet<string> = new Set<string>(),
): SpawnChatRow[] {
  const byKey = new Map<string, ChatSpec>();
  for (const c of chats) {
    const k = spawnChatKey(c);
    if (!byKey.has(k)) byKey.set(k, c);
  }
  const kids = new Map<string, ChatSpec[]>();
  const roots: ChatSpec[] = [];
  for (const c of chats) {
    const parentId = c.parent_session_id || '';
    const parent = parentId ? byKey.get(parentId) : undefined;
    if (parent && parent !== c) {
      const k = spawnChatKey(parent);
      const arr = kids.get(k) ?? [];
      arr.push(c);
      kids.set(k, arr);
    } else {
      roots.push(c);
    }
  }
  const byUpdated = (a: ChatSpec, b: ChatSpec) =>
    String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  roots.sort(byUpdated);
  for (const arr of kids.values()) arr.sort(byUpdated);
  const out: SpawnChatRow[] = [];
  const seen = new Set<string>();
  // 折叠节点的整棵子树标记为「有意隐藏」——末段兜底不得把它们当孤儿补回。
  const markHidden = (list: ChatSpec[]): void => {
    for (const c of list) {
      const k = spawnChatKey(c);
      if (seen.has(k)) continue;
      seen.add(k);
      markHidden(kids.get(k) ?? []);
    }
  };
  const walk = (list: ChatSpec[], depth: number): void => {
    for (const c of list) {
      const k = spawnChatKey(c);
      if (seen.has(k)) continue;
      seen.add(k);
      const children = kids.get(k) ?? [];
      out.push({ chat: c, depth, hasChildren: children.length > 0 });
      if (children.length > 0) {
        if (collapsed.has(k)) markHidden(children);
        else walk(children, depth + 1);
      }
    }
  };
  walk(roots, 0);
  // 父链成环/重复键（数据脏）时的兜底：未走到的会话仍以根层展示，不丢行。
  for (const c of chats) {
    const k = spawnChatKey(c);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ chat: c, depth: 0, hasChildren: false });
  }
  return out;
}

/** spawn 树缩进（深度 → 静态 class，避免动态内联样式）。 */
export const DEPTH_PAD = ['pl-1.5', 'pl-6', 'pl-[42px]', 'pl-[60px]'];
