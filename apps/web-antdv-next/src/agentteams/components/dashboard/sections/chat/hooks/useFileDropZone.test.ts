import { cleanup, renderComposable } from '@/hooks/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useFileDropZone } from './useFileDropZone';

function makeDragEvent(types: string[], files: File[] = []): DragEvent {
  return {
    dataTransfer: { types, files } as unknown as DataTransfer,
    preventDefault: vi.fn(),
  } as unknown as DragEvent;
}

afterEach(cleanup);

describe('useFileDropZone', () => {
  it('does not activate the overlay for non-file drags', () => {
    const onFiles = vi.fn();
    const { result } = renderComposable(() => useFileDropZone({ onFiles }));

    result.dropZoneProps.onDragenter(makeDragEvent(['text/plain']));
    expect(result.dragActive.value).toBe(false);
  });

  it('activates on the first file drag and clears on the final leave', () => {
    const onFiles = vi.fn();
    const { result } = renderComposable(() => useFileDropZone({ onFiles }));

    result.dropZoneProps.onDragenter(makeDragEvent(['Files']));
    expect(result.dragActive.value).toBe(true);

    // Bubbling through children should NOT toggle.
    result.dropZoneProps.onDragenter(makeDragEvent(['Files']));
    result.dropZoneProps.onDragleave(makeDragEvent(['Files']));
    expect(result.dragActive.value).toBe(true);

    // Final leave flips it off.
    result.dropZoneProps.onDragleave(makeDragEvent(['Files']));
    expect(result.dragActive.value).toBe(false);
  });

  it('hands off dropped files and resets state', () => {
    const onFiles = vi.fn();
    const { result } = renderComposable(() => useFileDropZone({ onFiles }));
    const file = new File(['x'], 'a.png', { type: 'image/png' });

    result.dropZoneProps.onDragenter(makeDragEvent(['Files']));
    result.dropZoneProps.onDrop(makeDragEvent(['Files'], [file]));

    expect(onFiles).toHaveBeenCalledWith([file]);
    expect(result.dragActive.value).toBe(false);
  });

  it('ignores drop events whose payload is empty', () => {
    const onFiles = vi.fn();
    const { result } = renderComposable(() => useFileDropZone({ onFiles }));
    result.dropZoneProps.onDrop(makeDragEvent(['Files'], []));
    expect(onFiles).not.toHaveBeenCalled();
  });
});
