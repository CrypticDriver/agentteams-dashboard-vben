import type { Notification } from '@/lib/notification-store';

import { getHash, setHash } from '@/core/router-bridge';
import { roomHash } from '@/lib/nav-hash';

/**
 * 通知点击的唯一跳转入口：把通知指向的上下文写进 URL。
 *
 * 房间类通知（干预/审批超时）优先用 `roomId` 拼分层深链，其余走生产者写入的
 * `actionUrl`。这里不做任何 hash 解析——hash 是路由桥的虚拟 hash，`setHash()`
 * 负责解析、深链落库（pendingChatRoomId）与导航。
 *
 * 返回 false 表示这条通知没有可跳转的上下文（调用方只标记已读）；目标与当前
 * 一致时视为「已经在上下文里」，返回 true。
 */
export function openNotificationTarget(notification: Notification): boolean {
  const target = notification.roomId
    ? roomHash(notification.roomId)
    : // oxlint-disable-next-line unicorn/no-nested-ternary -- 原版链式三元；oxfmt 会去掉规则要求的括号
      notification.actionUrl?.startsWith('#')
      ? notification.actionUrl
      : null;
  if (!target) return false;
  if (getHash() !== target) setHash(target);
  return true;
}

/** 这条通知能不能点进上下文（决定气泡里要不要给跳转提示）。 */
export function hasNotificationTarget(notification: Notification): boolean {
  return Boolean(
    notification.roomId || notification.actionUrl?.startsWith('#'),
  );
}
