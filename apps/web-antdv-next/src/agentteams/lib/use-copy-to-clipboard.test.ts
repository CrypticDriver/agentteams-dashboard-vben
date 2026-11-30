import { effectScope } from 'vue';

import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('useCopyToClipboard', () => {
  const writeText = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(navigator, { clipboard: { writeText } });
    writeText.mockReset();
    writeText.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    // jsdom has no execCommand: a failed fallback leaves its textarea behind.
    document.querySelectorAll('textarea').forEach((el) => el.remove());
  });

  it('returns copied=false initially', () => {
    const { copied } = useCopyToClipboard();
    expect(copied.value).toBe(false);
  });

  it('sets copied to true after successful write', async () => {
    const { copied, copy } = useCopyToClipboard();
    const ok = await copy('hello');
    expect(ok).toBe(true);
    expect(copied.value).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('resets copied after the configured reset interval', async () => {
    const { copied, copy } = useCopyToClipboard({ resetMs: 1000 });
    await copy('hello');
    expect(copied.value).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(copied.value).toBe(false);
  });

  it('returns false when clipboard write fails', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    const { copied, copy } = useCopyToClipboard();
    const ok = await copy('hello');
    expect(ok).toBe(false);
    expect(copied.value).toBe(false);
  });

  it('falls back to execCommand when navigator.clipboard is unavailable', async () => {
    Object.assign(navigator, { clipboard: undefined });
    const execCommand = vi.fn(() => true);
    Object.assign(document, { execCommand });
    const { copied, copy } = useCopyToClipboard();
    expect(await copy('hello')).toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(copied.value).toBe(true);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('invokes onCopy callback on success', async () => {
    const onCopy = vi.fn();
    const { copy } = useCopyToClipboard({ onCopy });
    await copy('payload');
    expect(onCopy).toHaveBeenCalledWith('payload');
  });

  it('clears pending timeout when the owning scope is disposed', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const scope = effectScope();
    const { copied, copy } = scope.run(() => useCopyToClipboard())!;
    await copy('hello');
    clearTimeoutSpy.mockClear();
    scope.stop();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(copied.value).toBe(true);
  });
});
