/**
 * 受管定时器：reset 时统一清掉（机器人回复、流式修订、typing 到期、self-update 生效）。
 * 一律走真实时间并 `unref()`，不会拖住进程退出。
 */
export class TimerRegistry {
  get pending(): number {
    return this.handles.size;
  }

  private readonly handles = new Set<NodeJS.Timeout>();

  clear(handle: NodeJS.Timeout | undefined): void {
    if (!handle) return;
    clearTimeout(handle);
    this.handles.delete(handle);
  }

  clearAll(): void {
    for (const handle of this.handles) clearTimeout(handle);
    this.handles.clear();
  }

  set(fn: () => void, ms: number): NodeJS.Timeout {
    const handle = setTimeout(
      () => {
        this.handles.delete(handle);
        fn();
      },
      Math.max(0, ms),
    );
    handle.unref();
    this.handles.add(handle);
    return handle;
  }
}
