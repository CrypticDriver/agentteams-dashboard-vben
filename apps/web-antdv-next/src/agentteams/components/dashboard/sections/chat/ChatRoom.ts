import type { ClassProp } from '@/components/ui/_shared/types';
import type { RoomMember } from '@/hooks/use-matrix';
import type { TeamResponse } from '@/lib/agentteams-api';

import type { MentionEntry } from './chat-composer';
import type { RoomContextTab } from './components/RoomContextPanel';
import type { RoomInfo } from './room-info';

import { currentHashParams, getHash } from '@/core/router-bridge';
import { hashForSection } from '@/lib/nav-hash';

/**
 * `ChatRoom.vue` 的类型与纯函数（原版都在 ChatRoom.tsx 里；SFC 不能具名导出，
 * 按转写约定放同名 `.ts`）。
 */

/** Window within which ArrowUp recovers the latest own message for editing. */
export const EDIT_WINDOW_MS = 30 * 60 * 1000;

export type ChatContextPanel = null | RoomContextTab;

/**
 * 命令面板命中跳房间消息时写的是 `#workbench/space/<roomId>?q=<词>`（方案 v3 B-1 延伸），
 * 下面两个变量就是那个 `q` 的一次性消费记录。
 */

/** 已消费过的深链 hash。 */
let consumedRoomSearchHash: null | string = null;

/**
 * 取当前 hash 上的房间检索深链词；同一个 hash 只交出去一次，拿不到则返回 null。
 *
 * 为什么「消费过」记在模块级而不是组件 state：ChatRoom 按房间 key 重挂载（见
 * ChatSection），state 会跟着每次换房重来一遍，地址里残留的 `?q=` 就会把搜索条
 * 在另一个房间里再开一次；而 shell 的 hash 同步会在切 section 时把路径后面的查询
 * 参数抹掉（只留下规范 hash），所以「这个深链已经用过了」必须活得比组件久。
 */
export function takeRoomSearchDeepLink(): null | string {
  if (typeof window === 'undefined') return null;
  const hash = getHash();
  if (hash === consumedRoomSearchHash) return null;
  // 只在会话页的路径上认领这个词：别的深链（?project= / ?loop=）也可能带 q。
  // 面板给的消息命中带 roomId（#workbench/space/!room?q=…），同房间再次检索时
  // 路径又是收敛的 #workbench/space，两种写法都得认。
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  const chatPath = hashForSection('chat');
  if (path !== chatPath && !path.startsWith(`${chatPath}/`)) return null;
  const term = currentHashParams()?.get('q');
  if (!term) return null;
  consumedRoomSearchHash = hash;
  return term;
}

/** 测试出口：清掉「已消费」记录，让每个用例从干净状态开始。 */
export function resetRoomSearchDeepLinkForTests(): void {
  consumedRoomSearchHash = null;
}

/**
 * 接口差异（对原版 `ChatRoomProps`）：
 * - `onContextPanelChange` 是事件 `contextPanelChange(panel)`；
 * - `onSendMessage` 保留函数 prop："传没传"决定走外部发送还是房间内发送；
 * - 节点 prop `headerActions` / `headerLeading` / `headerTitle` 是同名插槽；
 * - `className` → `class`。
 */
export interface ChatRoomProps {
  agentRole?: RoomInfo['agentRole'];
  roomId: string;
  roomName: string;
  /** Full AgentTeams team resource for team rooms (drives the header detail). */
  team?: TeamResponse;
  /** Worker resource name owning this room; auto-selected in the files panel. */
  defaultWorkerName?: string;
  /** Worker phase shown in the conversation header. */
  roomPhase?: string;
  /** Worker runtime shown in the conversation header. */
  roomRuntime?: string;
  /**
   * Worker MXIDs of this room — drives the session dot (A17):
   *  one MXID = 1:1 room (three states), several = team room (running
   *  only). Omitted for manager/human rooms (no dot).
   */
  workerMatrixUserIds?: string[];
  topic?: string;
  avatar?: string;
  /** Retained for callers passing workspace rooms. */
  rooms?: RoomInfo[];
  members?: RoomMember[];
  canSend?: boolean;
  onSendMessage?: (
    _content: string,
    _options?: { html?: boolean },
    _mentions?: MentionEntry[],
  ) => void;
  contextPanel?: ChatContextPanel;
  integratedSidebar?: boolean;
  class?: ClassProp;
}
