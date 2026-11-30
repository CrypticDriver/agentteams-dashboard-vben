export interface AutoReplyConfig {
  enabled: boolean;
  /** 只在这些房间回复；缺省 = 全部房间。 */
  rooms?: string[];
  /** 用户消息到占位/回复之间的延迟。 */
  delay_ms: number;
  /** 流式修订之间的间隔。 */
  interval_ms: number;
}

export interface ResetOptions {
  /** `default` = 05 §8.5 全量种子；`empty` = 只有用户、没有房间。 */
  seed?: 'default' | 'empty';
  /** true 时清空已签发的 Matrix token 与 Dashboard 会话（种子 token 恒有效）。 */
  dropSessions?: boolean;
  /** 追加到种子里所有 `confirmation_id` 之后（浏览器的 HITL 消解记录按 id 持久化）。 */
  confirmationSuffix?: string;
  /**
   * true：`seq` 接着上一轮继续递增并记下 `resetSeq`（05 §9.1，旧 `since` 会得到全量快照）；
   * false：`seq` 归零，两次 reset 之后的响应逐字节一致。
   * 缺省：真实时钟 → true，固定时钟 → false。
   */
  keepSeq?: boolean;
}

/** 每个 slice 的种子函数收到的环境。 */
export interface SeedEnv {
  /** 种子时间基准：`origin_server_ts = bootMs - ago_s * 1000`。 */
  bootMs: number;
  /** 本轮第一条种子变更之前的全局序号。 */
  baseSeq: number;
  /** `since` 小于它的 `/sync` 一律按初始 sync 处理。 */
  resetSeq: number;
  options: {
    confirmationSuffix: string;
    dropSessions: boolean;
    seed: 'default' | 'empty';
  };
  /** `createMockApp()` 传入的缺省值（reset 后恢复到它，而不是硬编码值）。 */
  defaults: { autoReply: AutoReplyConfig };
  /** 上一轮的 state（首次启动为 undefined）；需要跨 reset 保留数据的 slice 自己取。 */
  previous?: Readonly<Record<string, unknown>>;
}
