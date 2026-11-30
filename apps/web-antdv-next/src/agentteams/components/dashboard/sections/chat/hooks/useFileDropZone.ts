import type { Ref } from 'vue';

import { ref } from 'vue';

/**
 * Drop zone for files dragged onto a container element.
 *
 * Drag events fire on every child element the cursor passes over, so naive
 * `dragenter`/`dragleave` toggles flicker as the cursor crosses the
 * container's children. The composable tracks an enter/leave counter and only
 * flips the overlay on the actual outer boundary.
 *
 * Non-`Files` drags (text, links, internal DnD) are ignored so the overlay
 * does not appear for drags the handler cannot service.
 */
export interface UseFileDropZoneResult {
  /** Re-bind a container ref at runtime. */
  containerRef: Ref<HTMLElement | null>;
  dragActive: Readonly<Ref<boolean>>;
  /** 键名是 Vue 的监听器写法，`v-bind="dropZoneProps"` 直接可用。 */
  dropZoneProps: {
    onDragenter: (_event: DragEvent) => void;
    onDragleave: (_event: DragEvent) => void;
    onDragover: (_event: DragEvent) => void;
    onDrop: (_event: DragEvent) => void;
  };
}

export interface UseFileDropZoneInput {
  onFiles: (_files: File[]) => void;
}

function isFileDrag(event: DragEvent): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes('Files');
}

export function useFileDropZone({
  onFiles,
}: UseFileDropZoneInput): UseFileDropZoneResult {
  const containerRef = ref<HTMLElement | null>(null);
  let counter = 0;
  const dragActive = ref(false);

  const onDragenter = (event: DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    counter += 1;
    if (counter === 1) dragActive.value = true;
  };

  const onDragover = (event: DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
  };

  const onDragleave = (_event: DragEvent) => {
    counter = Math.max(0, counter - 1);
    if (counter === 0) dragActive.value = false;
  };

  const onDrop = (event: DragEvent) => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    counter = 0;
    dragActive.value = false;
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length > 0) onFiles(files);
  };

  return {
    dragActive,
    containerRef,
    dropZoneProps: { onDragenter, onDragover, onDragleave, onDrop },
  };
}
