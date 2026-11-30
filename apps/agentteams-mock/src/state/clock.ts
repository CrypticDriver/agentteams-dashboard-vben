export type ClockMode = 'fixed' | 'real';

/** 固定时钟的起点；reset 之后回到这里，保证种子时间戳逐字节可复现。 */
export const FIXED_EPOCH_MS = Date.UTC(2026, 0, 15, 8, 0, 0);

export interface ClockPatch {
  advance_ms?: number;
  mode?: ClockMode;
  now?: number;
}

/**
 * 模拟时钟。
 * - `real`：`Date.now()` + 偏移，服务进程缺省用它（前端按真实时间丢弃 10 分钟前的事件）；
 * - `fixed`：只在 `advance()` / `set()` 时前进，测试缺省用它（响应可逐字节比较）。
 *
 * 定时器（长轮询超时、机器人回复延迟、故障到期）一律走真实时间，不受本时钟影响。
 */
export class MockClock {
  mode: ClockMode;
  private fixedNow = FIXED_EPOCH_MS;
  private readonly initialMode: ClockMode;
  private offset = 0;

  constructor(mode: ClockMode) {
    this.mode = mode;
    this.initialMode = mode;
  }

  apply(patch: ClockPatch): void {
    if (patch.mode === 'fixed' && this.mode !== 'fixed') {
      this.fixedNow = this.now();
      this.mode = 'fixed';
    } else if (patch.mode === 'real' && this.mode !== 'real') {
      this.offset = this.fixedNow - Date.now();
      this.mode = 'real';
    }
    if (typeof patch.now === 'number' && Number.isFinite(patch.now)) {
      if (this.mode === 'fixed') this.fixedNow = patch.now;
      else this.offset = patch.now - Date.now();
    }
    if (
      typeof patch.advance_ms === 'number' &&
      Number.isFinite(patch.advance_ms)
    ) {
      if (this.mode === 'fixed') this.fixedNow += patch.advance_ms;
      else this.offset += patch.advance_ms;
    }
  }

  now(): number {
    return this.mode === 'fixed' ? this.fixedNow : Date.now() + this.offset;
  }

  /** reset 时调用：回到启动时的模式，固定时钟回到起点、真实时钟清掉偏移。 */
  reset(): void {
    this.mode = this.initialMode;
    this.fixedNow = FIXED_EPOCH_MS;
    this.offset = 0;
  }

  snapshot(): { mode: ClockMode; now: number } {
    return { mode: this.mode, now: this.now() };
  }
}
