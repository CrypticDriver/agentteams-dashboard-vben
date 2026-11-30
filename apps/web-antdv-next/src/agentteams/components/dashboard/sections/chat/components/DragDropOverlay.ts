/**
 * Full-room overlay shown while a file drag is in progress. Purely visual —
 * the drop logic lives in `useFileDropZone`.
 */
export interface DragDropOverlayProps {
  active: boolean;
  /** Secondary caption, e.g. "支持多文件，发送到 team-alpha". */
  description?: string;
  /** Primary label, e.g. "松开以上传文件". */
  label?: string;
}
