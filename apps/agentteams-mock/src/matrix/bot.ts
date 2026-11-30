import type { TimerRegistry } from '../http/timers';
import type { StoredEvent } from '../state/slices/matrix';
import type { JsonObject } from '../types';
import type { MatrixEngine } from './engine';

import { HttpError } from '../http/errors';
import { isRecord } from '../types';
import { relationOf } from './engine';

export interface StreamSpec {
  sender: string;
  placeholder?: string;
  placeholder_msgtype?: string;
  /** 每一项是「到此为止的完整文本」，不是增量。 */
  chunks: string[];
  interval_ms?: number;
  typing?: boolean;
  /** true：最后一个 chunk 作为终稿（不带流式标记）；false：停在「生成中」，等 finish / abort。 */
  finalize?: boolean;
  streaming_flag?: string;
  thread_root?: null | string;
  run_id?: null | string;
}

interface StreamRun {
  id: string;
  room_id: string;
  sender: string;
  root_event_id: string;
  flag: string;
  lastText: string;
  typing: boolean;
  /** 仍可 finish / abort。 */
  open: boolean;
}

/** 8.3 第 6 条的批准 / 拒绝关键词（比较前去掉开头的 `@xxx ` 并转小写）。 */
const APPROVE = new Set([
  '/approve',
  'approve',
  'approved',
  '允许',
  '同意',
  '批准',
]);
const DENY = new Set([
  '/deny',
  '/reject',
  'denied',
  'deny',
  'reject',
  'rejected',
  '不允许',
  '拒绝',
  '驳回',
]);
const MSC4357_FLAG = 'org.matrix.msc4357.live';
const DEFAULT_FLAG = 'org.agentteams.streaming';

/**
 * 机器人行为：自动回复（05 §9.4）与脚本化流式回答（05 §9.3 `/stream`）。
 * 全部经 `engine.appendEvent()` 写入，与真实发送走同一条路径。
 */
export class MatrixBot {
  private counter = 0;
  private readonly engine: MatrixEngine;
  private readonly streams = new Map<string, StreamRun>();
  private readonly timers: TimerRegistry;

  constructor(engine: MatrixEngine, timers: TimerRegistry) {
    this.engine = engine;
    this.timers = timers;
  }

  abortStream(streamId: string): string {
    return this.closeStream(streamId, '已取消');
  }

  finishStream(streamId: string, body?: string): string {
    return this.closeStream(streamId, body);
  }

  listStreams(): { id: string; open: boolean; room_id: string }[] {
    return [...this.streams.values()].map((run) => ({
      id: run.id,
      room_id: run.room_id,
      open: run.open,
    }));
  }

  /**
   * 人类用户经 `/send` 发出一条非修订消息之后调用。
   * 回复者：两人房间里的那个机器人；多人房间里 `m.mentions.user_ids` 命中的第一个机器人；否则不回复。
   */
  onUserSend(roomId: string, event: StoredEvent): void {
    const m = this.engine.slice;
    const config = m.config.autoReply;
    if (!config.enabled) return;
    if (config.rooms && !config.rooms.includes(roomId)) return;
    if (m.users[event.sender]?.kind !== 'human') return;
    const relation = relationOf(event.content);
    if (relation?.rel_type === 'm.replace') return;
    const room = m.rooms[roomId];
    if (!room) return;

    const joined = Object.entries(room.members)
      .filter(([, member]) => member.membership === 'join')
      .map(([userId]) => userId);
    const bots = joined.filter((id) => {
      const kind = m.users[id]?.kind;
      return kind !== undefined && kind !== 'human';
    });
    let replier: string | undefined;
    if (joined.length === 2 && bots.length === 1) {
      replier = bots[0];
    } else {
      const mentions = event.content['m.mentions'];
      const ids =
        isRecord(mentions) && Array.isArray(mentions.user_ids)
          ? mentions.user_ids
          : [];
      replier = ids.find(
        (id): id is string => typeof id === 'string' && bots.includes(id),
      );
    }
    if (replier === undefined) return;
    const bot = replier;

    const body =
      typeof event.content.body === 'string' ? event.content.body : '';
    const stripped = body.replace(/^@\S+\s+/, '').trim();
    const keyword = stripped.toLowerCase();
    const threadRoot =
      relation?.rel_type === 'm.thread' ? (relation.event_id ?? null) : null;

    this.engine.setTyping(roomId, bot, true);
    this.timers.set(() => {
      if (!this.engine.slice.rooms[roomId]) return;
      let simple: string | undefined;
      if (APPROVE.has(keyword)) simple = '已批准，继续执行。';
      else if (DENY.has(keyword)) simple = '已拒绝，操作已取消。';
      else if (stripped.startsWith('【干预答复】')) {
        simple = '收到，按你的选择继续。';
      }
      if (simple !== undefined) {
        this.engine.appendEvent(roomId, {
          sender: bot,
          content: {
            msgtype: 'm.text',
            body: simple,
            ...(threadRoot === null
              ? {}
              : {
                  'm.relates_to': {
                    rel_type: 'm.thread',
                    event_id: threadRoot,
                  },
                }),
          },
        });
        this.engine.setTyping(roomId, bot, false);
        return;
      }
      // 回复内容是确定性的：原消息前 50 个字符的摘要。
      const final = `已收到：${stripped.slice(0, 50)}`;
      // 两个中间修订都严格短于终稿（终稿固定以「已收到：」开头，长度 ≥ 4）。
      const length = final.length;
      const third = Math.min(
        Math.max(1, Math.ceil(length / 3)),
        Math.max(1, length - 2),
      );
      const second = Math.min(third * 2, length - 1);
      this.startStream(roomId, {
        sender: bot,
        chunks: [final.slice(0, third), final.slice(0, second), final],
        interval_ms: config.interval_ms,
        thread_root: threadRoot,
      });
    }, config.delay_ms);
  }

  reset(): void {
    this.streams.clear();
    this.counter = 0;
  }

  /** 占位根事件立即写入；修订按 `interval_ms` 逐条写入。 */
  startStream(
    roomId: string,
    spec: StreamSpec,
  ): { root_event_id: string; stream_id: string } {
    const flag = spec.streaming_flag ?? DEFAULT_FLAG;
    const typing = spec.typing ?? true;
    const finalize = spec.finalize ?? true;
    const interval = spec.interval_ms ?? 400;
    if (typing) this.engine.setTyping(roomId, spec.sender, true, 120_000);

    const rootContent: JsonObject = {
      msgtype: spec.placeholder_msgtype ?? 'm.notice',
      body: spec.placeholder ?? '处理中...',
    };
    if (spec.thread_root) {
      rootContent['m.relates_to'] = {
        rel_type: 'm.thread',
        event_id: spec.thread_root,
      };
    }
    if (spec.run_id) rootContent['org.agentteams.run_id'] = spec.run_id;
    const root = this.engine.appendEvent(roomId, {
      sender: spec.sender,
      content: rootContent,
    });

    const run: StreamRun = {
      id: `stream_${++this.counter}`,
      room_id: roomId,
      sender: spec.sender,
      root_event_id: root.event_id,
      flag,
      lastText: spec.placeholder ?? '处理中...',
      typing,
      open: true,
    };
    this.streams.set(run.id, run);

    const step = (index: number) => {
      const chunk = spec.chunks[index];
      if (chunk === undefined || !run.open) return;
      if (!this.engine.slice.rooms[roomId]) return;
      const isLast = index === spec.chunks.length - 1;
      const final = isLast && finalize;
      this.revise(run, chunk, final);
      if (final) {
        run.open = false;
        this.stopTyping(run);
      } else if (isLast) {
        // finalize=false：回答停在「生成中」，等 finish / abort。
        this.stopTyping(run);
      } else {
        this.timers.set(() => step(index + 1), interval);
      }
    };
    if (spec.chunks.length > 0) this.timers.set(() => step(0), interval);
    else this.stopTyping(run);

    return { stream_id: run.id, root_event_id: root.event_id };
  }

  private closeStream(streamId: string, body: string | undefined): string {
    const run = this.streams.get(streamId);
    if (!run) {
      throw new HttpError(404, {
        ok: false,
        error: `unknown stream: ${streamId}`,
      });
    }
    if (!run.open) {
      throw new HttpError(400, {
        ok: false,
        error: `stream already finished: ${streamId}`,
      });
    }
    run.open = false;
    const event = this.revise(run, body ?? run.lastText, true);
    this.stopTyping(run);
    return event.event_id;
  }

  /** 一条 `m.replace` 修订（05 §6.8）：始终指向根事件，终稿不带任何流式标记。 */
  private revise(run: StreamRun, text: string, final: boolean): StoredEvent {
    const newContent: JsonObject = { msgtype: 'm.text', body: text };
    if (!final) newContent[run.flag] = run.flag === MSC4357_FLAG ? {} : true;
    run.lastText = text;
    return this.engine.appendEvent(run.room_id, {
      sender: run.sender,
      content: {
        msgtype: 'm.text',
        body: `* ${text}`,
        'm.new_content': newContent,
        'm.relates_to': { rel_type: 'm.replace', event_id: run.root_event_id },
      },
    });
  }

  private stopTyping(run: StreamRun): void {
    if (run.typing && this.engine.slice.rooms[run.room_id]) {
      this.engine.setTyping(run.room_id, run.sender, false);
    }
  }
}
